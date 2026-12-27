/**
 * Web Voice — anchored speech dictation for OpenCode 2 Web.
 *
 * - Anchors cleanly right above the prompt bar on the far right (both desktop
 *   and mobile) using a generic flex dock that tracks #composer geometry via
 *   ResizeObserver, attribute MutationObserver, scroll, and visualViewport.
 * - Persistent Voice bar workflow (identical in both Hex and Web Speech modes):
 *     * Main Mic button: opens the bar & starts listening; clicking it again
 *       while listening transcribes and inserts the captured speech (same as
 *       "Transcribe"); clicking it when paused/idle closes Voice completely.
 *     * Bar action button ("Transcribe" while listening / "Dictate" when paused):
 *       stops listening, transcribes, inserts at the current cursor position in
 *       the prompt, and keeps the bar open in ready state so you can click
 *       "Dictate" again to append another segment.
 * - Default STT engine is local Hex (`/__voice__/stt`), with automatic fallback
 *   to the browser Web Speech API when Hex is unavailable, and an in-bar
 *   switcher (`stt:hex` <-> `stt:web`).
 */
(() => {
  if (window.__opencodeWebVoiceV2) return
  window.__opencodeWebVoiceV2 = true

  const BTN_ID = "opencode-voice-btn"
  const PILL_ID = "opencode-voice-pill"
  const STYLE_ID = "opencode-voice-style"
  const DOCK_ATTR = "data-opencode-composer-bar"
  const DOCK_VAL = "top-right"
  const LANG_KEY = "opencode-voice-lang"
  const STT_KEY = "opencode-voice-stt-mode"
  const LANGS = ["auto", "fr-FR", "en-US"]
  const STT_MODES = ["hex", "web"]
  const BAR_H = 34
  const BAR_GAP = 6
  const PILL_GAP = 6

  let currentLang = (() => {
    try {
      const saved = localStorage.getItem(LANG_KEY)
      return LANGS.includes(saved) ? saved : "auto"
    } catch {
      return "auto"
    }
  })()

  let sttMode = (() => {
    try {
      const saved = localStorage.getItem(STT_KEY)
      return STT_MODES.includes(saved) ? saved : "hex"
    } catch {
      return "hex"
    }
  })()

  /** null = not yet probed, true/false = server response */
  let hexAvailable = null
  let hexProbePromise = null

  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement("style")
    style.id = STYLE_ID
    style.textContent = `
      [${DOCK_ATTR}="${DOCK_VAL}"] {
        position: fixed;
        z-index: 25;
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 4px;
        height: ${BAR_H}px;
        padding: 2px 3px;
        border-radius: 10px;
        background: var(--v2-background-bg-layer-01, rgba(24, 24, 27, 0.88));
        border: 1px solid var(--v2-border-border-muted, rgba(128, 128, 128, 0.24));
        box-shadow: var(--v2-elevation-raised, 0 4px 12px rgba(0, 0, 0, 0.22));
        backdrop-filter: blur(8px);
        -webkit-backdrop-filter: blur(8px);
        pointer-events: auto;
        box-sizing: border-box;
      }
      #${BTN_ID} {
        position: relative;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        width: 28px;
        height: 28px;
        padding: 5px;
        border-radius: 7px;
        border: 1px solid transparent;
        background: transparent;
        color: var(--v2-text-text-muted, #a1a1aa);
        cursor: pointer;
        font-family: var(--font-family-text, ui-sans-serif, system-ui, sans-serif);
        transition: background 140ms ease, color 140ms ease, border-color 140ms ease;
        -webkit-tap-highlight-color: transparent;
        order: 1;
      }
      #${BTN_ID}:hover {
        color: var(--v2-text-text-base, #f4f4f5);
        background: var(--v2-background-bg-layer-03, rgba(128, 128, 128, 0.14));
      }
      #${BTN_ID}:focus-visible {
        outline: 2px solid var(--v2-border-border-focus, rgba(118, 153, 254, 0.65));
        outline-offset: 1px;
      }
      #${BTN_ID}[data-open="1"] {
        color: var(--v2-text-text-base, #f4f4f5);
        background: rgba(128, 128, 128, 0.18);
        border-color: rgba(128, 128, 128, 0.36);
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
        animation: ov-ring 1.4s ease-out infinite;
        pointer-events: none;
      }
      #${BTN_ID}[data-busy="1"] {
        color: #d97706;
        background: rgba(217, 119, 6, 0.14);
        border-color: rgba(217, 119, 6, 0.42);
      }
      @keyframes ov-ring {
        0% { transform: scale(0.95); opacity: 0.85; }
        100% { transform: scale(1.2); opacity: 0; }
      }
      #${PILL_ID} {
        position: fixed;
        z-index: 2147483001;
        display: none;
        align-items: center;
        gap: 6px;
        padding: 6px 10px;
        border-radius: 12px;
        border: 1px solid var(--v2-border-border-base, var(--v2-border-border-muted, rgba(128, 128, 128, 0.24)));
        background: var(--v2-background-bg-layer-01, var(--v2-background-bg-base, Canvas));
        color: var(--v2-text-text-base, CanvasText);
        font: 400 12.5px/1.35 var(--font-family-text, ui-sans-serif, system-ui, sans-serif);
        box-shadow: var(--v2-elevation-raised, var(--v2-elevation-floating, 0 8px 24px rgba(0, 0, 0, 0.18)));
        pointer-events: auto;
        box-sizing: border-box;
      }
      #${PILL_ID}[data-visible="1"] {
        display: flex;
      }
      #${PILL_ID} .ov-dot {
        width: 7px;
        height: 7px;
        border-radius: 999px;
        flex-shrink: 0;
        background: #71717a;
      }
      #${PILL_ID}[data-kind="live"] .ov-dot {
        background: #e11d48;
        animation: ov-blink 1s infinite;
      }
      #${PILL_ID}[data-kind="busy"] .ov-dot {
        background: #d97706;
        animation: ov-blink 0.8s infinite;
      }
      #${PILL_ID}[data-kind="error"] .ov-dot {
        background: #dc2626;
      }
      #${PILL_ID}[data-kind="ready"] .ov-dot {
        background: #22c55e;
      }
      @keyframes ov-blink {
        0%, 100% { opacity: 1; }
        50% { opacity: 0.25; }
      }
      #${PILL_ID} .ov-text {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        color: var(--v2-text-text-base, inherit);
      }
      #${PILL_ID} .ov-action {
        flex-shrink: 0;
        padding: 3px 9px;
        border-radius: 7px;
        border: 1px solid rgba(14, 165, 183, 0.45);
        background: rgba(14, 165, 183, 0.14);
        color: var(--v2-text-text-base, inherit);
        font: 600 11px/1.2 var(--font-family-text, ui-sans-serif, system-ui, sans-serif);
        cursor: pointer;
        touch-action: manipulation;
      }
      #${PILL_ID} .ov-action:hover {
        background: rgba(14, 165, 183, 0.24);
      }
      #${PILL_ID} .ov-action:disabled {
        opacity: 0.5;
        cursor: default;
      }
      #${PILL_ID} .ov-action[data-mode="inject"] {
        border-color: rgba(225, 29, 72, 0.45);
        background: rgba(225, 29, 72, 0.14);
      }
      #${PILL_ID} .ov-action[data-mode="inject"]:hover {
        background: rgba(225, 29, 72, 0.24);
      }
      #${PILL_ID} .ov-chip {
        flex-shrink: 0;
        padding: 3px 7px;
        border-radius: 6px;
        border: 1px solid var(--v2-border-border-muted, rgba(128, 128, 128, 0.24));
        background: var(--v2-background-bg-layer-02, transparent);
        color: var(--v2-text-text-base, inherit);
        font: 600 10.5px/1.2 var(--font-family-mono, ui-monospace, monospace);
        cursor: pointer;
        touch-action: manipulation;
      }
      #${PILL_ID} .ov-chip:hover {
        background: var(--v2-background-bg-layer-03, rgba(128, 128, 128, 0.14));
      }
    `
    document.head.appendChild(style)
  }

  const MIC_SVG = `<svg data-slot="icon-svg" width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><rect x="5.75" y="1.75" width="4.5" height="7.5" rx="2.25" stroke="currentColor" stroke-width="1.4"/><path d="M3.25 7.5C3.25 10.1234 5.37665 12.25 8 12.25C10.6234 12.25 12.75 10.1234 12.75 7.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><path d="M8 12.25V14.25M5.75 14.25H10.25" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`

  const button = document.createElement("button")
  button.id = BTN_ID
  button.type = "button"
  button.dataset.opencodeVoice = "button"
  button.setAttribute("data-component", "icon-button-v2")
  button.setAttribute("data-size", "normal")
  button.setAttribute("data-variant", "ghost-muted")
  button.setAttribute("data-action", "composer-voice")
  button.setAttribute("aria-pressed", "false")
  button.innerHTML = MIC_SVG

  const pill = document.createElement("div")
  pill.id = PILL_ID
  pill.dataset.opencodeVoice = "pill"
  pill.innerHTML = `<span class="ov-dot"></span><span class="ov-text"></span><button type="button" class="ov-action" data-mode="listen">Dictate</button><button type="button" class="ov-chip ov-stt" title="Switch STT engine"></button><button type="button" class="ov-chip ov-lang" title="Switch language"></button>`
  const pillText = pill.querySelector(".ov-text")
  const pillAction = pill.querySelector(".ov-action")
  const pillStt = pill.querySelector(".ov-stt")
  const pillLang = pill.querySelector(".ov-lang")

  function shortLang(lang) {
    return lang === "auto" ? "AUTO" : lang.slice(0, 2).toUpperCase()
  }

  /** Web Speech API requires a concrete locale; fall back to fr-FR when set to auto. */
  function webSpeechLang() {
    return currentLang === "auto" ? "fr-FR" : currentLang
  }

  function effectiveSttEngine() {
    if (sttMode === "web") return "web"
    if (hexAvailable === false) return "web"
    return "hex"
  }

  // ---- State --------------------------------------------------------------
  // panelOpen: bar is visible (stays open after injecting!)
  // recording: actively capturing audio / listening
  // busy: transcribing / injecting in flight
  let panelOpen = false
  let recording = false
  let busy = false

  function syncUI() {
    const code = shortLang(currentLang)
    const eng = effectiveSttEngine()
    const sttLabel = sttMode === "hex" && hexAvailable === false ? "stt:web (hex!)" : `stt:${eng}`
    const btnLabel = panelOpen ? `Close Voice (${eng}, ${code})` : `Open Voice (${eng}, ${code}, Alt+V)`

    button.title = btnLabel
    button.setAttribute("aria-label", btnLabel)
    button.setAttribute("aria-pressed", panelOpen ? "true" : "false")
    if (panelOpen) button.dataset.open = "1"
    else delete button.dataset.open
    button.dataset.live = recording ? "1" : "0"
    if (busy) button.dataset.busy = "1"
    else delete button.dataset.busy

    pillLang.textContent = code
    pillStt.textContent = sttLabel
    pillStt.title =
      sttMode === "hex" && hexAvailable === false
        ? "Hex unavailable — falling back to Web Speech (click to switch)"
        : `STT engine: ${eng} (click to switch hex / web)`

    if (busy) {
      pillAction.disabled = true
      pillAction.textContent = "…"
      pillAction.dataset.mode = "busy"
    } else if (recording) {
      pillAction.disabled = false
      pillAction.textContent = "Transcribe"
      pillAction.title = "Stop listening, transcribe, and insert into prompt"
      pillAction.dataset.mode = "inject"
    } else {
      pillAction.disabled = false
      pillAction.textContent = "Dictate"
      pillAction.title = "Start a new dictation"
      pillAction.dataset.mode = "listen"
    }

    if (panelOpen) {
      pill.dataset.visible = "1"
      positionOverlay()
    } else {
      delete pill.dataset.visible
    }
  }

  function setBarStatus(text, kind = "ready") {
    pill.dataset.kind = kind
    pillText.textContent = text
    if (panelOpen) {
      pill.dataset.visible = "1"
      positionOverlay()
    }
  }

  async function probeHex(force = false) {
    if (!force && hexProbePromise) return hexProbePromise
    hexProbePromise = (async () => {
      try {
        const res = await fetch(`/__voice__/status${force ? "?refresh=1" : ""}`, {
          cache: "no-store",
          signal: AbortSignal.timeout(2500),
        })
        if (!res.ok) {
          hexAvailable = false
        } else {
          const data = await res.json()
          hexAvailable = Boolean(data?.hexAvailable)
        }
      } catch {
        hexAvailable = false
      }
      syncUI()
      return hexAvailable
    })()
    return hexProbePromise
  }

  // ---- Anchoring above composer (far right) -------------------------------

  function isRuneOverlayOpen() {
    const dialogs = document.querySelectorAll('[role="dialog"], [role="alertdialog"]')
    for (const d of dialogs) {
      const r = d.getBoundingClientRect()
      if (r.width > 120 && r.height > 120) return true
    }
    return false
  }

  function findComposerElement() {
    const rune = document.getElementById("composer")
    if (rune) return rune
    return document.querySelector(
      'form[data-component="composer"], [data-component="prompt-input-v2"], [data-component="session-composer"], [data-component="session-new-composer"], [data-component="session-prompt-dock"], [data-component="prompt-input"]',
    )
  }

  function setStyleIfChanged(el, prop, value) {
    if (el.style[prop] !== value) el.style[prop] = value
  }

  function ensureDock() {
    let dock = document.querySelector(`[${DOCK_ATTR}="${DOCK_VAL}"]`)
    if (!dock) {
      dock = document.createElement("div")
      dock.setAttribute(DOCK_ATTR, DOCK_VAL)
      document.body.appendChild(dock)
    }
    if (!dock.contains(button)) {
      dock.appendChild(button)
    }
    if (!document.body.contains(pill)) {
      document.body.appendChild(pill)
    }
    return dock
  }

  let observedComposer = null
  let composerResizeObserver = null
  let composerAttrObserver = null

  function bindComposerObservers(composer) {
    if (observedComposer === composer) return
    composerResizeObserver?.disconnect()
    composerAttrObserver?.disconnect()
    observedComposer = composer
    if (!composer) return
    if (typeof ResizeObserver === "function") {
      composerResizeObserver = new ResizeObserver(() => schedulePosition())
      composerResizeObserver.observe(composer)
    }
    composerAttrObserver = new MutationObserver(() => schedulePosition())
    composerAttrObserver.observe(composer, { attributes: true, attributeFilter: ["style", "class"] })
  }

  function positionOverlay() {
    const composer = findComposerElement()
    bindComposerObservers(composer)
    const dock = ensureDock()
    if (!composer) {
      setStyleIfChanged(dock, "display", "none")
      return
    }
    const rect = composer.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0 || isRuneOverlayOpen()) {
      setStyleIfChanged(dock, "display", "none")
      return
    }
    const vw = document.documentElement.clientWidth || window.innerWidth
    const vh = window.innerHeight
    const rightPx = Math.max(8, Math.round(vw - rect.right))
    const topPx = Math.max(8, Math.round(rect.top - BAR_H - BAR_GAP))

    setStyleIfChanged(dock, "display", "flex")
    setStyleIfChanged(dock, "left", "auto")
    setStyleIfChanged(dock, "right", `${rightPx}px`)
    setStyleIfChanged(dock, "top", `${topPx}px`)

    if (pill.dataset.visible === "1") {
      const isNarrow = vw <= 640
      const pillLeft = isNarrow ? 8 : Math.max(8, Math.round(rect.left))
      const pillRight = isNarrow ? 8 : Math.max(8, Math.round(vw - rect.right))
      const pillBottom = Math.max(8, Math.round(vh - topPx + PILL_GAP))
      setStyleIfChanged(pill, "left", `${pillLeft}px`)
      setStyleIfChanged(pill, "right", `${pillRight}px`)
      setStyleIfChanged(pill, "bottom", `${pillBottom}px`)
      setStyleIfChanged(pill, "top", "auto")
    }
  }

  // ---- Reliable prompt insertion (Rune Web + classic DOM) -----------------

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

  function findRuneTextField() {
    // OpenCode 2 (Rune Web) uses a non-inert textarea[aria-label="Prompt"].
    const exact =
      document.querySelector('textarea[aria-label="Prompt"]:not([inert])') ||
      document.querySelector('textarea[aria-label="Text input"]:not([inert])') ||
      document.querySelector("[data-rune-a11y] textarea:not([inert])")
    if (exact) return exact
    const all = [...document.querySelectorAll("textarea:not([inert])")].filter(
      (el) => !el.closest("[data-opencode-voice]") && !el.closest("[data-opencode-stream]"),
    )
    if (all.length > 0) return all[all.length - 1]
    return document.querySelector('textarea[aria-label="Prompt"], textarea[aria-label="Text input"]')
  }

  function findClassicPrompt() {
    const form = document.querySelector('form[data-component="composer"]')
    if (form) {
      const editor = form.querySelector('[data-component="composer-editor"], [contenteditable="true"], textarea')
      if (editor) return editor
    }
    const editables = [...document.querySelectorAll('[contenteditable="true"]')].filter((element) => {
      const rect = element.getBoundingClientRect()
      return rect.width > 80 && rect.height > 10
    })
    return editables[editables.length - 1] || null
  }

  function focusRuneComposer() {
    const textbox =
      document.querySelector('[role="textbox"][aria-label="Prompt"]') ||
      document.querySelector('[data-rune-a11y] [role="textbox"]')
    if (textbox) {
      textbox.click()
      textbox.focus?.()
    }
    const ta = findRuneTextField()
    if (ta && !ta.hasAttribute("inert")) {
      ta.focus()
      return
    }
    const a11yButtons = [...document.querySelectorAll("[data-rune-a11y] button")]
    const promptBtn = a11yButtons.find((b) => {
      const label = (b.getAttribute("aria-label") || b.textContent || "").trim().toLowerCase()
      return label === "prompt" || label.startsWith("prompt ")
    })
    if (promptBtn) promptBtn.click()
    else if (!textbox) document.getElementById("composer")?.click()
  }

  function formatWithLeadingSpace(existing, text) {
    const clean = String(text ?? "").trim()
    if (!clean) return ""
    const needsLead = Boolean(existing && !/\s$/.test(existing))
    return `${needsLead ? " " : ""}${clean} `
  }

  /**
   * Inserts text at the current cursor position in Rune Web's composer.
   * Rune's bridge accepts ClipboardEvent('paste') on textarea[aria-label="Prompt"]
   * and calls event.preventDefault() iff the paste was committed to WASM state.
   */
  async function insertIntoRune(rawText) {
    const clean = String(rawText ?? "").trim()
    if (!clean) return true

    for (let attempt = 0; attempt < 5; attempt += 1) {
      let field = findRuneTextField()
      if (!field || field.hasAttribute("inert") || document.activeElement !== field || attempt > 0) {
        focusRuneComposer()
        await sleep(attempt === 0 ? 90 : 110)
        field = findRuneTextField()
      }
      if (!field) continue
      try {
        field.style.pointerEvents = "auto"
        field.focus()
        const existingBeforeCursor =
          typeof field.selectionStart === "number" ? field.value.slice(0, field.selectionStart) : field.value
        const payload = formatWithLeadingSpace(existingBeforeCursor, clean)

        const dt = new DataTransfer()
        dt.setData("text/plain", payload)
        const pasteEv = new ClipboardEvent("paste", {
          clipboardData: dt,
          bubbles: true,
          cancelable: true,
        })
        const accepted = !field.dispatchEvent(pasteEv)
        if (accepted) return true
      } catch {
        // Retry on next attempt.
      }
      focusRuneComposer()
      await sleep(90)
    }
    return false
  }

  function insertIntoClassicPrompt(prompt, rawText) {
    const clean = String(rawText ?? "").trim()
    if (!clean) return true
    prompt.focus()
    if (prompt.tagName === "TEXTAREA" || prompt.tagName === "INPUT") {
      const start = typeof prompt.selectionStart === "number" ? prompt.selectionStart : prompt.value.length
      const end = typeof prompt.selectionEnd === "number" ? prompt.selectionEnd : prompt.value.length
      const before = prompt.value.slice(0, start)
      const after = prompt.value.slice(end)
      const payload = formatWithLeadingSpace(before, clean)
      const proto = prompt.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
      const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set
      const next = `${before}${payload}${after}`
      setter ? setter.call(prompt, next) : (prompt.value = next)
      const caret = start + payload.length
      try {
        prompt.setSelectionRange(caret, caret)
      } catch {}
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
    const payload = formatWithLeadingSpace(prompt.textContent ?? "", clean)
    const ok = document.execCommand("insertText", false, payload)
    if (!ok) {
      prompt.textContent = `${prompt.textContent ?? ""}${payload}`
      prompt.dispatchEvent(new Event("input", { bubbles: true }))
    }
    return true
  }

  let insertQueue = Promise.resolve(true)

  function enqueueInsert(rawText) {
    const text = String(rawText ?? "").trim()
    if (!text) return Promise.resolve(true)
    insertQueue = insertQueue.then(async () => {
      const classic = findClassicPrompt()
      if (classic) return insertIntoClassicPrompt(classic, text)
      const ok = await insertIntoRune(text)
      if (!ok) {
        try {
          await navigator.clipboard?.writeText(text)
          setBarStatus("Prompt field not found — copied to clipboard", "error")
        } catch {
          setBarStatus(`Insert failed: ${text}`, "error")
        }
      }
      return ok
    })
    return insertQueue
  }

  // ---- STT Engines: Hex (default) + Web Speech API (fallback) -------------

  const SpeechEngine = window.SpeechRecognition || window.webkitSpeechRecognition
  let recognition = null
  let mediaRecorder = null
  let mediaStream = null
  let recordedChunks = []
  let hexTimer = null
  let hexStartAt = 0
  let webFinalBuffer = ""
  let webInterimBuffer = ""
  let activeSeq = 0
  let restartTimer = null

  function clearRestartTimer() {
    if (restartTimer) {
      clearTimeout(restartTimer)
      restartTimer = null
    }
  }

  function clearHexTimer() {
    if (hexTimer) {
      clearInterval(hexTimer)
      hexTimer = null
    }
  }

  function stopMediaStream() {
    if (mediaStream) {
      for (const track of mediaStream.getTracks()) {
        try {
          track.stop()
        } catch {}
      }
      mediaStream = null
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

  function teardownHexRecorder() {
    clearHexTimer()
    const mr = mediaRecorder
    mediaRecorder = null
    if (mr) {
      mr.ondataavailable = null
      mr.onstop = null
      mr.onerror = null
      try {
        if (mr.state !== "inactive") mr.stop()
      } catch {}
    }
    recordedChunks = []
    stopMediaStream()
  }

  /** Mobile Android browsers often emit cumulative finals; merge cleanly without duplicating. */
  function appendWebFinal(transcript) {
    const clean = String(transcript ?? "").trim()
    if (!clean) return
    if (webFinalBuffer && clean.toLowerCase().startsWith(webFinalBuffer.toLowerCase())) {
      webFinalBuffer = clean
      return
    }
    webFinalBuffer = webFinalBuffer ? `${webFinalBuffer} ${clean}` : clean
  }

  function currentWebBuffer() {
    const f = webFinalBuffer.trim()
    const i = webInterimBuffer.trim()
    if (!f) return i
    if (!i) return f
    if (i.toLowerCase().startsWith(f.toLowerCase())) return i
    return `${f} ${i}`
  }

  function startWebSpeech(mySeq) {
    if (!SpeechEngine) {
      recording = false
      syncUI()
      setBarStatus("Web Speech API unavailable in this browser", "error")
      return
    }
    webFinalBuffer = ""
    webInterimBuffer = ""
    const rec = new SpeechEngine()
    rec.lang = webSpeechLang()
    rec.continuous = true
    rec.interimResults = true
    rec.onresult = (event) => {
      if (mySeq !== activeSeq || !recording) return
      let interim = ""
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index]
        const text = String(result[0]?.transcript ?? "").trim()
        if (!text) continue
        if (result.isFinal) {
          appendWebFinal(text)
        } else {
          interim = text
        }
      }
      webInterimBuffer = interim
      if (recording && mySeq === activeSeq) {
        const preview = currentWebBuffer()
        setBarStatus(preview || `Listening Web (${shortLang(currentLang)})…`, "live")
      }
    }
    rec.onerror = (event) => {
      if (mySeq !== activeSeq) return
      if (event.error === "aborted" || event.error === "no-speech") return
      const msg = event.error === "not-allowed" ? "Microphone permission denied" : `Dictation error: ${event.error}`
      teardownRecognition()
      recording = false
      syncUI()
      setBarStatus(msg, "error")
    }
    rec.onend = () => {
      if (mySeq !== activeSeq) return
      recognition = null
      // Browser Web Speech sometimes stops after silence; keep listening until user clicks Transcribe.
      if (recording && panelOpen) {
        try {
          const nextRec = new SpeechEngine()
          nextRec.lang = webSpeechLang()
          nextRec.continuous = true
          nextRec.interimResults = true
          nextRec.onresult = rec.onresult
          nextRec.onerror = rec.onerror
          nextRec.onend = rec.onend
          recognition = nextRec
          nextRec.start()
          return
        } catch {
          recording = false
          syncUI()
          setBarStatus(currentWebBuffer() || "Ready — click Dictate", "ready")
        }
      }
    }
    recognition = rec
    try {
      rec.start()
      recording = true
      syncUI()
      setBarStatus(`Listening Web (${shortLang(currentLang)})…`, "live")
    } catch {
      teardownRecognition()
      recording = false
      syncUI()
      setBarStatus("Could not start microphone", "error")
    }
  }

  function formatDuration(ms) {
    const sec = Math.max(0, Math.floor(ms / 1000))
    const m = Math.floor(sec / 60)
    const s = sec % 60
    return `${m}:${String(s).padStart(2, "0")}`
  }

  function pickAudioMime() {
    if (typeof MediaRecorder !== "function" || typeof MediaRecorder.isTypeSupported !== "function") return ""
    for (const mime of ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"]) {
      if (MediaRecorder.isTypeSupported(mime)) return mime
    }
    return ""
  }

  async function startHexCapture(mySeq) {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder !== "function") {
      hexAvailable = false
      syncUI()
      startWebSpeech(mySeq)
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (mySeq !== activeSeq || !panelOpen) {
        for (const t of stream.getTracks()) t.stop()
        return
      }
      mediaStream = stream
      recordedChunks = []
      const mimeType = pickAudioMime()
      const mr = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream)
      mediaRecorder = mr
      mr.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) recordedChunks.push(ev.data)
      }
      mr.onerror = () => {
        if (mySeq !== activeSeq) return
        teardownHexRecorder()
        recording = false
        syncUI()
        setBarStatus("Microphone recording error", "error")
      }
      mr.start(250)
      hexStartAt = Date.now()
      recording = true
      syncUI()
      const updateTimer = () => {
        if (!recording || mySeq !== activeSeq) return
        setBarStatus(`Listening Hex (${shortLang(currentLang)})… ${formatDuration(Date.now() - hexStartAt)}`, "live")
      }
      updateTimer()
      hexTimer = setInterval(updateTimer, 500)
    } catch (err) {
      if (mySeq !== activeSeq) return
      teardownHexRecorder()
      recording = false
      syncUI()
      const denied = err && (err.name === "NotAllowedError" || err.name === "PermissionDeniedError")
      setBarStatus(denied ? "Microphone permission denied" : "Could not access microphone", "error")
    }
  }

  async function startListening() {
    if (busy) return
    panelOpen = true
    activeSeq += 1
    const mySeq = activeSeq
    teardownRecognition()
    teardownHexRecorder()
    syncUI()

    if (sttMode === "hex" && hexAvailable === null) {
      setBarStatus("Checking Hex…", "busy")
      await probeHex()
      if (mySeq !== activeSeq || !panelOpen) return
    }

    if (effectiveSttEngine() === "hex") {
      await startHexCapture(mySeq)
    } else {
      startWebSpeech(mySeq)
    }
  }

  /**
   * Stops listening, transcribes the captured speech (Hex or Web), injects it
   * into the prompt at the cursor, and keeps the bar open in ready state.
   */
  async function transcribeAndInject() {
    if (busy || !recording) return
    activeSeq += 1
    recording = false
    clearHexTimer()

    // --- Hex path ---
    if (mediaRecorder) {
      const mr = mediaRecorder
      mediaRecorder = null
      const mime = mr.mimeType || "audio/webm"

      busy = true
      syncUI()
      setBarStatus(`Transcribing Hex (${shortLang(currentLang)})…`, "busy")

      // Wait for onstop BEFORE reading recordedChunks so the final chunk is included!
      await new Promise((resolve) => {
        mr.onstop = () => resolve()
        mr.onerror = () => resolve()
        try {
          if (mr.state !== "inactive") mr.stop()
          else resolve()
        } catch {
          resolve()
        }
      })
      stopMediaStream()

      const chunks = recordedChunks
      recordedChunks = []
      const blob = new Blob(chunks, { type: mime })

      if (blob.size < 200) {
        busy = false
        syncUI()
        setBarStatus("No audio captured — click Dictate", "ready")
        return
      }

      try {
        const res = await fetch(`/__voice__/stt?lang=${encodeURIComponent(currentLang)}`, {
          method: "POST",
          headers: { "content-type": mime },
          body: blob,
        })
        if (!res.ok) {
          const detail = await res.text().catch(() => "")
          if (res.status === 503 || res.status === 404 || res.status === 502) {
            hexAvailable = false
          }
          throw new Error(`HTTP ${res.status} ${detail.slice(0, 80)}`)
        }
        const data = await res.json()
        const text = String(data?.text ?? "").trim()
        if (text) {
          const ok = await enqueueInsert(text)
          busy = false
          syncUI()
          if (ok) setBarStatus(`✓ Inserted: ${text}`, "ready")
        } else {
          busy = false
          syncUI()
          setBarStatus("No speech detected — click Dictate", "ready")
        }
      } catch (err) {
        busy = false
        syncUI()
        setBarStatus(`Hex error (${err?.message || "failed"}) — click Dictate`, "error")
      }
      return
    }

    // --- Web Speech path ---
    const captured = currentWebBuffer().trim()
    webFinalBuffer = ""
    webInterimBuffer = ""
    teardownRecognition()

    if (!captured) {
      syncUI()
      setBarStatus("No speech captured — click Dictate", "ready")
      return
    }

    busy = true
    syncUI()
    setBarStatus("Inserting…", "busy")
    const ok = await enqueueInsert(captured)
    busy = false
    syncUI()
    if (ok) setBarStatus(`✓ Inserted: ${captured}`, "ready")
  }

  /** Closes Voice completely (triggered by clicking the main Mic button when open). */
  function closeVoice() {
    activeSeq += 1
    panelOpen = false
    recording = false
    busy = false
    webFinalBuffer = ""
    webInterimBuffer = ""
    teardownRecognition()
    teardownHexRecorder()
    syncUI()
  }

  function switchLanguage() {
    const nextIdx = (LANGS.indexOf(currentLang) + 1) % LANGS.length
    currentLang = LANGS[nextIdx]
    try {
      localStorage.setItem(LANG_KEY, currentLang)
    } catch {}
    syncUI()
    if (recording) {
      const mySeq = ++activeSeq
      teardownRecognition()
      teardownHexRecorder()
      recording = false
      syncUI()
      setBarStatus(`Switching to ${shortLang(currentLang)}…`, "busy")
      restartTimer = setTimeout(() => {
        restartTimer = null
        if (panelOpen && mySeq === activeSeq) void startListening()
      }, 140)
    } else if (panelOpen) {
      setBarStatus(`Language: ${shortLang(currentLang)} — click Dictate`, "ready")
    }
  }

  async function switchSttMode() {
    if (busy) return
    const nextIdx = (STT_MODES.indexOf(sttMode) + 1) % STT_MODES.length
    sttMode = STT_MODES[nextIdx]
    try {
      localStorage.setItem(STT_KEY, sttMode)
    } catch {}
    if (sttMode === "hex") {
      await probeHex(true)
    }
    syncUI()
    if (recording) {
      const mySeq = ++activeSeq
      teardownRecognition()
      teardownHexRecorder()
      recording = false
      syncUI()
      setBarStatus(`STT engine: ${effectiveSttEngine()}…`, "busy")
      restartTimer = setTimeout(() => {
        restartTimer = null
        if (panelOpen && mySeq === activeSeq) void startListening()
      }, 140)
    } else if (panelOpen) {
      const eng = effectiveSttEngine()
      setBarStatus(
        sttMode === "hex" && hexAvailable === false
          ? "Hex unavailable — falling back to Web Speech"
          : `STT engine: ${eng} — click Dictate`,
        "ready",
      )
    }
  }

  // ---- Event listeners ----------------------------------------------------

  pillAction.addEventListener("mousedown", (event) => event.preventDefault())
  pillAction.addEventListener("click", (event) => {
    event.preventDefault()
    event.stopPropagation()
    if (busy) return
    if (recording) void transcribeAndInject()
    else void startListening()
  })

  pillStt.addEventListener("mousedown", (event) => event.preventDefault())
  pillStt.addEventListener("click", (event) => {
    event.preventDefault()
    event.stopPropagation()
    void switchSttMode()
  })

  pillLang.addEventListener("mousedown", (event) => event.preventDefault())
  pillLang.addEventListener("click", (event) => {
    event.preventDefault()
    event.stopPropagation()
    switchLanguage()
  })

  button.addEventListener("mousedown", (event) => {
    event.preventDefault()
  })
  button.addEventListener("click", (event) => {
    event.preventDefault()
    event.stopPropagation()
    if (busy) return
    if (recording) void transcribeAndInject()
    else if (panelOpen) closeVoice()
    else void startListening()
  })

  window.__opencodeVoiceInsert = enqueueInsert
  window.__opencodeVoiceState = () => ({
    panelOpen,
    recording,
    busy,
    lang: currentLang,
    sttMode,
    sttEngine: effectiveSttEngine(),
    hexAvailable,
    activeSeq,
  })

  window.addEventListener("keydown", (event) => {
    if (event.altKey && event.key.toLowerCase() === "v") {
      event.preventDefault()
      if (busy) return
      if (recording) void transcribeAndInject()
      else if (panelOpen) closeVoice()
      else void startListening()
    }
  })

  window.addEventListener("storage", (event) => {
    if (event.key === LANG_KEY && event.newValue && LANGS.includes(event.newValue) && event.newValue !== currentLang) {
      currentLang = event.newValue
      syncUI()
    }
    if (event.key === STT_KEY && event.newValue && STT_MODES.includes(event.newValue) && event.newValue !== sttMode) {
      sttMode = event.newValue
      syncUI()
    }
  })

  let positionQueued = false
  function schedulePosition() {
    if (positionQueued) return
    positionQueued = true
    const run = () => {
      positionQueued = false
      positionOverlay()
    }
    if (!document.hidden && typeof requestAnimationFrame === "function") requestAnimationFrame(run)
    else setTimeout(run, 16)
  }

  function isOwnNode(node) {
    if (!node) return false
    if (node === button || node === pill || button.contains(node) || pill.contains(node)) return true
    if (typeof node.closest === "function" && (node.closest(`[${DOCK_ATTR}="${DOCK_VAL}"]`) || node.closest("[data-opencode-voice]"))) {
      return true
    }
    return false
  }

  syncUI()
  positionOverlay()
  void probeHex()

  window.addEventListener("resize", schedulePosition, { passive: true })
  window.addEventListener("scroll", schedulePosition, { capture: true, passive: true })
  window.visualViewport?.addEventListener("resize", schedulePosition, { passive: true })
  window.visualViewport?.addEventListener("scroll", schedulePosition, { passive: true })
  document.addEventListener("focusin", schedulePosition)
  document.addEventListener("focusout", schedulePosition)
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) schedulePosition()
  })

  const observer = new MutationObserver((records) => {
    if (records.every((r) => isOwnNode(r.target))) return
    schedulePosition()
  })
  observer.observe(document.documentElement, { childList: true, subtree: true })
})()
