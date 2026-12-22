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
/** A session is opened once this much moving time waits to be counted, or sooner when the run ended. */
const OPEN_AT_SECONDS = 60
const TICK_MS = 1_000
const RETRY_MS = 15_000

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

type Billing = { requestId: string; label: string; id?: string; counted: number; at: number }

/**
 * Bills robot time: the seconds the policy moved the arms, as measured by the caller.
 *
 * The service counts the wall time between a session's calls, so a session is held open exactly as long
 * as the measured time takes to count. It is opened once a minute of moving time waits (or as soon as the
 * run ended), reported every minute, and ended when the service has counted what was measured. What the
 * service confirms is taken off, so time a late, lost or capped call missed is counted in the next
 * session and nothing is counted twice. No session stays open while the robot stands still.
 *
 * It never throws and nothing waits for it, so a failed call or an empty balance cannot block, delay or
 * stop anything on the robot.
 */
export function createUsageReporter(input: { account: Pick<Account, "request"> }) {
  /** Measured moving seconds the service has not counted yet; a little below zero after an overshoot. */
  let owed = 0
  let label: string | undefined
  let flushing = false
  let billing: Billing | undefined
  let busy = false
  let resumeAt = 0
  let timer: ReturnType<typeof setInterval> | undefined
  const call = (path: string, body?: unknown) => input.account.request("POST", path, body)
  const wake = () => {
    if (timer) return
    timer = setInterval(() => void tick(), TICK_MS)
    timer.unref?.()
  }
  const settle = () => {
    if (billing || owed >= 1) return
    flushing = false
    clearInterval(timer)
    timer = undefined
  }
  /** Takes off what the service has counted in this session since its last answer. */
  const counted = (current: Billing, result: Record<string, unknown>) => {
    const seconds = record(result.session) ? result.session.seconds : undefined
    if (!count(seconds) || seconds < current.counted) throw new Error("INVALID_RESPONSE")
    if (billing !== current) return
    owed -= seconds - current.counted
    current.counted = seconds
    current.at = Date.now()
  }
  async function tick() {
    if (busy || Date.now() < resumeAt) return
    if (!billing) {
      if (!label || owed < (flushing ? 1 : OPEN_AT_SECONDS)) return settle()
      billing = { requestId: randomUUID(), label, counted: 0, at: Date.now() }
    }
    const current = billing
    // The service counts whole seconds: the session ends once less than one is left, the rest waits.
    const left = () => owed - (Date.now() - current.at) / 1000
    if (current.id && left() >= 1 && Date.now() - current.at < REPORT_MS) return
    busy = true
    try {
      if (!current.id) {
        // A repeated request id returns the same session, so a lost answer is asked for again safely.
        const result = await call("/api/usage/desktop/sessions", { requestId: current.requestId, label: current.label })
        const id = record(result.session) ? result.session.id : undefined
        if (typeof id !== "string" || !SESSION.test(id)) throw new Error("INVALID_RESPONSE")
        current.id = id
        counted(current, result)
        return
      }
      const end = left() < 1
      const result = await call(`/api/usage/desktop/sessions/${current.id}/${end ? "end" : "report"}`).catch(
        (error: unknown) => {
          // Closed by the service after ten quiet minutes (409), or a session of the account used before a
          // switch (404): it counts nothing more, and what is left is counted in a new session.
          if (!record(error) || ![404, 409].includes(Number(error.status))) throw error
        },
      )
      if (result) counted(current, result)
      if ((end || !result) && billing === current) billing = undefined
    } catch {
      resumeAt = Date.now() + RETRY_MS
    } finally {
      busy = false
      settle()
    }
  }
  const drop = () => {
    const current = billing
    owed = 0
    label = undefined
    billing = undefined
    settle()
    if (current?.id) void call(`/api/usage/desktop/sessions/${current.id}/end`).catch(() => {})
  }
  return {
    /** The policy moved the arms this many seconds under this model. */
    add(model: string, seconds: number) {
      if (!name(model) || !Number.isFinite(seconds) || seconds <= 0) return
      label = model
      owed += seconds
      wake()
    },
    /** The run ended: what is left is counted now, even less than a minute. */
    flush() {
      if (!billing && owed < 1) return
      flushing = true
      wake()
    },
    /** Signed out or no model: what was not counted yet is dropped and an open session is ended. */
    drop,
    dispose: drop,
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
