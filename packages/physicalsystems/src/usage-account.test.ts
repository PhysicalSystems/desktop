// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, jest, test } from "bun:test"
import { createUsageAccount, createUsageReporter, usageRequest } from "./usage-account"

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

test("a run is reported as one session: opened, reported once a minute, ended", async () => {
  jest.useFakeTimers()
  const shared = account((_method, path) => (path.endsWith("/sessions") ? { session: { id: "session-a" } } : {}))
  const reporter = createUsageReporter({ account: shared })
  reporter.start("Norbert 1.2")
  reporter.start("Norbert 1.2")
  await settle()
  expect(shared.calls).toEqual(["POST /api/usage/desktop/sessions"])
  expect(shared.bodies[0]).toMatchObject({ label: "Norbert 1.2" })
  expect(usageRequest("POST", "/api/usage/desktop/sessions", shared.bodies[0])).toBe(true)
  jest.advanceTimersByTime(59_000)
  await settle()
  expect(shared.calls).toHaveLength(1)
  jest.advanceTimersByTime(1_000)
  await settle()
  jest.advanceTimersByTime(60_000)
  await settle()
  expect(shared.calls.slice(1)).toEqual([
    "POST /api/usage/desktop/sessions/session-a/report",
    "POST /api/usage/desktop/sessions/session-a/report",
  ])
  reporter.stop()
  reporter.stop()
  await settle()
  expect(shared.calls.slice(3)).toEqual(["POST /api/usage/desktop/sessions/session-a/end"])
  jest.advanceTimersByTime(180_000)
  await settle()
  expect(shared.calls).toHaveLength(4)
})

// 409: closed after ten quiet minutes. 404: the session belongs to the account used before a switch.
for (const status of [409, 404])
  test(`a session refused with ${status} continues in a new one, and another model starts its own`, async () => {
    jest.useFakeTimers()
    const opened: string[] = []
    const shared = account((_method, path, body) => {
      if (path.endsWith("/sessions")) {
        opened.push((body as { requestId: string }).requestId)
        return { session: { id: `session-${opened.length}` } }
      }
      if (path === "/api/usage/desktop/sessions/session-1/report") throw failure(status)
      return {}
    })
    const reporter = createUsageReporter({ account: shared })
    reporter.start("Norbert 1.2")
    await settle()
    jest.advanceTimersByTime(60_000)
    await settle()
    jest.advanceTimersByTime(60_000)
    await settle()
    expect(shared.calls).toEqual([
      "POST /api/usage/desktop/sessions",
      "POST /api/usage/desktop/sessions/session-1/report",
      "POST /api/usage/desktop/sessions",
      "POST /api/usage/desktop/sessions/session-2/report",
    ])
    expect(new Set(opened).size).toBe(2)
    reporter.start("Norbert 1.1")
    await settle()
    expect(shared.calls.slice(4)).toEqual([
      "POST /api/usage/desktop/sessions/session-2/end",
      "POST /api/usage/desktop/sessions",
    ])
    expect(shared.bodies.at(-1)).toMatchObject({ label: "Norbert 1.1" })
    reporter.dispose()
  })

test("failed reports never surface: the same session is asked for again and stopping still works", async () => {
  jest.useFakeTimers()
  let online = false
  const shared = account((_method, path) => {
    if (!online) throw failure(503)
    return path.endsWith("/sessions") ? { session: { id: "session-a" } } : {}
  })
  const reporter = createUsageReporter({ account: shared })
  reporter.start("Norbert 1.2")
  await settle()
  jest.advanceTimersByTime(60_000)
  await settle()
  expect(shared.calls).toEqual(["POST /api/usage/desktop/sessions", "POST /api/usage/desktop/sessions"])
  expect(shared.bodies[1]).toEqual(shared.bodies[0])
  online = true
  jest.advanceTimersByTime(60_000)
  await settle()
  online = false
  jest.advanceTimersByTime(60_000)
  await settle()
  expect(shared.calls.slice(2)).toEqual([
    "POST /api/usage/desktop/sessions",
    "POST /api/usage/desktop/sessions/session-a/report",
  ])
  expect(shared.bodies[2]).toEqual(shared.bodies[0])
  reporter.stop()
  await settle()
  expect(shared.calls.at(-1)).toBe("POST /api/usage/desktop/sessions/session-a/end")
})
