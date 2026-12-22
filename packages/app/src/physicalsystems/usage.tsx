// SPDX-License-Identifier: Apache-2.0
import { createContext, createEffect, onCleanup, onMount, useContext, type ParentProps } from "solid-js"
import { createStore, reconcile } from "solid-js/store"
import { useLanguage } from "../runtime/i18n/language"
import type { UsageBridge, UsageState } from "../../../physicalsystems/src/usage-account-types"
import { useModelAccount } from "./model-account"
import { usageTime } from "./usage-format"

const REFRESH_MS = 60_000

function createUsage(bridge?: UsageBridge) {
  const [state, setState] = createStore<{ snapshot?: UsageState }>({})
  // Only the newest read is shown, so an answer from before a sign-in or sign-out cannot replace a later one.
  const reads = { started: 0 }
  return {
    enabled: Boolean(bridge),
    state,
    /** The usage to show, or undefined while signed out or while the service does not offer it. */
    ready: () => (state.snapshot?.status === "ready" ? state.snapshot : undefined),
    async read() {
      if (!bridge) return
      const read = ++reads.started
      const next = await bridge.read().catch((): UsageState => ({ status: "unavailable" }))
      if (read === reads.started) setState("snapshot", reconcile(next))
    },
  }
}

const Context = createContext<ReturnType<typeof createUsage>>()

/** Reads the account's usage about once a minute while the window can be seen. */
export function UsageProvider(props: ParentProps<{ bridge?: UsageBridge }>) {
  const usage = createUsage(props.bridge)
  const account = useModelAccount()
  // Signing in or out changes what there is to read.
  createEffect(() => {
    account?.state.snapshot?.status
    void usage.read()
  })
  onMount(() => {
    const visible = () => {
      if (document.visibilityState !== "hidden") void usage.read()
    }
    const timer = setInterval(visible, REFRESH_MS)
    document.addEventListener("visibilitychange", visible)
    onCleanup(() => {
      clearInterval(timer)
      document.removeEventListener("visibilitychange", visible)
    })
  })
  return <Context.Provider value={usage}>{props.children}</Context.Provider>
}

export function useUsage() {
  return useContext(Context)
}

/** Whole credits and robot time as the usage views word them. */
export function useUsageText() {
  const language = useLanguage()
  const number = (value: number) => new Intl.NumberFormat(language.intl()).format(Math.trunc(value))
  return {
    credits: (value: number) => language.t("physicalsystems.usage.credits", { credits: number(value) }),
    time(seconds: number) {
      const time = usageTime(seconds)
      return time.hours
        ? language.t("physicalsystems.usage.time", { hours: number(time.hours), minutes: time.minutes })
        : language.t("physicalsystems.usage.minutes", { minutes: time.minutes })
    },
    /** What is left, rounded to hours once there is more than one. */
    about(seconds: number) {
      if (seconds < 60) return language.t("physicalsystems.usage.about.none")
      return seconds < 3600
        ? language.t("physicalsystems.usage.about.minutes", { minutes: Math.floor(seconds / 60) })
        : language.t("physicalsystems.usage.about.hours", { hours: number(Math.round(seconds / 3600)) })
    },
  }
}
