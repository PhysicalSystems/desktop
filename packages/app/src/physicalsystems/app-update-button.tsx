// SPDX-License-Identifier: Apache-2.0
import { Show } from "solid-js"
import { Icon } from "@opencode/ui/icon"
import { useUpdaterAction } from "../components/updater-action"
import { useLanguage } from "../runtime/i18n/language"
import { usePlatform } from "../runtime/platform/platform"
import { appDownloadPage, appUpdate } from "./app-update"

/** The sidebar's update entry. Unlike the title bar's Update button it is
 * present when there is nothing to install, so the installed version and a
 * manual check are always one click away. A platform without an updater
 * (the web app) shows no entry. */
export function AppUpdateButton(props: { expanded: boolean }) {
  const platform = usePlatform()
  return (
    <Show when={platform.updater}>
      <AppUpdateEntry expanded={props.expanded} />
    </Show>
  )
}

function AppUpdateEntry(props: { expanded: boolean }) {
  const language = useLanguage()
  const platform = usePlatform()
  const updater = useUpdaterAction()
  const entry = () => appUpdate(platform.updater?.state() ?? { status: "disabled" }, platform.version)
  const label = () => language.t(entry().label, entry().params)
  const detail = () => {
    const current = entry()
    if (current.message) return current.message
    if (current.run === "manual") return language.t("physicalsystems.update.manual")
    if (current.version) return language.t("physicalsystems.update.version", { version: current.version })
  }

  return (
    <button
      class="ps-shared-update"
      data-action="app-update"
      data-tone={entry().tone}
      aria-label={label()}
      aria-busy={entry().busy}
      title={[label(), detail()].filter(Boolean).join(" · ")}
      disabled={!entry().run}
      onClick={() => {
        if (entry().run === "manual") return void platform.openExternal(appDownloadPage)
        void updater.run()
      }}
    >
      <Icon name="download" />
      <Show when={props.expanded}>
        <span>{label()}</span>
        <Show when={entry().version}>
          <small>{entry().version}</small>
        </Show>
      </Show>
    </button>
  )
}
