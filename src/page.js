// These functions are copied into the web page by chrome.scripting, so each one
// must stand alone: no imports and no variables from outside the function.

/** Reads visible text and numbers the things that can be clicked or filled in. */
export function readPage(offset, maxChars, maxElements) {
  const clean = (s, max) => (s ?? "").replace(/\s+/g, " ").trim().slice(0, max);
  const visible = (el) => {
    const box = el.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && getComputedStyle(el).visibility !== "hidden";
  };
  const labelText = (label) => {
    const copy = label.cloneNode(true);
    for (const field of copy.querySelectorAll("select, textarea")) field.remove();
    return copy.textContent;
  };
  const labelOf = (el) =>
    clean(
      el.getAttribute("aria-label") ||
        [...(el.labels ?? [])].map(labelText).join(" ") ||
        el.innerText ||
        el.placeholder ||
        (["submit", "button", "reset"].includes(el.type) ? el.value : "") ||
        el.title ||
        el.querySelector?.("img[alt]")?.alt ||
        el.name ||
        el.id,
      100,
    );

  const found = [
    ...document.querySelectorAll(
      "a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=link], [role=checkbox], [role=tab], [role=menuitem], [contenteditable='true'], [contenteditable='']",
    ),
  ].filter(visible);

  // Kept in the extension's own private world; the website cannot see it.
  globalThis.__tabErrands = found.slice(0, maxElements).map((el) => {
    const hints = [el.type, el.autocomplete, el.name, el.id, labelOf(el)].join(" ").toLowerCase();
    return {
      el,
      label: labelOf(el) || "(no label)",
      kind: el.isContentEditable ? "textbox" : el.tagName === "INPUT" ? `input:${el.type}` : el.tagName.toLowerCase(),
      // Passwords, payment details and codes are for the user only.
      secret:
        /^(input|textarea)$/i.test(el.tagName) &&
        /password|passcode|passwd|one-time-code|\botp\b|\bpin\b|\bcc-|card.?(number|no\b)|\bcvv|\bcvc|security.?code|\bssn\b|social.?security/.test(hints),
    };
  });

  const text = document.body?.innerText ?? "";
  return {
    title: clean(document.title, 200),
    url: location.href,
    text: text.slice(offset, offset + maxChars),
    totalChars: text.length,
    moreElements: Math.max(0, found.length - maxElements),
    elements: globalThis.__tabErrands.map(({ el, label, kind, secret }, ref) => ({
      ref,
      kind,
      label,
      ...(secret && { userOnly: true }),
      ...(el.tagName === "A" && { href: el.href.slice(0, 300) }),
      ...(el.tagName === "SELECT" && { options: [...el.options].slice(0, 30).map((o) => clean(o.label, 60)) }),
      ...((el.type === "checkbox" || el.type === "radio") && { checked: el.checked }),
    })),
  };
}

/** Says what a numbered element is now, so the approval card shows the truth. */
export function describeElement(ref) {
  const item = globalThis.__tabErrands?.[ref];
  if (!item || !item.el.isConnected) return null;
  const { el, label, kind, secret } = item;
  return { label, kind, secret, href: el.tagName === "A" ? el.href : null, site: location.host };
}

export function clickElement(ref) {
  const el = globalThis.__tabErrands?.[ref]?.el;
  if (!el?.isConnected) return "gone";
  if (el.disabled) return "disabled";
  el.scrollIntoView({ block: "center" });
  el.click();
  return "ok";
}

export function fillElement(ref, text) {
  const item = globalThis.__tabErrands?.[ref];
  const el = item?.el;
  if (!el?.isConnected) return "gone";
  if (item.secret || el.type === "password") return "secret";
  if (el.disabled || el.readOnly) return "disabled";
  el.scrollIntoView({ block: "center" });
  el.focus();
  if (el.tagName === "SELECT") {
    const wanted = text.trim().toLowerCase();
    const option = [...el.options].find((o) => o.label.trim().toLowerCase() === wanted || o.value.toLowerCase() === wanted);
    if (!option) return "no-option";
    el.value = option.value;
  } else if (el.isContentEditable) {
    el.textContent = text;
  } else if (/^(INPUT|TEXTAREA)$/.test(el.tagName) && !["checkbox", "radio", "file", "submit", "button", "image", "reset"].includes(el.type)) {
    // Uses the browser's own setter so that sites built with React notice.
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, text);
    if (el.value !== text) return "rejected";
  } else {
    return "not-fillable";
  }
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  return "ok";
}
