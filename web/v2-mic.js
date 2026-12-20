/**
 * KπX Voice — native composer-integrated speech dictation for OpenCode 2 Web.
 *
 * Mounts directly onto the active composer bar on BOTH desktop (`[data-slot="composer-actions"]`)
 * and mobile phone viewports (V2's dedicated mobile bottom bar containing `[data-action="composer-submit"]`),
 * using 100% OpenCode V2 CSS theme variables (light & dark compatible).
 *
 * Key fixes (2026-11-26):
 *   - Safe language switch (`activeSeq` + `teardownRecognition()` + 140ms audio-teardown gap):
 *     switching FR <-> EN mid-dictation no longer lets the old `onend` flip `live=false` or leave
 *     the browser microphone stuck open until page reload.
 *   - Always-accessible compact `FR`/`EN` switch button right beside the mic button AND inside
 *     the live pill (synchronized with `opencode-web-stream` via `kpihx-voice-lang-change`).
 *   - Visible-element mount targeting so buttons appear cleanly on mobile phone viewports.
 */
(() => {
  if (window.__kpihxVoice) return
  window.__kpihxVoice = true

  const BTN_ID = "kpihx-voice"
  const LANG_BTN_ID = "kpihx-voice-lang-btn"
  const PILL_ID = "kpihx-voice-pill"
  const STYLE_ID = "kpihx-voice-style"
  const LANG_KEY = "kpihx-voice-lang"
  const STREAM_LANG_KEY = "opencodeWebVoiceLang"
  const LANGS = ["fr-FR", "en-US"]

  let currentLang = (() => {
    try {
      const saved = localStorage.getItem(LANG_KEY)
      return LANGS.includes(saved) ? saved : "fr-FR"
    } catch {
      return "fr-FR"
    }
  })()

  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement("style")
    style.id = STYLE_ID
    style.textContent = `
      [data-slot="composer-actions"] {
        gap: 4px;
      }
      #${BTN_ID}, #${LANG_BTN_ID} {
        position: relative;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        border-radius: 6px;
        border: 1px solid transparent;
        background: transparent;
        color: var(--v2-text-text-muted, currentColor);
        cursor: pointer;
        font-family: var(--font-family-text, ui-sans-serif, system-ui, sans-serif);
        transition: background 140ms ease, color 140ms ease, border-color 140ms ease, transform 120ms ease;
        -webkit-tap-highlight-color: transparent;
      }
      #${BTN_ID} {
        width: 28px;
        height: 28px;
        padding: 6px;
      }
      #${LANG_BTN_ID} {
        height: 24px;
        min-width: 26px;
        padding: 0 5px;
        font-family: var(--font-family-mono, ui-monospace, monospace);
        font-size: 10px;
        font-weight: 600;
        letter-spacing: 0.03em;
        border-color: var(--v2-border-border-muted, rgba(128, 128, 128, 0.24));
        background: var(--v2-background-bg-layer-02, transparent);
      }
      #${BTN_ID}[data-kv-mobile="1"] {
        width: 40px;
        height: 40px;
        padding: 8px;
        border-radius: 8px;
      }
      #${LANG_BTN_ID}[data-kv-mobile="1"] {
        height: 32px;
        min-width: 32px;
        padding: 0 7px;
        border-radius: 8px;
        font-size: 11px;
      }
      [data-lens-bar="voice-phone"] {
        position: fixed;
        z-index: 20;
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 2px;
        overflow-x: auto;
        scrollbar-width: none;
        pointer-events: auto;
        box-sizing: border-box;
      }
      [data-lens-bar="voice-phone"]::-webkit-scrollbar {
        display: none;
      }
      [data-lens-bar="voice-phone"][data-kv-mode="touch"] #${BTN_ID}[data-kv-mobile="1"] {
        width: 30px;
        height: 34px;
        padding: 5px;
        border-radius: 8px;
      }
      [data-lens-bar="voice-phone"][data-kv-mode="touch"] #${LANG_BTN_ID}[data-kv-mobile="1"] {
        height: 24px;
        min-width: 21px;
        padding: 0 3px;
        border-radius: 6px;
        font-size: 9.5px;
      }
      [data-lens-bar="voice-phone"][data-kv-mode="pill"] {
        background: var(--v2-background-bg-layer-01, rgba(24, 24, 27, 0.92));
        border: 1px solid var(--v2-border-border-muted, rgba(128, 128, 128, 0.24));
        border-radius: 10px;
        box-shadow: var(--v2-elevation-raised, 0 4px 12px rgba(0, 0, 0, 0.24));
        backdrop-filter: blur(8px);
        -webkit-backdrop-filter: blur(8px);
        padding: 2px 3px;
        gap: 3px;
      }
      [data-lens-bar="voice-phone"][data-kv-mode="pill"] #${BTN_ID}[data-kv-mobile="1"] {
        width: 28px;
        height: 28px;
        padding: 5px;
        border-radius: 7px;
      }
      [data-lens-bar="voice-phone"][data-kv-mode="pill"] #${LANG_BTN_ID}[data-kv-mobile="1"] {
        height: 24px;
        min-width: 24px;
        padding: 0 4px;
        border-radius: 6px;
        font-size: 9.5px;
      }
      #${PILL_ID}[data-kv-above-pill="1"] {
        bottom: calc(100% + 46px);
      }
      #${BTN_ID}:hover, #${LANG_BTN_ID}:hover {
        color: var(--v2-text-text-base, currentColor);
        background: var(--v2-background-bg-layer-03, rgba(128, 128, 128, 0.14));
      }
      #${BTN_ID}:focus-visible, #${LANG_BTN_ID}:focus-visible {
        outline: 2px solid var(--v2-border-border-focus, rgba(118, 153, 254, 0.65));
        outline-offset: 1px;
      }
      #${BTN_ID}[data-live="1"] {
        color: #e11d48;
        background: rgba(225, 29, 72, 0.14);
        border-color: rgba(225, 29, 72, 0.42);
      }
      #${BTN_ID}[data-live="1"]::after {
        content: "";
        position: absolute;
        inset: -2px;
        border-radius: inherit;
        border: 1.5px solid rgba(225, 29, 72, 0.5);
        animation: kv-ring 1.4s ease-out infinite;
        pointer-events: none;
      }
      @keyframes kv-ring {
        0% { transform: scale(0.95); opacity: 0.85; }
        100% { transform: scale(1.2); opacity: 0; }
      }
      #${PILL_ID} {
        position: absolute;
        left: 0;
        right: 0;
        bottom: calc(100% + 8px);
        z-index: 44;
        display: none;
        align-items: center;
        gap: 8px;
        padding: 7px 12px;
        border-radius: 12px;
        border: 1px solid var(--v2-border-border-base, var(--v2-border-border-muted, rgba(128, 128, 128, 0.24)));
        background: var(--v2-background-bg-layer-01, var(--v2-background-bg-base, Canvas));
        color: var(--v2-text-text-base, CanvasText);
        font: 400 12.5px/1.35 var(--font-family-text, ui-sans-serif, system-ui, sans-serif);
        box-shadow: var(--v2-elevation-raised, var(--v2-elevation-floating, 0 8px 24px rgba(0, 0, 0, 0.18)));
        pointer-events: auto;
      }
      #${PILL_ID}[data-visible="1"] {
        display: flex;
      }
      #${PILL_ID} .kv-dot {
        width: 7px;
        height: 7px;
        border-radius: 999px;
        flex-shrink: 0;
        background: #e11d48;
        animation: kv-blink 1s infinite;
      }
      #${PILL_ID}[data-kind="info"] .kv-dot,
      #${PILL_ID}[data-kind="error"] .kv-dot {
        animation: none;
        background: #d97706;
      }
      @keyframes kv-blink {
        0%, 100% { opacity: 1; }
        50% { opacity: 0.25; }
      }
      #${PILL_ID} .kv-text {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        color: var(--v2-text-text-base, inherit);
      }
      #${PILL_ID} .kv-lang {
        flex-shrink: 0;
        padding: 2px 7px;
        border-radius: 6px;
        border: 1px solid var(--v2-border-border-muted, rgba(128, 128, 128, 0.24));
        background: var(--v2-background-bg-layer-02, transparent);
        color: var(--v2-text-text-base, inherit);
        font: 600 10.5px/1.2 var(--font-family-mono, ui-monospace, monospace);
        cursor: pointer;
      }
      #${PILL_ID} .kv-lang:hover {
        background: var(--v2-background-bg-layer-03, rgba(128, 128, 128, 0.14));
      }
      #${PILL_ID} .kv-stop {
        flex-shrink: 0;
        padding: 2px 7px;
        border-radius: 6px;
        border: 1px solid var(--v2-border-border-muted, rgba(128, 128, 128, 0.24));
        background: transparent;
        color: var(--v2-text-text-muted, inherit);
        font: 500 11px/1.2 var(--font-family-text, ui-sans-serif, system-ui, sans-serif);
        cursor: pointer;
      }
      #${PILL_ID} .kv-stop:hover {
        color: #e11d48;
        border-color: rgba(225, 29, 72, 0.45);
      }
      @media (pointer: coarse), (max-width: 640px) {
        #${PILL_ID} {
          left: 8px;
          right: 8px;
          bottom: calc(100% + 6px);
        }
      }
    `
    document.head.appendChild(style)
  }

  const MIC_SVG = `<svg data-slot="icon-svg" width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><rect x="5.75" y="1.75" width="4.5" height="7.5" rx="2.25" stroke="currentColor" stroke-width="1.4"/><path d="M3.25 7.5C3.25 10.1234 5.37665 12.25 8 12.25C10.6234 12.25 12.75 10.1234 12.75 7.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><path d="M8 12.25V14.25M5.75 14.25H10.25" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`

  const langButton = document.createElement("button")
  langButton.id = LANG_BTN_ID
  langButton.type = "button"
  langButton.setAttribute("data-action", "composer-voice-lang")

  const button = document.createElement("button")
  button.id = BTN_ID
  button.type = "button"
  button.setAttribute("data-component", "icon-button-v2")
  button.setAttribute("data-size", "normal")
  button.setAttribute("data-variant", "ghost-muted")
  button.setAttribute("data-action", "composer-voice")
  button.setAttribute("aria-pressed", "false")
  button.innerHTML = MIC_SVG

  const pill = document.createElement("div")
  pill.id = PILL_ID
  pill.innerHTML = `<span class="kv-dot"></span><span class="kv-text"></span><button type="button" class="kv-lang" title="Changer de langue"></button><button type="button" class="kv-stop" title="Arrêter la dictée">Stop</button>`
  const pillText = pill.querySelector(".kv-text")
  const pillLang = pill.querySelector(".kv-lang")
  const pillStop = pill.querySelector(".kv-stop")

  function shortLang(lang) {
    return lang.slice(0, 2).toUpperCase()
  }

  function syncLabels() {
    const code = shortLang(currentLang)
    const label = live ? `Arrêter dictée (${code})` : `Dicter (${code}, Alt+V)`
    button.title = label
    button.setAttribute("aria-label", label)
    langButton.textContent = code
    langButton.title = `Langue dictée : ${currentLang} (cliquer pour basculer FR/EN)`
    langButton.setAttribute("aria-label", `Langue dictée : ${currentLang}`)
    pillLang.textContent = code
  }

  let flashTimer
  function showPill(text, kind = "live", autoHideMs = 0) {
    clearTimeout(flashTimer)
    pill.dataset.kind = kind
    pill.dataset.visible = "1"
    pillText.textContent = text
    pillStop.hidden = kind !== "live"
    if (autoHideMs > 0) {
      flashTimer = setTimeout(() => {
        if (!live) hidePill()
      }, autoHideMs)
    }
  }

  function hidePill() {
    clearTimeout(flashTimer)
    delete pill.dataset.visible
    pillText.textContent = ""
  }

  function isVisibleElement(el) {
    if (!(el instanceof HTMLElement)) return false
    const style = getComputedStyle(el)
    if (style.display === "none" || style.visibility === "hidden") return false
    const rect = el.getBoundingClientRect()
    return rect.width > 0 && rect.height > 0
  }

  /**
   * Independent Voice slot on Rune Web's #composer row. Its geometry uses only
   * native buttons (agent/model/send) and fixed constants — never the Stream
   * plugin's DOM, so either plugin can be enabled or disabled alone.
   */
  const MODEL_GAP = 10
  const SLOT_GAP = 8
  const VOICE_SLOT = 58
  const STREAM_SLOT = 60
  const RESERVED = VOICE_SLOT + SLOT_GAP + STREAM_SLOT
  const PHONE_GAP = 2
  const PHONE_MIN_AVAIL = 80
  const PHONE_STREAM_RESERVED = 34
  const PHONE_PILL_H = 34
  const PHONE_PILL_GAP = 6
  const PHONE_PILL_STREAM_RESERVED = 38
  let phoneDockMode = "none"

  function isPhoneViewport() {
    return typeof matchMedia === "function" && matchMedia("(pointer: coarse), (max-width: 640px)").matches
  }

  function isRuneOverlayOpen() {
    const dialogs = document.querySelectorAll('[role="dialog"], [role="alertdialog"]')
    for (const d of dialogs) {
      const r = d.getBoundingClientRect()
      if (r.width > 120 && r.height > 120) return true
    }
    return false
  }

  function measureRuneTouchGap(compRect) {
    const vh = window.innerHeight
    const vw = window.innerWidth
    const a11yButtons = [...document.querySelectorAll('[data-rune-a11y] button, [data-rune-a11y] [role="button"]')]
    const barBtns = []
    for (const el of a11yButtons) {
      const r = el.getBoundingClientRect()
      if (r.width >= 32 && r.height >= 36 && r.top >= compRect.bottom - 2 && r.bottom <= vh + 2) {
        barBtns.push(r)
      }
    }
    if (barBtns.length === 0) return null
    const mid = vw * 0.6
    const leftBtns = barBtns.filter((r) => r.left + r.width / 2 < mid)
    const rightBtns = barBtns.filter((r) => r.left + r.width / 2 >= mid)
    if (rightBtns.length === 0) return null
    const left = leftBtns.length ? Math.max(...leftBtns.map((r) => r.right)) + PHONE_GAP : 8
    const right = Math.min(...rightBtns.map((r) => r.left)) - PHONE_GAP
    const top = Math.min(...barBtns.map((r) => r.top))
    const bottom = Math.max(...barBtns.map((r) => r.bottom))
    const height = Math.max(36, bottom - top)
    return { left, right, avail: right - left, centerY: (top + bottom) / 2, height }
  }

  function clearPhoneDock() {
    phoneDockMode = "none"
    document.querySelector('[data-lens-bar="voice-phone"]')?.remove()
    delete pill.dataset.kvAbovePill
  }

  function ensurePhoneDock(composer) {
    composer.querySelector('[data-lens-bar="voice"]')?.remove()
    let dock = document.querySelector('[data-lens-bar="voice-phone"]')
    if (!dock) {
      dock = document.createElement("div")
      dock.dataset.lensBar = "voice-phone"
      document.body.appendChild(dock)
    }
    const compRect = composer.getBoundingClientRect()
    if (compRect.width === 0 || compRect.height === 0 || isRuneOverlayOpen()) {
      dock.style.display = "none"
      return dock
    }
    dock.style.display = "flex"
    const touchGap = measureRuneTouchGap(compRect)
    if (touchGap && touchGap.avail >= PHONE_MIN_AVAIL) {
      phoneDockMode = "touch"
      dock.dataset.kvMode = "touch"
      const h = Math.min(36, Math.max(30, touchGap.height - 6))
      const voiceRight = touchGap.right - PHONE_STREAM_RESERVED - PHONE_GAP
      const voiceW = Math.max(24, Math.round(voiceRight - touchGap.left))
      dock.style.left = `${Math.round(touchGap.left)}px`
      dock.style.right = "auto"
      dock.style.top = `${Math.round(touchGap.centerY - h / 2)}px`
      dock.style.width = `${voiceW}px`
      dock.style.height = `${h}px`
      delete pill.dataset.kvAbovePill
      return dock
    }
    phoneDockMode = "pill"
    dock.dataset.kvMode = "pill"
    const rightPx = Math.max(8, Math.round(window.innerWidth - compRect.right)) + PHONE_PILL_STREAM_RESERVED + PHONE_PILL_GAP
    dock.style.left = "auto"
    dock.style.right = `${rightPx}px`
    dock.style.top = `${Math.max(8, Math.round(compRect.top - PHONE_PILL_H - PHONE_PILL_GAP))}px`
    dock.style.width = "auto"
    dock.style.height = `${PHONE_PILL_H}px`
    pill.dataset.kvAbovePill = "1"
    return dock
  }

  function composerBase(composer) {
    const model = [...composer.children].find((el) => (el.textContent || "").startsWith("Choose model"))
    const send = [...composer.children].find(
      (el) => (el.textContent || "").trim() === "Send" || el.getAttribute("aria-label") === "Send",
    )
    let left = model ? model.offsetLeft + model.offsetWidth + MODEL_GAP : 220
    if (send && left + RESERVED > send.offsetLeft - 6) {
      left = Math.max(8, send.offsetLeft - 6 - RESERVED)
    }
    return left
  }

  function ensureBarDock(composer) {
    let dock = composer.querySelector('[data-lens-bar="voice"]')
    if (!dock) {
      dock = document.createElement("div")
      dock.dataset.lensBar = "voice"
      dock.style.cssText =
        "position:absolute;top:53px;height:28px;display:flex;align-items:center;gap:4px;pointer-events:auto;z-index:5;color:#a1a1aa"
      composer.appendChild(dock)
    }
    dock.style.width = `${VOICE_SLOT}px`
    dock.style.left = `${composerBase(composer)}px`
    return dock
  }

  function findComposerForm() {
    return document.querySelector('form[data-component="composer"]')
  }

  function resolveVisibleMountTarget() {
    const submits = [...document.querySelectorAll('[data-action="composer-submit"]')].filter(isVisibleElement)
    for (const submit of submits) {
      const desktopSlot = submit.closest('[data-slot="composer-actions"]')
      if (desktopSlot && isVisibleElement(desktopSlot)) {
        let anchor = submit
        while (anchor.parentElement && anchor.parentElement !== desktopSlot) anchor = anchor.parentElement
        return { actions: desktopSlot, anchor, mobile: false }
      }
      const parent = submit.parentElement
      if (!parent) continue
      const alt = parent.querySelector('[data-action="composer-alternate-delivery"]')
      return {
        actions: parent,
        anchor: alt && isVisibleElement(alt) ? alt : submit,
        mobile: true,
      }
    }
    const form = findComposerForm()
    const actions = form?.querySelector('[data-slot="composer-actions"]')
    if (form && isVisibleElement(actions)) {
      return { actions, anchor: actions.querySelector('[data-action="composer-submit"]'), mobile: false }
    }
    // Rune Web's real bottom bar: #composer holds the native agent/model buttons.
    const composer = document.getElementById("composer")
    if (composer && isVisibleElement(composer)) {
      if (isPhoneViewport()) {
        return { actions: ensurePhoneDock(composer), anchor: null, mobile: true }
      }
      clearPhoneDock()
      return { actions: ensureBarDock(composer), anchor: null, mobile: false }
    }
    clearPhoneDock()
    return null
  }

  function findPrompt() {
    const form = findComposerForm()
    if (form) {
      const editor = form.querySelector('[data-component="composer-editor"], [contenteditable="true"], textarea')
      if (editor) return editor
    }
    const editables = [...document.querySelectorAll('[contenteditable="true"]')].filter((element) => {
      const rect = element.getBoundingClientRect()
      return rect.width > 80 && rect.height > 10
    })
    if (editables.length > 0) return editables[editables.length - 1]
    const areas = [...document.querySelectorAll("textarea")].filter((element) => {
      const rect = element.getBoundingClientRect()
      return rect.width > 80 && rect.height > 10
    })
    return areas[areas.length - 1]
  }

  /** Rune Web has no editable DOM composer: send the dictation through the API. */
  async function sendToApi(text) {
    const stores = [sessionStorage, localStorage]
    const keys = [
      "opencode-rune.session-token",
      "opencode-rune.pending-token",
      "opencode-rune.signin",
      "opencode-rune-signin",
      "opencode-rune-server",
    ]
    const candidates = []
    for (const store of stores) {
      for (const key of keys) {
        let raw
        try {
          raw = store.getItem(key)
        } catch {
          continue
        }
        if (!raw) continue
        try {
          const parsed = JSON.parse(raw)
          if (typeof parsed === "string") candidates.push(parsed)
          else if (parsed && typeof parsed === "object") {
            for (const value of Object.values(parsed)) if (typeof value === "string") candidates.push(value)
          }
        } catch {
          candidates.push(raw)
        }
      }
    }
    const auth = (secret) => ({ authorization: `Basic ${btoa(`opencode:${secret}`)}` })
    let secret = null
    for (const candidate of [...new Set(candidates.filter((v) => v.length > 8))]) {
      try {
        if ((await fetch("/api/info", { headers: auth(candidate) })).ok) {
          secret = candidate
          break
        }
      } catch {}
    }
    if (!secret) {
      showPill("Session OpenCode introuvable — rouvre le lien de pairing", "error", 3200)
      return false
    }
    let sessionID = ""
    const match = `${location.pathname}${location.hash}`.match(/\/session\/([^/?#]+)/)
    if (match) sessionID = decodeURIComponent(match[1])
    if (!sessionID) {
      try {
        const list = await fetch("/api/session?limit=1&order=desc", { headers: auth(secret) })
        if (list.ok) {
          const payload = await list.json()
          sessionID = (Array.isArray(payload) ? payload[0] : payload?.data?.[0])?.id || ""
        }
      } catch {}
    }
    if (!sessionID) {
      showPill("Aucune session active pour la dictée", "error", 3200)
      return false
    }
    const headers = { "content-type": "application/json", ...auth(secret) }
    const url = `/api/session/${encodeURIComponent(sessionID)}/message`
    try {
      let res = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify({ parts: [{ type: "text", text }] }),
      })
      if (!res.ok) res = await fetch(url, { method: "POST", headers, body: JSON.stringify({ text }) })
      if (!res.ok) showPill(`Dictée non envoyée (${res.status})`, "error", 3200)
      return res.ok
    } catch {
      showPill("Envoi de la dictée impossible", "error", 3200)
      return false
    }
  }

  /**
   * Rune Web's real text entry is a hidden 2px textarea. A trusted
   * execCommand('insertText') on it is consumed by the WASM composer; a plain
   * value+input event is not.
   */
  function insertIntoRune(text) {
    const field = document.querySelector('textarea[aria-label="Text input"], input[aria-label="Text input"]')
    if (!field) return sendToApi(text)
    try {
      field.removeAttribute("inert")
      field.style.pointerEvents = "auto"
      field.focus()
      if (document.execCommand("insertText", false, text)) return true
    } catch {}
    return sendToApi(text)
  }

  function insert(text) {
    const prompt = findPrompt()
    if (!prompt) return insertIntoRune(text)
    prompt.focus()
    if (prompt.tagName === "TEXTAREA" || prompt.tagName === "INPUT") {
      const proto = prompt.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
      const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set
      const next = `${prompt.value}${prompt.value && !prompt.value.endsWith(" ") ? " " : ""}${text}`
      setter ? setter.call(prompt, next) : (prompt.value = next)
      prompt.dispatchEvent(new Event("input", { bubbles: true }))
      return true
    }
    const selection = window.getSelection()
    if (selection && prompt.contains(selection.anchorNode) === false) {
      const range = document.createRange()
      range.selectNodeContents(prompt)
      range.collapse(false)
      selection.removeAllRanges()
      selection.addRange(range)
    }
    const ok = document.execCommand("insertText", false, text)
    if (!ok) {
      prompt.textContent = `${prompt.textContent ?? ""}${prompt.textContent && !prompt.textContent.endsWith(" ") ? " " : ""}${text}`
      prompt.dispatchEvent(new Event("input", { bubbles: true }))
    }
    return true
  }

  let mountedParent = null
  function mountControl() {
    const target = resolveVisibleMountTarget()
    if (!target) return

    const form = findComposerForm()
    const runeComposer = document.getElementById("composer")
    const dock =
      form?.closest('[data-slot="composer-morph"], [data-component="session-composer-dock"]') ||
      runeComposer ||
      target.actions.closest('[data-slot="composer-morph"], [data-component="session-composer-dock"]') ||
      form?.parentElement ||
      target.actions.parentElement
    if (dock && !dock.contains(pill)) {
      if (getComputedStyle(dock).position === "static") dock.style.position = "relative"
      dock.appendChild(pill)
    }

    if (target.mobile) {
      button.dataset.kvMobile = "1"
      langButton.dataset.kvMobile = "1"
    } else {
      delete button.dataset.kvMobile
      delete langButton.dataset.kvMobile
    }

    if (mountedParent !== target.actions || !target.actions.contains(button) || !target.actions.contains(langButton)) {
      const anchor = target.anchor && target.actions.contains(target.anchor) ? target.anchor : null
      if (anchor) {
        target.actions.insertBefore(langButton, anchor)
        target.actions.insertBefore(button, anchor)
      } else {
        target.actions.appendChild(langButton)
        target.actions.appendChild(button)
      }
      mountedParent = target.actions
    }
  }

  const Engine = window.SpeechRecognition || window.webkitSpeechRecognition
  let recognition = null
  let live = false
  let committedInSession = ""
  let activeSeq = 0
  let restartTimer = null

  function setLive(value) {
    live = value
    button.dataset.live = value ? "1" : "0"
    button.setAttribute("aria-pressed", value ? "true" : "false")
    syncLabels()
    if (!value) hidePill()
  }

  function clearRestartTimer() {
    if (restartTimer) {
      clearTimeout(restartTimer)
      restartTimer = null
    }
  }

  function teardownRecognition() {
    clearRestartTimer()
    const rec = recognition
    recognition = null
    if (!rec) return
    rec.onresult = null
    rec.onerror = null
    rec.onend = null
    try {
      rec.abort()
    } catch {}
  }

  /** Mobile Android browsers often emit cumulative finals; strip already-inserted prefix. */
  function extractDelta(transcript) {
    const clean = String(transcript ?? "").trim()
    if (!clean) return ""
    if (committedInSession && clean.toLowerCase().startsWith(committedInSession.toLowerCase())) {
      const suffix = clean.slice(committedInSession.length).trim()
      committedInSession = clean
      return suffix
    }
    committedInSession = committedInSession ? `${committedInSession} ${clean}` : clean
    return clean
  }

  function start() {
    if (!Engine) {
      showPill("Web Speech API indisponible dans ce navigateur", "error", 2800)
      return
    }
    activeSeq += 1
    const mySeq = activeSeq
    teardownRecognition()
    committedInSession = ""
    const rec = new Engine()
    rec.lang = currentLang
    rec.continuous = true
    rec.interimResults = true
    rec.onresult = (event) => {
      if (mySeq !== activeSeq || !live) return
      let interim = ""
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index]
        const text = String(result[0]?.transcript ?? "").trim()
        if (!text) continue
        if (result.isFinal) {
          const delta = extractDelta(text)
          if (delta) insert(`${delta} `)
        } else {
          interim = text
        }
      }
      if (live && mySeq === activeSeq) {
        showPill(interim || `Écoute (${shortLang(currentLang)})…`, "live")
      }
    }
    rec.onerror = (event) => {
      if (mySeq !== activeSeq) return
      if (event.error === "aborted" || event.error === "no-speech") return
      const msg = event.error === "not-allowed" ? "Permission micro refusée" : `Erreur dictée : ${event.error}`
      teardownRecognition()
      setLive(false)
      showPill(msg, "error", 3200)
    }
    rec.onend = () => {
      if (mySeq !== activeSeq) return
      recognition = null
      if (live) setLive(false)
    }
    recognition = rec
    try {
      rec.start()
      setLive(true)
      showPill(`Écoute (${shortLang(currentLang)})…`, "live")
    } catch {
      teardownRecognition()
      setLive(false)
      showPill("Impossible de démarrer le micro", "error", 2800)
    }
  }

  function stop() {
    activeSeq += 1
    teardownRecognition()
    setLive(false)
  }

  function switchLanguage() {
    const nextIdx = (LANGS.indexOf(currentLang) + 1) % LANGS.length
    currentLang = LANGS[nextIdx]
    try {
      localStorage.setItem(LANG_KEY, currentLang)
      localStorage.setItem(STREAM_LANG_KEY, currentLang)
    } catch {}
    window.dispatchEvent(new CustomEvent("kpihx-voice-lang-change", { detail: currentLang }))
    syncLabels()
    if (live) {
      activeSeq += 1
      const mySeq = activeSeq
      teardownRecognition()
      showPill(`Bascule vers ${shortLang(currentLang)}…`, "live")
      // Wait for Chromium to release the previous audio capture before reopening in new lang.
      restartTimer = setTimeout(() => {
        restartTimer = null
        if (live && mySeq === activeSeq) start()
      }, 140)
    } else {
      showPill(`Langue dictée : ${currentLang}`, "info", 1400)
    }
  }

  langButton.addEventListener("mousedown", (event) => {
    event.preventDefault()
  })
  langButton.addEventListener("click", (event) => {
    event.preventDefault()
    event.stopPropagation()
    switchLanguage()
  })

  pillLang.addEventListener("click", (event) => {
    event.preventDefault()
    event.stopPropagation()
    switchLanguage()
  })

  pillStop.addEventListener("click", (event) => {
    event.preventDefault()
    event.stopPropagation()
    stop()
  })

  button.addEventListener("mousedown", (event) => {
    event.preventDefault()
  })
  button.addEventListener("click", (event) => {
    event.preventDefault()
    event.stopPropagation()
    live ? stop() : start()
  })

  window.__kpihxVoiceInsert = insert
  window.__kpihxVoiceState = () => ({ live, lang: currentLang, activeSeq, mobile: button.dataset.kvMobile === "1" })

  window.addEventListener("keydown", (event) => {
    if (event.altKey && event.key.toLowerCase() === "v") {
      event.preventDefault()
      live ? stop() : start()
    }
  })
  window.addEventListener("storage", (event) => {
    if ((event.key === LANG_KEY || event.key === STREAM_LANG_KEY) && event.newValue && LANGS.includes(event.newValue)) {
      if (event.newValue !== currentLang) {
        currentLang = event.newValue
        syncLabels()
      }
    }
  })

  let attachQueued = false
  function scheduleMount() {
    if (attachQueued) return
    attachQueued = true
    const run = () => {
      attachQueued = false
      mountControl()
    }
    if (!document.hidden && typeof requestAnimationFrame === "function") requestAnimationFrame(run)
    else setTimeout(run, 16)
  }

  syncLabels()
  mountControl()
  window.addEventListener("resize", scheduleMount)
  window.visualViewport?.addEventListener("resize", scheduleMount)
  window.visualViewport?.addEventListener("scroll", scheduleMount)
  document.addEventListener("focusin", scheduleMount)
  document.addEventListener("focusout", scheduleMount)
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) scheduleMount()
  })
  const observer = new MutationObserver((records) => {
    if (
      records.every(
        (r) =>
          r.target === button ||
          r.target === langButton ||
          r.target === pill ||
          button.contains(r.target) ||
          langButton.contains(r.target) ||
          pill.contains(r.target) ||
          (typeof r.target?.closest === "function" && r.target.closest('[data-lens-bar="voice-phone"]')),
      )
    ) {
      return
    }
    scheduleMount()
  })
  observer.observe(document.documentElement, { childList: true, subtree: true })
})()
