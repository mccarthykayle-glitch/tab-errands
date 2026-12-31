// The agent's tools. To add your own, add one more entry to the list that
// createTools returns: a name, a description that tells Claude when to use it,
// a schema for the input, and a run function that returns text.
// Anything that changes something must call `approve` first.
import { z } from "zod";
import { readPage, describeElement, clickElement, fillElement } from "./page.js";

const MAX_CHARS = 30_000;
const MAX_ELEMENTS = 150;

const FAILURES = {
  gone: "The page has changed since it was read. Call read_page again.",
  disabled: "That element is switched off on the page.",
  secret: "That field is for passwords, payment details or codes. The user must fill it in themselves.",
  "no-option": "That choice is not in the list. Use one of the options from read_page.",
  rejected: "The field did not accept that value. Dates need the form YYYY-MM-DD and numbers need digits only.",
  "not-fillable": "That element cannot be typed into. Use click_element for boxes and buttons.",
};

/**
 * @param {object} o
 * @param {(card: {title: string, detail?: string, yes?: string, no?: string, origins?: string[]}) => Promise<boolean>} o.approve
 */
export function createTools({ approve }) {
  // The exact page that was last read. Actions go to that page and no other.
  let page = null;

  async function inPage(func, ...args) {
    if (!page) throw new Error("Call read_page first.");
    let result;
    try {
      [result] = await chrome.scripting.executeScript({
        target: { tabId: page.tabId, documentIds: [page.documentId] },
        func,
        args,
      });
    } catch {
      throw new Error(FAILURES.gone);
    }
    return result.result;
  }

  async function read(offset) {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const [result] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: readPage,
      args: [offset, MAX_CHARS, MAX_ELEMENTS],
    });
    page = { tabId: tab.id, documentId: result.documentId };
    return result.result;
  }

  async function target(ref) {
    const element = await inPage(describeElement, ref);
    if (!element) throw new Error(FAILURES.gone);
    return element;
  }

  const define = (name, description, schema, run) => {
    const { $schema, ...input_schema } = z.toJSONSchema(schema);
    return { schema, run, definition: { name, description, input_schema, eager_input_streaming: true } };
  };

  return [
    define(
      "read_page",
      "Read the web page in the user's current tab: its title, address, visible text, and a numbered list of links, buttons and fields. Use it whenever the user mentions this page, this site or this form, and again after anything on the page changes. Long pages come in parts; pass offset to read on.",
      z.object({ offset: z.number().int().min(0).default(0).describe("Character position to start from") }),
      async ({ offset }, step) => {
        let data;
        try {
          data = await read(offset);
        } catch {
          const ready = await approve({
            title: "I can't see this tab yet",
            detail:
              "Click the Tab Errands icon in the browser toolbar while the page you want is open. Then press Try again.\n\nBrowser settings pages and extension stores can never be read.",
            yes: "Try again",
            no: "Skip",
          });
          if (!ready) throw new Error("The user chose not to share this tab.");
          try {
            data = await read(offset);
          } catch {
            throw new Error("The browser does not allow reading this tab. The user needs to open a normal web page and click the Tab Errands toolbar icon on it.");
          }
        }
        step(`Read "${data.title || data.url}"`);
        const end = offset + data.text.length;
        const { text, title, url, elements, moreElements, totalChars } = data;
        const notes = [
          `Characters ${offset} to ${end} of ${totalChars}.${end < totalChars ? ` Call read_page with offset ${end} for more.` : ""}`,
          moreElements ? `${moreElements} further elements are not listed.` : "",
        ];
        // Stops a page from closing the tag early and posing as the user.
        const body = JSON.stringify({ title, url, elements }) + "\n\n" + text;
        return `${notes.filter(Boolean).join(" ")}\n<web_page>\n${body.replace(/<(\/?)web_page/gi, "<$1 web_page")}\n</web_page>`;
      },
    ),
    define(
      "click_element",
      "Click a link, button or checkbox on the page, using its number from the latest read_page. The user approves each click.",
      z.object({ ref: z.number().int().min(0).describe("Element number from read_page") }),
      async ({ ref }, step) => {
        const el = await target(ref);
        const ok = await approve({
          title: `Click "${el.label}"?`,
          detail: `On ${el.site}${el.href ? `\nGoes to ${el.href}` : ""}`,
          yes: "Click it",
        });
        if (!ok) throw new Error("The user declined this click.");
        const result = await inPage(clickElement, ref);
        if (result !== "ok") throw new Error(FAILURES[result]);
        step(`Clicked "${el.label}"`);
        await new Promise((resolve) => setTimeout(resolve, 1000));
        return "Clicked. Call read_page to see what changed.";
      },
    ),
    define(
      "fill_field",
      "Type into a text field or choose from a list on the page, using its number from the latest read_page. It replaces what is there. The user approves the exact text. It does not work on fields marked userOnly.",
      z.object({
        ref: z.number().int().min(0).describe("Element number from read_page"),
        text: z.string().max(5000).describe("The exact text, or the option to choose"),
      }),
      async ({ ref, text }, step) => {
        const el = await target(ref);
        if (el.secret) throw new Error(FAILURES.secret);
        const ok = await approve({ title: `Fill in "${el.label}"?`, detail: `On ${el.site}\n\n${text}`, yes: "Fill it in" });
        if (!ok) throw new Error("The user declined this text.");
        const result = await inPage(fillElement, ref, text);
        if (result !== "ok") throw new Error(FAILURES[result]);
        step(`Filled in "${el.label}"`);
        return "Filled in. Nothing has been submitted.";
      },
    ),
    define(
      "open_page",
      "Open a web address in a new tab. The user approves the address. Afterwards call read_page to read it. To look something up, open a search engine's results address.",
      z.object({ url: z.string().max(2000).describe("Full address starting with https:// or http://") }),
      async ({ url }, step) => {
        const address = URL.canParse(url) ? new URL(url) : null;
        if (!address || !/^https?:$/.test(address.protocol)) throw new Error("Only full https:// or http:// addresses can be opened.");
        const ok = await approve({
          title: `Open ${address.hostname}?`,
          detail: `${address.href}\n\nYour browser may then ask if Tab Errands can read this site. If you say no, the page still opens.`,
          yes: "Open it",
          origins: [`${address.protocol}//${address.hostname}/*`],
        });
        if (!ok) throw new Error("The user declined opening this page.");
        await openAndWait(address.href);
        step(`Opened ${address.hostname}`);
        return "Opened in a new tab. Call read_page to read it.";
      },
    ),
  ];
}

async function openAndWait(url) {
  const tab = await chrome.tabs.create({ url, active: true });
  await new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      resolve();
    };
    const onUpdated = (id, change) => id === tab.id && change.status === "complete" && finish();
    const timer = setTimeout(finish, 20_000);
    chrome.tabs.onUpdated.addListener(onUpdated);
  });
}
