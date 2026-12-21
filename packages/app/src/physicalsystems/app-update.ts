// SPDX-License-Identifier: Apache-2.0
import { updaterAction } from "../components/updater-action"
import type { UpdaterState } from "../updater"

export const appDownloadPage = "https://physicalsystems.ai/download"

export type AppUpdateEntry = {
  label:
    | "physicalsystems.update.check"
    | "physicalsystems.update.to"
    | "physicalsystems.update.downloading"
    | "settings.updates.action.checking"
    | "settings.updates.action.downloading"
    | "settings.updates.action.installing"
    | "settings.updates.action.recover"
    | "settings.updates.action.attention"
    | "toast.update.action.installRestart"
  params?: Record<string, string | number>
  /** "updater" runs the shared updater action; "manual" opens the download page. */
  run?: "updater" | "manual"
  busy?: boolean
  tone?: "accent" | "attention"
  /** The installed version, shown while there is nothing to install. */
  version?: string
  /** The updater's own explanation of a failed check or an unconfirmed installation. */
  message?: string
}

/** What the always-present update entry shows for an updater state. The shared
 * updater action stays the only authority on which operation a click starts. */
export function appUpdate(state: UpdaterState, version?: string): AppUpdateEntry {
  // An installation that cannot update itself still gets a way to the newest installer.
  if (state.status === "disabled") return { label: "physicalsystems.update.check", run: "manual", version }
  const run = updaterAction(state).run ? ("updater" as const) : undefined
  switch (state.status) {
    case "checking":
      return { label: "settings.updates.action.checking", busy: true, version }
    case "available":
      return { label: "physicalsystems.update.to", params: { version: state.version }, run, tone: "accent" }
    case "downloading":
      return {
        ...(state.percent === undefined
          ? { label: "settings.updates.action.downloading" }
          : { label: "physicalsystems.update.downloading", params: { percent: Math.round(state.percent) } }),
        busy: true,
        tone: "accent",
      }
    case "ready":
      return { label: "toast.update.action.installRestart", run, tone: "accent" }
    case "installing":
      return { label: "settings.updates.action.installing", busy: true, tone: "accent" }
    case "blocked":
      return {
        label: state.recoverable ? "settings.updates.action.recover" : "settings.updates.action.attention",
        run,
        tone: "attention",
        message: state.message,
      }
    case "error":
      return { label: "physicalsystems.update.check", run, version, message: state.message }
    default:
      return { label: "physicalsystems.update.check", run, version }
  }
}
