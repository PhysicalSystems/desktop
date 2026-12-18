// SPDX-License-Identifier: Apache-2.0
import { onCleanup, Show } from "solid-js"
import { createStore } from "solid-js/store"
import { Portal } from "solid-js/web"
import { useLanguage } from "../runtime/i18n/language"
import { useSettingsDialog } from "../settings/command"
import { useUsage, useUsageText } from "./usage"

const RADIUS = 7
const LENGTH = 2 * Math.PI * RADIUS

/** A small ring that fills as the credits since the last top-up are used. Hidden while there is nothing to show. */
export function UsageGauge() {
  const usage = useUsage()
  const language = useLanguage()
  const text = useUsageText()
  const openUsage = useSettingsDialog("usage")
  const [state, setState] = createStore({ open: false, left: 0, bottom: 0 })
  const refs: { trigger?: HTMLButtonElement; timer?: ReturnType<typeof setTimeout> } = {}
  const show = () => {
    clearTimeout(refs.timer)
    const box = refs.trigger?.getBoundingClientRect()
    if (!box) return
    setState({
      open: true,
      left: Math.max(8, Math.min(box.left, window.innerWidth - 292)),
      bottom: window.innerHeight - box.top + 8,
    })
  }
  const hide = () => {
    clearTimeout(refs.timer)
    setState("open", false)
  }
  // The pointer may cross the gap between the ring and its panel.
  const leave = () => {
    clearTimeout(refs.timer)
    refs.timer = setTimeout(hide, 200)
  }
  onCleanup(() => clearTimeout(refs.timer))
  return (
    <Show when={usage?.ready()}>
      {(ready) => (
        <>
          <button
            ref={refs.trigger}
            type="button"
            class="ps-usage-gauge"
            aria-label={language.t("physicalsystems.usage.gauge", {
              percent: Math.round(ready().summary.gauge.fraction * 100),
            })}
            aria-expanded={state.open}
            onPointerEnter={show}
            onPointerLeave={leave}
            onFocus={show}
            onBlur={leave}
            onKeyDown={(event) => {
              if (event.key === "Escape") hide()
            }}
            onClick={() => {
              hide()
              openUsage()
            }}
          >
            <svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true">
              <circle class="ps-usage-ring-track" cx="9" cy="9" r={RADIUS} />
              <circle
                class="ps-usage-ring-fill"
                cx="9"
                cy="9"
                r={RADIUS}
                stroke-dasharray={`${ready().summary.gauge.fraction * LENGTH} ${LENGTH}`}
                transform="rotate(-90 9 9)"
              />
            </svg>
          </button>
          <Show when={state.open}>
            <Portal>
              <div
                class="ps-usage-panel"
                role="dialog"
                aria-label={language.t("physicalsystems.usage.title")}
                style={{ left: `${state.left}px`, bottom: `${state.bottom}px` }}
                onPointerEnter={() => clearTimeout(refs.timer)}
                onPointerLeave={leave}
              >
                <dl>
                  <dt>{language.t("physicalsystems.usage.session")}</dt>
                  <dd>
                    <Show when={ready().summary.session} fallback={language.t("physicalsystems.usage.session.none")}>
                      {(session) => (
                        <>
                          {text.time(session().seconds)} · {text.credits(session().credits)}
                        </>
                      )}
                    </Show>
                  </dd>
                  <dt>{language.t("physicalsystems.usage.week")}</dt>
                  <dd>
                    {text.time(ready().summary.week.seconds)} · {text.credits(ready().summary.week.credits)}
                  </dd>
                  <dt>{language.t("physicalsystems.usage.data.earned")}</dt>
                  <dd>{text.credits(ready().summary.data.credits)}</dd>
                </dl>
                <p>
                  {language.t("physicalsystems.usage.left", {
                    credits: text.credits(ready().summary.balance.credits),
                    about: text.about(ready().summary.balance.seconds),
                  })}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    hide()
                    openUsage()
                  }}
                >
                  {language.t("physicalsystems.usage.seeAll")}
                </button>
              </div>
            </Portal>
          </Show>
        </>
      )}
    </Show>
  )
}
