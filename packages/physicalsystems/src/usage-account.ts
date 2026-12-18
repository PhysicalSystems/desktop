// SPDX-License-Identifier: Apache-2.0
// Usage credits of the signed-in account: what is left, what its robots used and what its
// demonstrations earned. Main-process only; the renderer receives the summary, never the credential.
import { randomUUID } from "node:crypto"
import type { UsageState, UsageSummary, UsageUnit } from "./usage-account-types"

type Account = {
  snapshot(): { status: string }
  request(method: unknown, path: unknown, body?: unknown): Promise<Record<string, unknown>>
}

const SESSION = /^[A-Za-z0-9_-]{1,160}$/
const REQUEST_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const REPORT_MS = 60_000

/** The usage requests the shared desktop account may send with its credential. */
export function usageRequest(method: unknown, path: unknown, body?: unknown) {
  if (typeof path !== "string") return false
  if (method === "GET") return body === undefined && /^\/api\/usage\/(?:meta|desktop\/summary)$/.test(path)
  if (method !== "POST") return false
  if (path === "/api/usage/desktop/sessions")
    return (
      record(body) &&
      Object.keys(body).every((key) => ["requestId", "label"].includes(key)) &&
      typeof body.requestId === "string" &&
      REQUEST_ID.test(body.requestId) &&
      name(body.label)
    )
  return body === undefined && /^\/api\/usage\/desktop\/sessions\/[A-Za-z0-9_-]{1,160}\/(?:report|end)$/.test(path)
}

/** Reads the account's usage. Anything but a complete, well-formed answer is "unavailable", which hides the views. */
export function createUsageAccount(input: { account: Account }) {
  return {
    async read(): Promise<UsageState> {
      if (input.account.snapshot().status !== "signed_in") return { status: "signed_out" }
      return Promise.all([
        input.account.request("GET", "/api/usage/meta"),
        input.account.request("GET", "/api/usage/desktop/summary"),
      ]).then(
        ([meta, summary]): UsageState => {
          const value = meta.enabled === true ? readSummary(summary) : undefined
          if (!value || typeof meta.purchases !== "boolean") return { status: "unavailable" }
          return { status: "ready", purchases: meta.purchases, summary: value, checkedAt: new Date().toISOString() }
        },
        // Not deployed (404), switched off (503), offline or signed out meanwhile: there is nothing to show.
        (): UsageState => ({ status: input.account.snapshot().status === "signed_in" ? "unavailable" : "signed_out" }),
      )
    },
  }
}

/**
 * Reports robot time while a run under a model is active: one session per run, a report about once a
 * minute, an end when the run stops. Reporting only counts time. It never throws and nothing waits for
 * it, so a failed report or an empty balance cannot block, delay or stop anything on the robot.
 */
export function createUsageReporter(input: { account: Pick<Account, "request"> }) {
  let active: { label: string; requestId: string; sessionId?: string } | undefined
  let timer: ReturnType<typeof setInterval> | undefined
  let queue = Promise.resolve()
  const run = (operation: () => Promise<void>) => {
    queue = queue.then(operation).catch(() => {})
  }
  const open = async (run: NonNullable<typeof active>) => {
    const result = await input.account.request("POST", "/api/usage/desktop/sessions", {
      requestId: run.requestId,
      label: run.label,
    })
    const id = record(result.session) ? result.session.id : undefined
    if (typeof id === "string" && SESSION.test(id)) run.sessionId = id
  }
  const report = async () => {
    const run = active
    if (!run) return
    // A session that could not be opened is asked for again with the same request id.
    if (!run.sessionId) return open(run)
    await input.account.request("POST", `/api/usage/desktop/sessions/${run.sessionId}/report`).catch((error) => {
      // Closed after ten quiet minutes (409), or not this account's session after a switch of account (404):
      // the run goes on in a new session.
      if (!record(error) || ![404, 409].includes(Number(error.status)) || active !== run) throw error
      active = { label: run.label, requestId: randomUUID() }
      return open(active)
    })
  }
  const stop = () => {
    const run = active
    active = undefined
    clearInterval(timer)
    timer = undefined
    if (!run) return
    queue = queue
      .then(async () => {
        if (run.sessionId) await input.account.request("POST", `/api/usage/desktop/sessions/${run.sessionId}/end`)
      })
      .catch(() => {})
  }
  return {
    /** A run under this model is active. Calling it again for the same model changes nothing. */
    start(label: string) {
      if (!name(label) || active?.label === label) return
      stop()
      const started = { label, requestId: randomUUID() }
      active = started
      run(() => open(started))
      timer = setInterval(() => run(report), REPORT_MS)
      timer.unref?.()
    },
    /** The run stopped. */
    stop,
    dispose: stop,
  }
}

function readSummary(value: Record<string, unknown>): UsageSummary | undefined {
  const unit = readUnit(value.unit)
  const session = readSession(value.session)
  const balance = value.balance
  const week = value.week
  const data = record(value.data) ? value.data.week : undefined
  const gauge = value.gauge
  if (
    !unit ||
    session === undefined ||
    !record(balance) ||
    !whole(balance.credits) ||
    !whole(balance.seconds) ||
    !record(week) ||
    !date(week.since) ||
    !count(week.seconds) ||
    !count(week.credits) ||
    !record(data) ||
    !count(data.acceptedSeconds) ||
    !count(data.credits) ||
    !record(gauge) ||
    !count(gauge.usedCredits) ||
    !count(gauge.totalCredits) ||
    typeof gauge.fraction !== "number" ||
    !(gauge.fraction >= 0 && gauge.fraction <= 1)
  )
    return
  return {
    unit,
    balance: { credits: balance.credits, seconds: balance.seconds },
    session,
    week: { since: week.since, seconds: week.seconds, credits: week.credits },
    data: { acceptedSeconds: data.acceptedSeconds, credits: data.credits },
    gauge: { usedCredits: gauge.usedCredits, totalCredits: gauge.totalCredits, fraction: gauge.fraction },
  }
}

/** Null when no robot reports; undefined for a malformed session. */
function readSession(value: unknown): UsageSummary["session"] | undefined {
  if (value === null) return null
  if (!record(value) || !name(value.label) || !date(value.startedAt) || !count(value.seconds) || !count(value.credits))
    return
  return { label: value.label, startedAt: value.startedAt, seconds: value.seconds, credits: value.credits }
}

function readUnit(value: unknown): UsageUnit | undefined {
  if (!record(value) || !count(value.secondsPerCredit) || !count(value.dataCreditsPerAcceptedMinute)) return
  if (value.secondsPerCredit < 1 || value.secondsPerCredit > 86_400 || value.dataCreditsPerAcceptedMinute > 10_000)
    return
  return {
    secondsPerCredit: value.secondsPerCredit,
    dataCreditsPerAcceptedMinute: value.dataCreditsPerAcceptedMinute,
  }
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}
/** A whole number, possibly below zero. */
function whole(value: unknown): value is number {
  return Number.isSafeInteger(value)
}
function count(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) >= 0
}
function date(value: unknown): value is string {
  return typeof value === "string" && value.length <= 40 && Number.isFinite(Date.parse(value))
}
/** A model's display name, shown as text. */
function name(value: unknown): value is string {
  return (
    typeof value === "string" && value.trim().length > 0 && value.length <= 120 && !/[\u0000-\u001f\u007f]/.test(value)
  )
}
