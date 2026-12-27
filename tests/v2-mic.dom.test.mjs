import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const clientSrc = readFileSync(
  process.env.VOICE_CLIENT_SRC || new URL("../web/v2-mic.js", import.meta.url),
  "utf8",
);

// Executes the real injected client script against a minimal DOM/browser harness.
// Assertions are driven by actual DOM click events, MediaRecorder, fetch and paste
// insertion — never by matching strings in the source file.

function matchCompound(el, part) {
  const clean = part.replace(/:not\(\[inert\]\)/g, "");
  const tag = clean.match(/^[a-zA-Z][\w-]*/)?.[0];
  if (tag && el.tagName !== tag.toUpperCase()) return false;
  if (part.includes(":not([inert])") && el.hasAttribute("inert")) return false;
  const id = clean.match(/#([a-zA-Z0-9_-]+)/)?.[1];
  if (id && el.id !== id) return false;
  for (const m of clean.matchAll(/\.([a-zA-Z0-9_-]+)/g)) {
    if (!el.className.split(/\s+/).includes(m[1])) return false;
  }
  for (const m of clean.matchAll(/\[([^\]=]+)(?:=["']?([^"'\]]*)["']?)?\]/g)) {
    const actual = el.getAttribute(m[1]);
    if (m[2] === undefined) {
      if (actual === null) return false;
    } else if (actual !== m[2]) {
      return false;
    }
  }
  return true;
}

function matches(el, selector) {
  return selector.split(",").some((branch) => {
    const parts = branch.trim().split(/\s+/).filter(Boolean);
    if (!parts.length || !matchCompound(el, parts[parts.length - 1])) return false;
    let ancestor = el.parentElement;
    for (let i = parts.length - 2; i >= 0; i -= 1) {
      while (ancestor && !matchCompound(ancestor, parts[i])) ancestor = ancestor.parentElement;
      if (!ancestor) return false;
      ancestor = ancestor.parentElement;
    }
    return true;
  });
}

class El {
  constructor(tagName, doc) {
    this.tagName = tagName.toUpperCase();
    this.doc = doc;
    this.children = [];
    this.parentElement = null;
    this.attributes = new Map();
    this.dataset = {};
    this.style = {};
    this.listeners = new Map();
    this._textContent = "";
    this._innerHTML = "";
    this.id = "";
    this.className = "";
    this.value = "";
    this.selectionStart = 0;
    this.selectionEnd = 0;
    this._rect = { left: 0, top: 0, right: 0, width: 0, height: 0 };
    this.classList = { toggle() {}, add() {}, remove() {} };
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
    if (name === "id") this.id = String(value);
  }

  getAttribute(name) {
    if (name === "id" && this.id) return this.id;
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }

  hasAttribute(name) {
    return this.getAttribute(name) !== null;
  }

  removeAttribute(name) {
    this.attributes.delete(name);
    if (name === "id") this.id = "";
  }

  appendChild(child) {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }

  insertBefore(child, ref) {
    child.parentElement = this;
    const idx = ref ? this.children.indexOf(ref) : -1;
    if (idx >= 0) this.children.splice(idx, 0, child);
    else this.children.push(child);
    return child;
  }

  remove() {
    if (!this.parentElement) return;
    const idx = this.parentElement.children.indexOf(this);
    if (idx >= 0) this.parentElement.children.splice(idx, 1);
    this.parentElement = null;
  }

  contains(node) {
    for (let cur = node; cur; cur = cur.parentElement) if (cur === this) return true;
    return false;
  }

  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }

  dispatchEvent(ev) {
    ev.target ||= this;
    ev.preventDefault ||= () => { ev.defaultPrevented = true; };
    ev.stopPropagation ||= () => {};
    for (const fn of this.listeners.get(ev.type) ?? []) fn(ev);
    return !ev.defaultPrevented;
  }

  click() {
    this.dispatchEvent({ type: "click" });
  }

  focus() {
    this.doc.activeElement = this;
  }

  getBoundingClientRect() {
    return this._rect;
  }

  closest(selector) {
    for (let cur = this; cur; cur = cur.parentElement) if (matches(cur, selector)) return cur;
    return null;
  }

  querySelectorAll(selector) {
    const out = [];
    const visit = (node) => {
      for (const child of node.children) {
        if (matches(child, selector)) out.push(child);
        visit(child);
      }
    };
    visit(this);
    return out;
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  get textContent() {
    return this._textContent || this.children.map((c) => c.textContent).join("");
  }

  set textContent(value) {
    this._textContent = String(value);
    this.children = [];
  }

  set innerHTML(html) {
    this._innerHTML = html;
    this.children = [];
    const tagRe = /<([a-zA-Z][\w-]*)([^>]*)>([^<]*)<\/\1>|<([a-zA-Z][\w-]*)([^>]*)\/?>/g;
    for (const m of html.matchAll(tagRe)) {
      const el = new El(m[1] || m[4], this.doc);
      for (const a of (m[2] || m[5] || "").matchAll(/([a-zA-Z0-9_-]+)(?:=["']([^"']*)["'])?/g)) {
        const key = a[1];
        const val = a[2] ?? "";
        if (key.startsWith("data-")) {
          el.dataset[key.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = val;
        } else if (key === "class") {
          el.className = val;
        } else {
          el.setAttribute(key, val);
        }
      }
      if (m[3]) el._textContent = m[3];
      this.appendChild(el);
    }
  }

  get innerHTML() {
    return this._innerHTML;
  }
}

function createHarness({ initialStorage = {}, src = clientSrc } = {}) {
  const doc = new El("#document", null);
  doc.documentElement = new El("html", doc);
  doc.head = new El("head", doc);
  doc.body = new El("body", doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  doc.documentElement.clientWidth = 1200;
  doc.appendChild(doc.documentElement);
  doc.hidden = false;
  doc.activeElement = doc.body;
  doc.createElement = (tag) => new El(tag, doc);
  doc.getElementById = (id) => doc.querySelectorAll("*").find((el) => el.id === id) ?? null;
  doc.createRange = () => ({ selectNodeContents() {}, collapse() {} });
  doc.execCommand = () => true;

  const composer = doc.createElement("div");
  composer.id = "composer";
  composer._rect = { left: 0, top: 520, right: 1000, width: 1000, height: 100 };
  const textarea = doc.createElement("textarea");
  textarea.setAttribute("aria-label", "Prompt");
  textarea.addEventListener("paste", (ev) => {
    const payload = ev.clipboardData?.getData("text/plain") ?? "";
    textarea.value =
      textarea.value.slice(0, textarea.selectionStart) + payload + textarea.value.slice(textarea.selectionEnd);
    textarea.selectionStart = textarea.selectionEnd = textarea.selectionStart + payload.length;
    ev.preventDefault();
  });
  composer.addEventListener("click", () => textarea.focus());
  composer.appendChild(textarea);
  doc.body.appendChild(composer);

  const store = new Map(Object.entries(initialStorage));
  const localStorage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, String(value)),
  };

  const sttCalls = [];
  const fetch = async (url, opts = {}) => {
    if (url.startsWith("/__voice__/status")) {
      return { ok: true, json: async () => ({ hexAvailable: true }) };
    }
    if (url.startsWith("/__voice__/stt")) {
      sttCalls.push({ url, bytes: opts.body?.size ?? 0 });
      return { ok: true, json: async () => ({ text: "bonjour le monde", engine: "hex" }) };
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };

  class MediaRecorder {
    static isTypeSupported() { return true; }
    constructor(_stream, opts = {}) {
      this.mimeType = opts.mimeType || "audio/webm";
      this.state = "inactive";
    }
    start() { this.state = "recording"; }
    stop() {
      this.state = "inactive";
      this.ondataavailable?.({ data: new Blob([new Uint8Array(512).fill(7)], { type: this.mimeType }) });
      this.onstop?.();
    }
  }

  class SpeechRecognition {
    start() {
      setTimeout(() => {
        if (this.onresult) {
          this.onresult({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: "web speech text" } }] });
        }
      }, 0);
    }
    stop() { this.onend?.(); }
    abort() { this.onend?.(); }
  }

  class DataTransfer {
    #map = new Map();
    setData(type, value) { this.#map.set(type, value); }
    getData(type) { return this.#map.get(type) ?? ""; }
  }

  class ClipboardEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.clipboardData = init.clipboardData;
      this.bubbles = Boolean(init.bubbles);
      this.cancelable = Boolean(init.cancelable);
      this.defaultPrevented = false;
    }
    preventDefault() { this.defaultPrevented = true; }
    stopPropagation() {}
  }

  const winListeners = new Map();
  const sandbox = {
    document: doc,
    localStorage,
    navigator: {
      mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) },
      clipboard: { writeText: async () => {} },
    },
    fetch,
    Blob,
    DataTransfer,
    ClipboardEvent,
    MediaRecorder,
    SpeechRecognition,
    MutationObserver: class { observe() {} disconnect() {} },
    ResizeObserver: class { observe() {} disconnect() {} },
    AbortSignal,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    requestAnimationFrame: (cb) => setTimeout(cb, 0),
    console,
    innerWidth: 1200,
    innerHeight: 800,
    getSelection: () => ({ removeAllRanges() {}, addRange() {} }),
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
  };
  sandbox.window = sandbox;
  sandbox.dispatchWindow = (ev) => {
    for (const fn of winListeners.get(ev.type) ?? []) fn(ev);
  };

  runInNewContext(src, sandbox);

  return {
    sandbox,
    doc,
    button: doc.getElementById("opencode-voice-btn"),
    pill: doc.getElementById("opencode-voice-pill"),
    textarea,
    sttCalls,
    tick: async () => {
      for (let i = 0; i < 30; i += 1) await new Promise((r) => setTimeout(r, 10));
    },
  };
}

test("red Mic button transcribes and inserts captured Hex speech instead of discarding it", async () => {
  const h = createHarness();
  await h.tick();
  assert.equal(h.sandbox.__opencodeVoiceState().recording, false);

  // First click: opens Voice and starts listening (pill shows "Transcribe").
  h.button.click();
  await h.tick();
  assert.equal(h.sandbox.__opencodeVoiceState().panelOpen, true);
  assert.equal(h.sandbox.__opencodeVoiceState().recording, true);
  assert.equal(h.pill.querySelector(".ov-action").textContent, "Transcribe");

  // Second click on the red Mic button directly — NOT on the "Transcribe" action.
  h.button.click();
  await h.tick();
  assert.equal(h.sttCalls.length, 1, "clicking red Mic while listening must call /__voice__/stt");
  assert.ok(h.sttCalls[0].bytes >= 200, "captured audio must be sent, not discarded");
  assert.match(h.textarea.value, /bonjour le monde/, "transcript must be injected into the prompt");
  assert.equal(h.sandbox.__opencodeVoiceState().recording, false);
  assert.equal(h.sandbox.__opencodeVoiceState().panelOpen, true);
  assert.equal(h.pill.dataset.visible, "1");
  assert.equal(h.pill.querySelector(".ov-action").textContent, "Dictate");

  // Clicking Mic in ready state closes Voice without another STT call.
  h.button.click();
  await h.tick();
  assert.equal(h.sttCalls.length, 1);
  assert.equal(h.sandbox.__opencodeVoiceState().panelOpen, false);
});

test("Transcribe action and Alt+V keep transcribing and injecting", async () => {
  const h1 = createHarness();
  await h1.tick();
  h1.button.click();
  await h1.tick();
  h1.pill.querySelector(".ov-action").click();
  await h1.tick();
  assert.equal(h1.sttCalls.length, 1);
  assert.match(h1.textarea.value, /bonjour le monde/);
  assert.equal(h1.sandbox.__opencodeVoiceState().panelOpen, true);

  const h2 = createHarness();
  await h2.tick();
  h2.button.click();
  await h2.tick();
  h2.sandbox.dispatchWindow({ type: "keydown", altKey: true, key: "v", preventDefault() {} });
  await h2.tick();
  assert.equal(h2.sttCalls.length, 1);
  assert.match(h2.textarea.value, /bonjour le monde/);
});

test("red Mic button also commits Web Speech buffer instead of losing it", async () => {
  const h = createHarness({ initialStorage: { "opencode-voice-stt-mode": "web" } });
  await h.tick();
  h.button.click();
  await h.tick();
  assert.equal(h.sandbox.__opencodeVoiceState().recording, true);

  h.button.click();
  await h.tick();
  assert.equal(h.sttCalls.length, 0, "Web Speech mode does not call /__voice__/stt");
  assert.match(h.textarea.value, /web speech text/);
  assert.equal(h.sandbox.__opencodeVoiceState().recording, false);
  assert.equal(h.sandbox.__opencodeVoiceState().panelOpen, true);
});
