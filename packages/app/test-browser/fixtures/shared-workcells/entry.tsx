import { createSignal } from "solid-js"
import { render } from "solid-js/web"
import { ThemeProvider } from "@opencode/ui/theme/context"
import { PlatformProvider } from "../../../src/runtime/platform/platform"
import { LanguageProvider } from "../../../src/runtime/i18n/language"
import { NativeCloudConversations } from "../../../src/physicalsystems/conversations-native"
import type { WorkcellAccountBridge } from "../../../../../physicalsystems/src/workcell-account-types"
import type { UpdaterState } from "../../../src/updater"

export function mount(root: HTMLElement, bridge: WorkcellAccountBridge) {
  const control = { local: false, settings: false, ai: false, opened: [] as string[], updates: [] as string[] }
  const [updaterState, publish] = createSignal<UpdaterState>({ status: "up-to-date", mode: "preview" })
  const dispose = render(
    () => (
      <PlatformProvider
        value={{
          platform: "desktop",
          openExternal(url) {
            control.opened.push(url)
          },
          version: "0.1.0-beta.15",
          updater: {
            state: updaterState,
            async check() {
              control.updates.push("check")
              return updaterState()
            },
            async download() {
              control.updates.push("download")
              return publish({ status: "ready", mode: "preview", version: "0.1.0-beta.17" })
            },
            async install() {
              control.updates.push("install")
            },
          },
          async restart() {},
          async notify() {},
        }}
      >
        <LanguageProvider locale="en">
          <ThemeProvider>
            <NativeCloudConversations
              bridge={bridge}
              close={() => {
                control.local = true
              }}
              openSettings={() => {
                control.settings = true
              }}
              switchAccountMode={() => {
                control.ai = true
              }}
            />
          </ThemeProvider>
        </LanguageProvider>
      </PlatformProvider>
    ),
    root,
  )
  return { dispose, control, publish }
}
