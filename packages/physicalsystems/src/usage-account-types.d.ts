// SPDX-License-Identifier: Apache-2.0
/** One credit is `secondsPerCredit` of robot time; an accepted minute of demonstration earns `dataCreditsPerAcceptedMinute`. */
export type UsageUnit = { secondsPerCredit: number; dataCreditsPerAcceptedMinute: number }
export type UsageSummary = {
  unit: UsageUnit
  /** What is left. It can be below zero: reported robot time is counted, never refused. */
  balance: { credits: number; seconds: number }
  /** The robot run being reported now, or null when no robot reports. */
  session: { label: string; startedAt: string; seconds: number; credits: number } | null
  week: { since: string; seconds: number; credits: number }
  /** Credits earned by accepted demonstrations this week. */
  data: { acceptedSeconds: number; credits: number }
  /** Share of the credits since the last top-up that has been used, 0 to 1. */
  gauge: { usedCredits: number; totalCredits: number; fraction: number }
}
export type UsageState =
  | { status: "signed_out" | "unavailable" }
  | { status: "ready"; purchases: boolean; summary: UsageSummary; checkedAt: string }
export type UsageBridge = {
  /** Reads the signed-in account's own usage. It changes nothing. */
  read(): Promise<UsageState>
}
