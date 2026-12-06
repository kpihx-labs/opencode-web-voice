import { Plugin } from "@opencode/plugin"

/**
 * Server half of the voice plugin.
 *
 * The feature is browser-side (Web Speech API + composer support), so this part
 * only exists to give the package an id and a stable server presence. The
 * interface lives in ./gui-experimental.cjs.
 */
export default Plugin.define({
  id: "web-voice",
  async setup() {
    // nothing to register on the server
  },
})
