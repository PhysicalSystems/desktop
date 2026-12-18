// SPDX-License-Identifier: Apache-2.0
import { onMount, Show } from "solid-js"
import { useLanguage } from "../runtime/i18n/language"
import { useUsage, useUsageText } from "./usage"
import { earnedMinutes, usageShare } from "./usage-format"
import "./physicalsystems.css"

/** One period of robot time with a thin bar for its share of the credits. */
function UsagePeriod(props: { title: string; detail?: string; seconds: number; credits: number; left: number }) {
  const text = useUsageText()
  return (
    <div data-component="settings-row" class="ps-usage-period">
      <div data-slot="settings-row-copy">
        <div data-slot="settings-row-title">{props.title}</div>
        <Show when={props.detail}>
          <div data-slot="settings-row-description">{props.detail}</div>
        </Show>
      </div>
      <div class="ps-usage-figures">
        <span>{text.time(props.seconds)}</span>
        <span>{text.credits(props.credits)}</span>
      </div>
      <div class="ps-usage-bar" aria-hidden="true">
        <i style={{ width: `${usageShare(props.seconds, props.left) * 100}%` }} />
      </div>
    </div>
  )
}

/** Settings › Usage: what the account has, what its robots used and what its demonstrations earned. */
export function UsageSettings() {
  const usage = useUsage()
  const language = useLanguage()
  const text = useUsageText()
  onMount(() => void usage?.read())
  return (
    <>
      <div class="settings-tab-header">
        <div class="settings-tab-header-row">
          <h2 class="settings-tab-title">{language.t("physicalsystems.usage.title")}</h2>
        </div>
      </div>
      <div class="settings-tab-body settings-tab-body--sectioned">
        <Show
          when={usage?.ready()}
          fallback={
            <p class="ps-usage-plain" role="status">
              {language.t(
                usage?.state.snapshot?.status === "signed_out"
                  ? "physicalsystems.usage.signedOut"
                  : "physicalsystems.usage.unavailable",
              )}
            </p>
          }
        >
          {(ready) => (
            <>
              <div class="settings-section">
                <h3 class="settings-section-title">{language.t("physicalsystems.usage.credits.title")}</h3>
                <div data-component="settings-list">
                  <div data-component="settings-row" class="ps-usage-balance">
                    <strong>{text.credits(ready().summary.balance.credits)}</strong>
                    <span>{text.about(ready().summary.balance.seconds)}</span>
                  </div>
                  <Show
                    when={ready().summary.session}
                    fallback={
                      <div data-component="settings-row">
                        <div data-slot="settings-row-copy">
                          <div data-slot="settings-row-title">{language.t("physicalsystems.usage.session")}</div>
                          <div data-slot="settings-row-description">
                            {language.t("physicalsystems.usage.session.none")}
                          </div>
                        </div>
                      </div>
                    }
                  >
                    {(session) => (
                      <UsagePeriod
                        title={language.t("physicalsystems.usage.session")}
                        detail={session().label}
                        seconds={session().seconds}
                        credits={session().credits}
                        left={ready().summary.balance.seconds}
                      />
                    )}
                  </Show>
                  <UsagePeriod
                    title={language.t("physicalsystems.usage.week")}
                    seconds={ready().summary.week.seconds}
                    credits={ready().summary.week.credits}
                    left={ready().summary.balance.seconds}
                  />
                </div>
                <p class="ps-usage-plain" data-usage-rule>
                  {language.t("physicalsystems.usage.robotTime")}
                </p>
                <Show when={!ready().purchases}>
                  <p class="ps-usage-plain">{language.t("physicalsystems.usage.credits.added")}</p>
                </Show>
              </div>
              <div class="settings-section">
                <h3 class="settings-section-title">{language.t("physicalsystems.usage.data.title")}</h3>
                <div data-component="settings-list">
                  <div data-component="settings-row">
                    <div data-slot="settings-row-copy">
                      <div data-slot="settings-row-title">
                        {language.t("physicalsystems.usage.data.added", {
                          credits: text.credits(ready().summary.data.credits),
                        })}
                      </div>
                      <div data-slot="settings-row-description">
                        {language.t("physicalsystems.usage.data.accepted", {
                          accepted: text.time(ready().summary.data.acceptedSeconds),
                          earned: text.time(ready().summary.data.credits * ready().summary.unit.secondsPerCredit),
                        })}
                      </div>
                    </div>
                  </div>
                </div>
                <p class="ps-usage-plain">
                  {language.t("physicalsystems.usage.data.rule", { minutes: earnedMinutes(ready().summary.unit) })}
                </p>
              </div>
            </>
          )}
        </Show>
      </div>
    </>
  )
}
