/**
 * Voice dictation for the OpenCode 2 app (GUI surface).
 *
 * V1 injected a floating microphone into the web DOM through the lens proxy
 * (CSP stripping + DOM surgery). V2 has a supported extension point instead: a
 * composer pill whose `run` inserts text into the prompt. Same feature, no DOM
 * scraping, no CSP bypass.
 *
 * Requirements: a Chromium-based app (desktop or web) — Web Speech API.
 * HTTPS or localhost is required by the browser for microphone access, which
 * the Tailscale HTTPS route already satisfies.
 */
const { Plugin, ComposerPill } = require("@opencode/plugin/gui")

const DEFAULT_LANG = "fr-FR"

function speechEngine() {
  const view = typeof window === "undefined" ? undefined : window
  return view && (view.SpeechRecognition || view.webkitSpeechRecognition)
}

function createSession(ctx, lang) {
  const Engine = speechEngine()
  if (!Engine) {
    ctx.toast.show({
      variant: "error",
      title: "Voice unavailable",
      message: "This runtime has no Web Speech API. Use the desktop app or Chromium.",
    })
    return undefined
  }

  const composer = ctx.screen.current()?.composer
  if (!composer) {
    ctx.toast.show({ variant: "warning", title: "No composer in this tab" })
    return undefined
  }

  const recognition = new Engine()
  recognition.lang = ctx.options?.lang ?? DEFAULT_LANG
  recognition.continuous = true
  recognition.interimResults = false

  let inserted = ""
  let stopped = false

  recognition.onresult = (event) => {
    for (let index = event.resultIndex; index < event.results.length; index += 1) {
      const result = event.results[index]
      if (!result.isFinal) continue
      const text = String(result[0]?.transcript ?? "").trim()
      if (!text) continue
      inserted += (inserted ? " " : "") + text
      composer.insert(inserted && inserted.startsWith(text) ? text : ` ${text}`)
    }
  }

  recognition.onerror = (event) => {
    const reason = event?.error ?? "unknown"
    if (reason === "aborted" || reason === "no-speech") return
    ctx.toast.show({
      variant: reason === "not-allowed" ? "error" : "warning",
      title: "Voice",
      message:
        reason === "not-allowed"
          ? "Microphone permission denied. Allow it for this origin."
          : `Recognition stopped: ${reason}`,
    })
  }

  recognition.onend = () => {
    if (stopped) return
    stopped = true
    composer.focus()
  }

  recognition.start()
  ctx.toast.show({ title: "Listening", message: "Speak; click the pill again to stop.", duration: 2500 })

  return () => {
    stopped = true
    try {
      recognition.stop()
    } catch {}
  }
}

module.exports = Plugin.define({
  setup(ctx) {
    let active
    let stop

    ctx.add(ComposerPill, {
      id: "voice",
      order: 20,
      show: () => ({
        icon: "mic",
        label: active ? "Stop" : "Voice",
        title: "Dictate into the prompt",
        tone: active ? "danger" : undefined,
        run: () => {
          if (active) {
            stop?.()
            active = false
            stop = undefined
            return
          }
          stop = createSession(ctx, ctx.options?.lang)
          active = Boolean(stop)
        },
      }),
    })
  },
})
