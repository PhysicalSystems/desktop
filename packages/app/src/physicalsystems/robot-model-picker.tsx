// SPDX-License-Identifier: Apache-2.0
import { createEffect, createMemo, For, onCleanup, Show, type JSX, type ParentProps } from "solid-js"
import { createStore } from "solid-js/store"
import { Portal } from "solid-js/web"
import { Icon } from "@opencode/ui/icon"
import { useLanguage } from "../runtime/i18n/language"
import { usePlatform } from "../runtime/platform/platform"
import { showToast } from "../shell/notifications/toast"
import { useModelAccount } from "./model-account"

function ModelMenu(
  props: ParentProps<{
    label: string
    trigger: JSX.Element
    action: string
    compact?: boolean
    /** A short list of rows instead of a form. */
    list?: boolean
    onOpen?: () => void
  }>,
) {
  const [state, setState] = createStore({ open: false, left: 0, offset: 0, above: true, height: 520 })
  let trigger: HTMLButtonElement | undefined
  let panel: HTMLDivElement | undefined
  const close = () => setState("open", false)
  createEffect(() => {
    if (!state.open) return
    const outside = (event: PointerEvent) => {
      if (!panel?.contains(event.target as Node) && !trigger?.contains(event.target as Node)) close()
    }
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        close()
        trigger?.focus()
      }
    }
    const scrolled = (event: Event) => {
      if (!panel?.contains(event.target as Node)) close()
    }
    document.addEventListener("pointerdown", outside)
    document.addEventListener("keydown", keyboard)
    window.addEventListener("resize", close)
    window.addEventListener("scroll", scrolled, true)
    queueMicrotask(() => panel?.querySelector<HTMLElement>("button, select, a")?.focus({ preventScroll: true }))
    onCleanup(() => {
      document.removeEventListener("pointerdown", outside)
      document.removeEventListener("keydown", keyboard)
      window.removeEventListener("resize", close)
      window.removeEventListener("scroll", scrolled, true)
    })
  })
  return (
    <>
      <button
        ref={trigger}
        type="button"
        class={props.compact ? "ps-robot-model-trigger" : "ps-settings-button ps-account-trigger"}
        data-action={props.action}
        aria-label={props.label}
        title={props.label}
        aria-haspopup="dialog"
        aria-expanded={state.open}
        onClick={() => {
          if (!state.open) props.onOpen?.()
          const rect = trigger!.getBoundingClientRect()
          const above = rect.top >= 300 || rect.top > window.innerHeight - rect.bottom
          setState({
            open: !state.open,
            left: Math.max(8, Math.min(rect.left, window.innerWidth - 348)),
            above,
            offset: above ? window.innerHeight - rect.top + 8 : rect.bottom + 8,
            height: Math.max(
              60,
              Math.min(520, window.innerHeight * 0.65, above ? rect.top - 16 : window.innerHeight - rect.bottom - 16),
            ),
          })
        }}
      >
        {props.trigger}
      </button>
      <Show when={state.open}>
        <Portal>
          <div
            ref={panel}
            class="ps-model-menu"
            classList={{ "ps-model-list": props.list }}
            role="dialog"
            aria-label={props.label}
            style={{
              left: `${state.left}px`,
              bottom: state.above ? `${state.offset}px` : undefined,
              top: state.above ? undefined : `${state.offset}px`,
              "max-height": `${state.height}px`,
            }}
          >
            {props.children}
          </div>
        </Portal>
      </Show>
    </>
  )
}

function AccountError() {
  const account = useModelAccount()!
  const language = useLanguage()
  return (
    <Show when={account.state.failed || account.state.snapshot?.error}>
      <p role="alert" class="ps-model-error">
        {language.t(
          `physicalsystems.account.error.${account.state.failed ? "UNAVAILABLE" : account.state.snapshot!.error!}`,
        )}
      </p>
    </Show>
  )
}

function CompanyChoice() {
  const account = useModelAccount()!
  const language = useLanguage()
  return (
    <Show when={account.state.snapshot?.status === "signed_in"}>
      <Show
        when={account.state.snapshot!.companies.length}
        fallback={<p>{language.t("physicalsystems.account.noCompanies")}</p>}
      >
        <label>
          {language.t("physicalsystems.account.company")}
          <select
            data-model-company
            value={account.state.snapshot!.companyId ?? ""}
            disabled={account.state.pending}
            onChange={(event) => void account.company(event.currentTarget.value)}
          >
            <For each={account.state.snapshot!.companies}>
              {(company) => <option value={company.id}>{company.name}</option>}
            </For>
          </select>
        </label>
      </Show>
    </Show>
  )
}

export function ModelAccountMenu(props: { expanded: boolean }) {
  const account = useModelAccount()
  const language = useLanguage()
  const platform = usePlatform()
  const identity = () => account?.state.snapshot?.account
  const openPortal = async () => {
    const url = "https://physicalsystems.ai/model-delivery"
    const opened = await Promise.resolve()
      .then(async () => await platform.openExternal(url))
      .catch(() => false)
    if (opened === false)
      showToast({
        title: language.t("physicalsystems.portal.failed"),
        description: language.t("physicalsystems.portal.openManually", { url }),
      })
  }
  return (
    <Show when={account?.enabled}>
      <ModelMenu
        action="physicalsystems-account"
        label={language.t("physicalsystems.account.title")}
        trigger={
          <>
            <span class="ps-account-avatar" aria-hidden="true">
              {identity()?.name.slice(0, 1).toUpperCase() ?? "P"}
            </span>
            <Show when={props.expanded}>
              <span class="ps-account-name">{identity()?.name ?? language.t("physicalsystems.account.signIn")}</span>
            </Show>
          </>
        }
      >
        <strong>{identity()?.name ?? language.t("physicalsystems.account.title")}</strong>
        <Show when={identity()}>
          <p class="ps-model-muted">{identity()!.email}</p>
        </Show>
        <AccountError />
        <Show when={account!.state.snapshot?.pending}>
          {(pending) => (
            <>
              <p>
                {language.t(
                  pending().userCode
                    ? "physicalsystems.account.completeSignIn"
                    : "physicalsystems.account.browserSignIn",
                )}
              </p>
              <Show when={pending().userCode}>
                <code class="ps-model-code">{pending().userCode}</code>
              </Show>
              <button onClick={() => void platform.openExternal(pending().verificationUrl)}>
                {language.t("physicalsystems.rooms.openBrowser")}
              </button>
              <button disabled={account!.state.pending} onClick={() => void account!.cancel()}>
                {language.t("physicalsystems.account.cancel")}
              </button>
            </>
          )}
        </Show>
        <Show when={!account!.state.snapshot?.pending && account!.state.snapshot?.status !== "signed_in"}>
          <button data-model-sign-in disabled={account!.state.pending} onClick={() => void account!.signIn()}>
            {language.t("physicalsystems.account.google")}
          </button>
        </Show>
        <CompanyChoice />
        <Show when={account!.state.snapshot?.status === "signed_in" && !account!.state.snapshot?.syncEnabled}>
          <button disabled={account!.state.pending} onClick={() => void account!.signIn()}>
            {language.t("physicalsystems.account.enableSync")}
          </button>
        </Show>
        <button data-ps-company-models onClick={() => void openPortal()}>
          <Icon name="outline-square-arrow" />
          {language.t("physicalsystems.portal.label")}
        </button>
        <button disabled={account!.state.pending} onClick={() => void account!.refresh()}>
          {language.t("physicalsystems.account.refresh")}
        </button>
        <Show when={identity() || account!.state.snapshot?.status === "unavailable"}>
          <button data-model-sign-out disabled={account!.state.pending} onClick={() => void account!.signOut()}>
            {language.t("physicalsystems.account.signOut")}
          </button>
        </Show>
      </ModelMenu>
    </Show>
  )
}

/** The released robot models of the account, newest first. Choosing one only records the choice. */
export function RobotModelPicker() {
  const account = useModelAccount()
  const language = useLanguage()
  const [state, setState] = createStore({ notes: false })
  const versions = () => account?.state.snapshot?.versions ?? []
  const selected = createMemo(() => {
    const value = account?.state.snapshot?.selection
    return value?.kind === "version" ? versions().find((version) => version.id === value.id) : undefined
  })
  return (
    <Show when={account?.enabled}>
      <ModelMenu
        compact
        list
        action="prompt-robot-model"
        label={language.t("physicalsystems.models.choose")}
        onOpen={() => {
          setState("notes", false)
          void account!.refresh()
        }}
        trigger={
          <>
            <span>{selected()?.displayName ?? language.t("physicalsystems.models.label")}</span>
            <Icon name="chevron-down" />
          </>
        }
      >
        <Show
          when={account!.state.snapshot?.status === "signed_in"}
          fallback={
            <div class="ps-model-signed-out">
              <p>{language.t("physicalsystems.models.signedOut")}</p>
              <button disabled={account!.state.pending} onClick={() => void account!.signIn()}>
                {language.t("physicalsystems.account.signIn")}
              </button>
            </div>
          }
        >
          <AccountError />
          <Show
            when={versions()[0]}
            fallback={<p class="ps-model-empty">{language.t("physicalsystems.models.none")}</p>}
          >
            {(newest) => (
              <>
                <div class="ps-model-versions" role="group" aria-label={language.t("physicalsystems.models.choose")}>
                  <For each={versions()}>
                    {(version) => (
                      <button
                        class="ps-model-row"
                        aria-pressed={selected()?.id === version.id}
                        disabled={account!.state.pending}
                        onClick={() => void account!.select({ kind: "version", id: version.id, pinned: false })}
                      >
                        <span>{version.displayName}</span>
                        <Show when={selected()?.id === version.id}>
                          <Icon name="check-small" />
                        </Show>
                      </button>
                    )}
                  </For>
                </div>
                <hr />
                <button
                  class="ps-model-row"
                  aria-expanded={state.notes}
                  onClick={() => setState("notes", !state.notes)}
                >
                  <span>{language.t("physicalsystems.models.whatsNew")}</span>
                  <span class="ps-model-muted">{newest().version.replace(/^v/, "")}</span>
                  <Icon name="chevron-right" />
                </button>
                <Show when={state.notes}>
                  <section class="ps-model-notes" aria-label={language.t("physicalsystems.models.whatsNew")}>
                    <strong>{newest().displayName}</strong>
                    <span class="ps-model-muted">
                      {new Date(newest().approvedAt).toLocaleDateString(language.intl(), { dateStyle: "medium" })}
                    </span>
                    <ul>
                      <For each={newest().releaseNotes}>{(note) => <li>{note}</li>}</For>
                    </ul>
                  </section>
                </Show>
              </>
            )}
          </Show>
        </Show>
      </ModelMenu>
    </Show>
  )
}
