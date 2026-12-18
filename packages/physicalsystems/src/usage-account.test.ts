// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, jest, test } from "bun:test"
import { createUsageAccount, createUsageReporter, usageRequest } from "./usage-account"
import { usageService } from "./usage-service-fixture"

afterEach(() => {
  jest.useRealTimers()
})

const requestId = "8f6f1f0e-1c1d-4a57-9f3e-0c5b2d6a7e10"
const meta = { enabled: true, purchases: false, unit: { secondsPerCredit: 60, dataCreditsPerAcceptedMinute: 5 } }
const summary = {
  unit: { secondsPerCredit: 60, dataCreditsPerAcceptedMinute: 5 },
  balance: { credits: 2300, seconds: 138000 },
  session: {
    id: "session-a",
    label: "Norbert 1.2",
    startedAt: "2026-12-18T09:00:00.000Z",
    lastReportAt: "2026-12-18T10:12:00.000Z",
    endedAt: null,
    seconds: 4320,
    credits: 72,
  },
  openSessions: 1,
  week: { since: "2026-12-14T00:00:00.000Z", seconds: 50700, credits: 845 },
  data: { week: { acceptedSeconds: 2760, credits: 230 }, total: { acceptedSeconds: 2760, credits: 230 } },
  gauge: { usedCredits: 930, totalCredits: 3230, fraction: 0.288 },
  recent: [{ kind: "data", credits: 230, acceptedSeconds: 2760, createdAt: "2026-12-16T09:00:00.000Z" }],
}
const typed = {
  unit: { secondsPerCredit: 60, dataCreditsPerAcceptedMinute: 5 },
  balance: { credits: 2300, seconds: 138000 },
  session: { label: "Norbert 1.2", startedAt: "2026-12-18T09:00:00.000Z", seconds: 4320, credits: 72 },
  week: { since: "2026-12-14T00:00:00.000Z", seconds: 50700, credits: 845 },
  data: { acceptedSeconds: 2760, credits: 230 },
  gauge: { usedCredits: 930, totalCredits: 3230, fraction: 0.288 },
}
const failure = (status: number) => Object.assign(new Error("WORKCELL_HTTP_ERROR"), { status })

// The shared desktop account as the usage client sees it: a sign-in status and one request function.
function account(answer: (method: string, path: string, body?: unknown) => unknown, status = "signed_in") {
  const calls: string[] = []
  const bodies: unknown[] = []
  return {
    calls,
    bodies,
    snapshot: () => ({ status }),
    async request(method: unknown, path: unknown, body?: unknown) {
      calls.push(`${method} ${path}`)
      bodies.push(body)
      return answer(String(method), String(path), body) as Record<string, unknown>
    },
  }
}
const reads = (parts: { meta?: unknown; summary?: unknown }) =>
  account((_method, path) => {
    const value = path.endsWith("/meta") ? (parts.meta ?? meta) : (parts.summary ?? summary)
    if (value instanceof Error) throw value
    return value
  })

test("usage is read with two GETs for a signed-in account and passed on as a typed summary", async () => {
  const signedOut = account(() => ({}), "signed_out")
  expect(await createUsageAccount({ account: signedOut }).read()).toEqual({ status: "signed_out" })
  expect(signedOut.calls).toEqual([])
  const shared = reads({})
  const state = await createUsageAccount({ account: shared }).read()
  expect(state).toMatchObject({ status: "ready", purchases: false, summary: typed })
  if (state.status === "ready") expect(Object.keys(state.summary)).toEqual(Object.keys(typed))
  expect(shared.calls.sort()).toEqual(["GET /api/usage/desktop/summary", "GET /api/usage/meta"])
})

test("a balance below zero and a robot that is not reporting are ordinary answers", async () => {
  const state = await createUsageAccount({
    account: reads({ summary: { ...summary, balance: { credits: -12, seconds: -745 }, session: null } }),
  }).read()
  expect(state).toMatchObject({ status: "ready", summary: { balance: { credits: -12, seconds: -745 }, session: null } })
})

test("usage that is not deployed, switched off or malformed is not shown", async () => {
  for (const parts of [
    { summary: failure(404) },
    { summary: failure(503) },
    { meta: failure(404) },
    { meta: { ...meta, enabled: false } },
    { meta: { enabled: true, unit: meta.unit } },
    { summary: {} },
    { summary: { ...summary, balance: { credits: "2300", seconds: 138000 } } },
    { summary: { ...summary, balance: { credits: 2300.5, seconds: 138000 } } },
    { summary: { ...summary, week: { ...summary.week, seconds: -1 } } },
    { summary: { ...summary, week: { ...summary.week, since: "last Monday" } } },
    { summary: { ...summary, session: { ...summary.session, label: "" } } },
    { summary: { ...summary, session: { ...summary.session, label: "x".repeat(121) } } },
    { summary: { ...summary, session: "Norbert 1.2" } },
    { summary: { ...summary, data: { total: summary.data.total } } },
    { summary: { ...summary, gauge: { ...summary.gauge, fraction: 1.5 } } },
    { summary: { ...summary, gauge: { ...summary.gauge, fraction: Number.NaN } } },
    { summary: { ...summary, unit: { secondsPerCredit: 0, dataCreditsPerAcceptedMinute: 5 } } },
  ])
    expect(await createUsageAccount({ account: reads(parts) }).read()).toEqual({ status: "unavailable" })
})

test("only the account's own usage reads and robot-time reports may be sent", () => {
  for (const [method, path, body] of [
    ["GET", "/api/usage/meta", undefined],
    ["GET", "/api/usage/desktop/summary", undefined],
    ["POST", "/api/usage/desktop/sessions", { requestId, label: "Norbert 1.2" }],
    ["POST", "/api/usage/desktop/sessions/session-a/report", undefined],
    ["POST", "/api/usage/desktop/sessions/session-a/end", undefined],
  ] as const)
    expect(usageRequest(method, path, body)).toBe(true)
  for (const [method, path, body] of [
    ["POST", "/api/usage/grants", { requestId, email: "a@example.invalid", kind: "grant", credits: 100 }],
    ["GET", "/api/usage/summary", undefined],
    ["GET", "/api/usage/desktop/summary?account=other", undefined],
    ["GET", "/api/usage/desktop/summary", {}],
    ["POST", "/api/usage/desktop/summary", undefined],
    ["PUT", "/api/usage/desktop/sessions/session-a/report", undefined],
    ["DELETE", "/api/usage/desktop/sessions/session-a", undefined],
    ["POST", "/api/usage/desktop/sessions", undefined],
    ["POST", "/api/usage/desktop/sessions", { requestId: "1", label: "Norbert 1.2" }],
    ["POST", "/api/usage/desktop/sessions", { requestId, label: "" }],
    ["POST", "/api/usage/desktop/sessions", { requestId, label: "x".repeat(121) }],
    ["POST", "/api/usage/desktop/sessions", { requestId, label: "Norbert 1.2", seconds: 900 }],
    ["POST", "/api/usage/desktop/sessions/session-a/report", { seconds: 900 }],
    ["POST", "/api/usage/desktop/sessions/../grants/report", undefined],
    ["POST", "/api/usage/desktop/sessions/session-a/credit", undefined],
    ["GET", "https://example.invalid/api/usage/meta", undefined],
    ["GET", 7, undefined],
  ] as const)
    expect(usageRequest(method, path, body)).toBe(false)
})

const settle = async () => {
  for (const _ of Array.from({ length: 20 })) await Promise.resolve()
}
/** Lets the clock run, a second at a time. */
const pass = async (seconds: number) => {
  for (const _ of Array.from({ length: seconds })) {
    jest.advanceTimersByTime(1_000)
    await settle()
  }
}
const begin = () => {
  jest.useFakeTimers()
  jest.setSystemTime(new Date("2026-12-16T09:00:00.000Z"))
}

test("moving time is billed exactly: a session opens once a minute waits, reports each minute and ends when counted", async () => {
  begin()
  const usage = usageService()
  const reporter = createUsageReporter({ account: usage.account })
  reporter.add("Norbert 1.2", 30)
  await pass(20)
  expect(usage.calls).toEqual([])
  reporter.add("Norbert 1.2", 100)
  await pass(1)
  expect(usage.calls).toEqual(["POST /api/usage/desktop/sessions"])
  expect([...usage.sessions.values()][0]).toMatchObject({ label: "Norbert 1.2" })
  await pass(140)
  expect(usage.calls.slice(1)).toEqual([
    "POST /api/usage/desktop/sessions/session-1/report",
    "POST /api/usage/desktop/sessions/session-1/report",
    "POST /api/usage/desktop/sessions/session-1/end",
  ])
  expect(usage.counted()).toBe(130)
  expect(usage.open()).toBe(0)
  await pass(300)
  expect(usage.calls).toHaveLength(4)
  reporter.dispose()
})

test("less than a minute waits until the run ends, then is billed at once", async () => {
  begin()
  const usage = usageService()
  const reporter = createUsageReporter({ account: usage.account })
  reporter.add("Norbert 1.2", 12.5)
  reporter.add("Norbert 1.2", 8)
  await pass(120)
  expect(usage.calls).toEqual([])
  reporter.flush()
  await pass(30)
  expect(usage.counted()).toBe(20)
  expect(usage.calls).toEqual(["POST /api/usage/desktop/sessions", "POST /api/usage/desktop/sessions/session-1/end"])
  reporter.flush()
  await pass(30)
  expect(usage.calls).toHaveLength(2)
})

test("a session the service closed after ten quiet minutes continues in a new one, and nothing is counted twice", async () => {
  begin()
  const usage = usageService()
  const reporter = createUsageReporter({ account: usage.account })
  reporter.add("Norbert 1.2", 200)
  await pass(61)
  expect(usage.counted()).toBe(60)
  usage.state.down = true
  await pass(11 * 60)
  usage.state.down = false
  await pass(200)
  expect(usage.counted()).toBe(200)
  expect(usage.sessions.size).toBe(2)
  expect(usage.open()).toBe(0)
  reporter.dispose()
})

test("after a switch of account the old session answers 404 and what is left is counted under the new account", async () => {
  begin()
  const usage = usageService()
  const reporter = createUsageReporter({ account: usage.account })
  reporter.add("Norbert 1.2", 150)
  await pass(61)
  usage.state.account = "account-b"
  await pass(200)
  expect([usage.counted("account-a"), usage.counted("account-b")]).toEqual([60, 90])
  reporter.dispose()
})

test("a call that comes late counts too much once; the overshoot is taken off the next time", async () => {
  begin()
  const usage = usageService()
  const reporter = createUsageReporter({ account: usage.account })
  reporter.add("Norbert 1.2", 70)
  await pass(69)
  usage.state.down = true
  await pass(10)
  usage.state.down = false
  await pass(30)
  expect(usage.counted()).toBeGreaterThan(70)
  reporter.add("Norbert 1.1", 100)
  await pass(200)
  expect(usage.counted()).toBe(170)
  expect([...usage.sessions.values()].at(-1)).toMatchObject({ label: "Norbert 1.1" })
})

test("failures never surface and are retried after a pause; dropping ends the open session", async () => {
  begin()
  const usage = usageService()
  usage.state.down = true
  const reporter = createUsageReporter({ account: usage.account })
  reporter.add("Norbert 1.2", 90)
  await pass(60)
  // One attempt, then one every 15 seconds.
  expect(usage.calls.length).toBeLessThanOrEqual(5)
  usage.state.down = false
  await pass(16)
  expect(usage.open()).toBe(1)
  reporter.drop()
  await settle()
  expect(usage.calls.at(-1)).toBe("POST /api/usage/desktop/sessions/session-1/end")
  expect(usage.open()).toBe(0)
  const calls = usage.calls.length
  await pass(300)
  expect(usage.calls).toHaveLength(calls)
  for (const [label, seconds] of [
    ["", 10],
    ["Norbert 1.2", 0],
    ["Norbert 1.2", -5],
    ["Norbert 1.2", Number.NaN],
  ] as const)
    reporter.add(label, seconds)
  reporter.flush()
  await pass(30)
  expect(usage.calls).toHaveLength(calls)
})
