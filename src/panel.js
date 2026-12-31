import Anthropic from "@anthropic-ai/sdk";
import { Agent } from "./agent.js";
import { createTools } from "./tools.js";
import { MODELS, DEFAULT_MODEL } from "./models.js";

const $ = (id) => document.getElementById(id);
const make = (tag, className, text) => {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text; // never innerHTML: replies and page text are not trusted
  return el;
};

const log = $("log");
const welcome = $("welcome");
const queue = [];
let settings;
let agent;
let running = null; // the AbortController of the errand being worked on
let reply = null; // the reply bubble that is being written
let openCards = new Set();

// ---------- chat log ----------

function add(el) {
  welcome.hidden = true;
  const atBottom = nearBottom();
  log.append(el);
  if (atBottom) log.scrollTop = log.scrollHeight;
  return el;
}

/** Shows an approval card and waits for a button. Stop counts as no. */
function approve({ title, detail, yes = "Yes", no = "No", origins }) {
  if (!running || running.signal.aborted) return Promise.resolve(false);
  reply = null;
  return new Promise((resolve) => {
    const card = make("section", "card");
    card.setAttribute("aria-label", title);
    const row = make("div", "row");
    const noButton = make("button", "", no);
    const yesButton = make("button", "primary", yes);
    row.append(noButton, yesButton);
    card.append(make("h3", "", title), make("p", "", detail), row);

    const finish = (answer) => {
      openCards.delete(finish);
      card.remove();
      if (!answer) add(make("div", "notice", `Not done: ${title}`));
      $("working").hidden = !running;
      resolve(answer);
    };
    noButton.onclick = () => finish(false);
    yesButton.onclick = async () => {
      noButton.disabled = yesButton.disabled = true;
      // The browser only shows its own permission question right after a click.
      if (origins) await chrome.permissions.request({ origins }).catch(() => false);
      finish(true);
    };
    openCards.add(finish);
    $("working").hidden = true;
    add(card);
    card.scrollIntoView({ block: "nearest" });
  });
}

function newChat() {
  running?.abort();
  for (const finish of [...openCards]) finish(false);
  queue.length = 0;
  reply = null;
  log.replaceChildren(welcome);
  welcome.hidden = false;
  $("cost").textContent = "";
  agent = settings.apiKey ? createAgent() : null;
  showQueue();
}

function createAgent() {
  // Messages from a chat that was closed must not appear in the next one.
  const current = (fn) => (...args) => (agent === self ? fn(...args) : undefined);
  const self = new Agent({
    // The key belongs to the person using this browser and stays in it, which
    // is the case this option is for. Never ship a key inside the extension.
    client: new Anthropic({ apiKey: settings.apiKey, dangerouslyAllowBrowser: true }),
    model: settings.model,
    costPause: settings.costPause,
    tools: createTools({ approve }),
    ui: {
      onText: current((delta) => {
        reply ??= add(make("div", "reply"));
        const atBottom = nearBottom();
        reply.textContent += delta;
        if (atBottom) log.scrollTop = log.scrollHeight;
      }),
      onReset: current(() => {
        reply?.remove();
        reply = null;
      }),
      onStep: current((label) => {
        reply = null;
        add(make("div", "step", label));
      }),
      onCost: current((dollars) => {
        reply = null;
        $("cost").textContent = dollars < 0.01 ? "This chat: under $0.01" : `This chat: about $${dollars.toFixed(2)}`;
      }),
      confirmCost: (dollars) =>
        approve({
          title: `This chat has cost about $${dollars.toFixed(2)}`,
          detail: "Do you want me to keep going?",
          yes: "Keep going",
          no: "Stop here",
        }),
    },
  });
  return self;
}

// ---------- running errands one at a time ----------

const ENDINGS = {
  stopped: "Stopped.",
  cost: "Stopped to save your credit.",
  steps: "This errand is taking many steps, so I paused. Send \"continue\" if you want me to go on.",
  refusal: "Claude declined this request. Press New chat to try something else.",
  max_tokens: "The answer was too long to finish. Try asking for a smaller piece.",
  model_context_window_exceeded: "This chat is too long now. Press New chat to start again.",
};

function explain(error) {
  if (error instanceof Anthropic.AuthenticationError) return "Your API key was not accepted. Check it in Settings.";
  if (error instanceof Anthropic.PermissionDeniedError) return "Your API key is not allowed to do this. Check it in the Claude Console.";
  if (error instanceof Anthropic.RateLimitError) return "Too many requests for now. Wait a minute and try again.";
  if (error instanceof Anthropic.APIConnectionError) return "I couldn't reach Claude. Check your internet connection.";
  if (error instanceof Anthropic.APIError && error.status >= 500) return "Claude is busy or having trouble. Try again in a few minutes.";
  if (error instanceof Anthropic.APIError) return `Claude could not take this request: ${error.message}`;
  return `Something went wrong: ${error.message}`;
}

async function workThroughQueue() {
  if (running) return;
  const mine = agent;
  while (queue.length && agent === mine) {
    const text = queue.shift();
    running = new AbortController();
    const { signal } = running;
    reply = null;
    showQueue();
    add(make("div", "user", text));
    log.scrollTop = log.scrollHeight;
    let problem;
    try {
      problem = ENDINGS[await mine.run(text, signal)];
    } catch (error) {
      problem = explain(error);
    }
    running = null;
    if (agent !== mine) break; // New chat was pressed
    if (problem) {
      add(make("div", "notice", problem));
      if (queue.length) add(make("div", "notice", "The errands in line are waiting. Send a message, or remove them."));
      break; // don't spend money on the rest of the line after a problem
    }
  }
  showQueue();
  if (agent !== mine && queue.length) workThroughQueue();
}

const nearBottom = () => log.scrollHeight - log.scrollTop - log.clientHeight < 60;

function showQueue() {
  const follow = nearBottom();
  $("queue").hidden = queue.length === 0;
  $("queue").querySelector("ol").replaceChildren(
    ...queue.map((text, i) => {
      const li = make("li");
      const row = make("div");
      const remove = make("button", "", "Remove");
      remove.type = "button";
      remove.setAttribute("aria-label", `Remove: ${text}`);
      remove.onclick = () => {
        queue.splice(i, 1);
        showQueue();
      };
      row.append(make("span", "", text), remove);
      li.append(row);
      return li;
    }),
  );
  $("send").textContent = running ? "Add to line" : "Send";
  $("stop").hidden = !running;
  $("working").hidden = !running || openCards.size > 0;
  if (follow) log.scrollTop = log.scrollHeight; // the line may have made the log shorter
}

function submit(text) {
  text = text.trim();
  if (!text) return;
  // A new message after a problem goes ahead of the errands still in line.
  if (running) queue.push(text);
  else queue.unshift(text);
  $("request").value = "";
  showQueue();
  workThroughQueue();
}

// ---------- which tab can be seen ----------

async function showTabStatus() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  // The browser only fills in the address when this tab has been shared.
  const site = tab?.url && /^https?:/.test(tab.url) ? new URL(tab.url).host : null;
  $("tab-status").textContent = site
    ? `I can see this tab: ${site}`
    : "I can't see this tab. To share it, click my icon in the browser toolbar.";
}

// ---------- settings ----------

async function loadSettings() {
  const saved = await chrome.storage.local.get(["apiKey", "model", "costPause"]);
  const session = await chrome.storage.session.get("apiKey");
  settings = {
    apiKey: saved.apiKey ?? session.apiKey ?? "",
    remember: Boolean(saved.apiKey),
    model: saved.model in MODELS ? saved.model : DEFAULT_MODEL,
    costPause: saved.costPause ?? 0.5,
  };
}

function showSettings(open) {
  $("settings").hidden = !open;
  $("chat").hidden = open;
  $("open-settings").textContent = open ? "Back" : "Settings";
  $("open-settings").hidden = open && !settings.apiKey;
  $("new-chat").hidden = open;
  if (!open) return $("request").focus();
  $("api-key").value = "";
  $("api-key").placeholder = settings.apiKey ? "Saved. Paste a new key to replace it." : "sk-ant-…";
  $("remember").checked = settings.remember;
  $("model").value = settings.model;
  showModelNote();
  $("cost-pause").value = String(settings.costPause);
  $("settings-error").textContent = "";
  $("forget").hidden = !settings.apiKey;
}

$("settings-form").onsubmit = async (event) => {
  event.preventDefault();
  const apiKey = $("api-key").value.trim() || settings.apiKey;
  if (!/^sk-ant-[\w-]+$/.test(apiKey)) {
    $("settings-error").textContent = "That doesn't look like a Claude API key. It should start with sk-ant-";
    return;
  }
  const remember = $("remember").checked;
  await chrome.storage.local.set({ model: $("model").value, costPause: Number($("cost-pause").value) });
  await chrome.storage[remember ? "local" : "session"].set({ apiKey });
  await chrome.storage[remember ? "session" : "local"].remove("apiKey");
  await loadSettings();
  newChat();
  showSettings(false);
};

$("forget").onclick = async () => {
  await chrome.storage.local.remove("apiKey");
  await chrome.storage.session.remove("apiKey");
  await loadSettings();
  newChat();
  showSettings(true);
};

// ---------- start ----------

$("composer").onsubmit = (event) => {
  event.preventDefault();
  submit($("request").value);
};
$("request").onkeydown = (event) => {
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    submit($("request").value);
  }
};
$("stop").onclick = () => {
  running?.abort();
  for (const finish of [...openCards]) finish(false);
};
$("new-chat").onclick = newChat;
$("open-settings").onclick = () => showSettings($("settings").hidden);
for (const button of document.querySelectorAll(".example")) button.onclick = () => submit(button.textContent);
for (const [id, { label }] of Object.entries(MODELS)) $("model").append(new Option(label, id));
const showModelNote = () => ($("model-note").textContent = MODELS[$("model").value].note);
$("model").onchange = showModelNote;

// Keeps the key out of reach of anything running inside a web page.
await chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
await loadSettings();
newChat();
showSettings(!settings.apiKey);
showTabStatus();
chrome.tabs.onActivated.addListener(showTabStatus);
chrome.tabs.onUpdated.addListener(showTabStatus);
chrome.runtime.onMessage.addListener(showTabStatus);
