// SPDX-License-Identifier: Apache-2.0
import { describe, expect, test } from "bun:test"
import type { UpdaterState } from "../updater"
import { appUpdate } from "./app-update"

describe("appUpdate", () => {
  const version = "0.1.0-beta.15"

  test("offers a check and names the installed version while there is nothing to install", () => {
    for (const status of ["idle", "up-to-date"] as const)
      expect(appUpdate({ status, mode: "preview" }, version)).toEqual({
        label: "physicalsystems.update.check",
        run: "updater",
        version,
      })
    expect(appUpdate({ status: "checking", mode: "preview" }, version)).toEqual({
      label: "settings.updates.action.checking",
      busy: true,
      version,
    })
  })

  test("a failed check can be repeated and keeps its explanation", () => {
    expect(appUpdate({ status: "error", message: "The update check failed." }, version)).toEqual({
      label: "physicalsystems.update.check",
      run: "updater",
      version,
      message: "The update check failed.",
    })
  })

  test("an installation without its own updater opens the download page instead", () => {
    expect(appUpdate({ status: "disabled" }, version)).toEqual({
      label: "physicalsystems.update.check",
      run: "manual",
      version,
    })
  })

  test("names the new version and follows it through download and installation", () => {
    const next = "0.1.0-beta.17"
    expect(appUpdate({ status: "available", version: next, mode: "preview" }, version)).toEqual({
      label: "physicalsystems.update.to",
      params: { version: next },
      run: "updater",
      tone: "accent",
    })
    expect(appUpdate({ status: "downloading", version: next }, version)).toEqual({
      label: "settings.updates.action.downloading",
      busy: true,
      tone: "accent",
    })
    expect(appUpdate({ status: "downloading", version: next, percent: 41.6 }, version)).toEqual({
      label: "physicalsystems.update.downloading",
      params: { percent: 42 },
      busy: true,
      tone: "accent",
    })
    expect(appUpdate({ status: "ready", version: next }, version)).toEqual({
      label: "toast.update.action.installRestart",
      run: "updater",
      tone: "accent",
    })
    expect(appUpdate({ status: "installing", version: next }, version)).toEqual({
      label: "settings.updates.action.installing",
      busy: true,
      tone: "accent",
    })
  })

  test("offers a click exactly when the shared updater action has an operation", async () => {
    // Imported here so this file still loads where the action's JSX modules cannot.
    const { updaterAction } = await import("../components/updater-action").catch(() => ({ updaterAction: undefined }))
    if (!updaterAction) return
    const states: UpdaterState[] = [
      { status: "idle" },
      { status: "checking" },
      { status: "up-to-date" },
      { status: "error", message: "failed" },
      { status: "available", version: "2.0.0" },
      { status: "downloading", version: "2.0.0", percent: 10 },
      { status: "ready", version: "2.0.0" },
      { status: "installing", version: "2.0.0" },
      { status: "blocked", version: "2.0.0", message: "unconfirmed", recoverable: true },
      { status: "blocked", version: "2.0.0", message: "unconfirmed" },
    ]
    for (const state of states) expect(Boolean(appUpdate(state).run)).toBe(Boolean(updaterAction(state).run))
  })

  test("an unconfirmed installation can only be inspected, never started again", () => {
    const blocked = { status: "blocked", version: "0.1.0-beta.17", message: "Installation unconfirmed" } as const
    expect(appUpdate({ ...blocked, recoverable: true }, version)).toEqual({
      label: "settings.updates.action.recover",
      run: "updater",
      tone: "attention",
      message: "Installation unconfirmed",
    })
    expect(appUpdate(blocked, version)).toEqual({
      label: "settings.updates.action.attention",
      run: undefined,
      tone: "attention",
      message: "Installation unconfirmed",
    })
  })
})
