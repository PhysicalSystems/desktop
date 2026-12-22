// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, jest, test } from "bun:test"
import type { LeLabRun } from "./lelab"
import type { ModelAccountState } from "./model-account-types"
import { createUsageReporter } from "./usage-account"
import { createRobotTime, robotModelName } from "./usage-robot-time"
import { usageService } from "./usage-service-fixture"

afterEach(() => {
  jest.useRealTimers()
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
  return Date.now()
}

/**
 * A LeLab run on the test's clock: segments of a phase, LeLab's `moving` flag, and whether the policy
 * moves the arms (only that grows `moved_seconds`, as in LeLab). After the last segment the run is stopped.
 */
function lelab(segments: [seconds: number, phase: string, policy: boolean][], runId = "run-a") {
  const start = Date.now()
  const reads = { count: 0 }
  const run = async (): Promise<LeLabRun> => {
    reads.count++
    let elapsed = (Date.now() - start) / 1000
    let moved = 0
    for (const [seconds, phase, policy] of segments) {
      const spent = Math.min(elapsed, seconds)
      if (policy) moved += spent
      if (elapsed < seconds) return { phase, runId, movedSeconds: moved }
      elapsed -= seconds
    }
    return { phase: "stopped", runId, movedSeconds: moved }
  }
  return { run, reads }
}

/** Bursts as a pedal gives them: the policy moves for `on` seconds, then the plan stands still for `off`. */
const bursts = (count: number, on: number, off: number) =>
  Array.from({ length: count }).flatMap((): [number, string, boolean][] => [
    [on, "moving", true],
    [off, "armed", false],
  ])

function fakeReporter() {
  const log: string[] = []
  return {
    log,
    added: () =>
      log.filter((item) => item.startsWith("add ")).reduce((sum, item) => sum + Number(item.split(" ").at(-1)), 0),
    add: (label: string, seconds: number) => log.push(`add ${label} ${seconds}`),
    flush: () => log.push("flush"),
    drop: () => log.push("drop"),
    dispose: () => log.push("dispose"),
  }
}

test("a run armed for ten minutes that moves three minutes bills 180 seconds", async () => {
  begin()
  const usage = usageService()
  const run = lelab([[20, "preparing", false], [300, "armed", false], ...bursts(36, 5, 5), [300, "armed", false]])
  const time = createRobotTime({
    run: run.run,
    model: () => "Norbert 1.2",
    reporter: createUsageReporter({ account: usage.account }),
  })
  await settle()
  await pass(320)
  // Standing still is not robot time: nothing is opened while the robot waits.
  expect(usage.calls).toEqual([])
  await pass(360)
  await pass(300)
  expect(usage.counted()).toBe(180)
  // No session is held open while the robot stands still after its last move.
  expect(usage.open()).toBe(0)
  await pass(120)
  expect(usage.counted()).toBe(180)
  time.dispose()
})

test("takeover and going back bill nothing, even while LeLab moves the arms for them", async () => {
  begin()
  const usage = usageService()
  const run = lelab([
    [60, "takeover", false],
    [90, "going_back", false],
    [30, "moving", true],
    [120, "takeover", false],
  ])
  const time = createRobotTime({
    run: run.run,
    model: () => "Norbert 1.2",
    reporter: createUsageReporter({ account: usage.account }),
  })
  await settle()
  await pass(150)
  expect(usage.calls).toEqual([])
  await pass(400)
  expect(usage.counted()).toBe(30)
  time.dispose()
})

test("a restarted app counts from what it sees first; a new run counts from zero; a jumping counter is held", async () => {
  begin()
  let answer: LeLabRun = { phase: "armed", runId: "run-a", movedSeconds: 48 }
  const reporter = fakeReporter()
  const time = createRobotTime({ run: async () => answer, model: () => "Norbert 1.2", reporter })
  await settle()
  await pass(2)
  expect(reporter.log).toEqual([])
  answer = { ...answer, movedSeconds: 49.5 }
  await pass(2)
  expect(reporter.log).toEqual(["add Norbert 1.2 1.5"])
  answer = { phase: "moving", runId: "run-b", movedSeconds: 1 }
  await pass(2)
  answer = { ...answer, movedSeconds: 900 }
  await pass(2)
  expect(reporter.log.slice(1)).toEqual(["add Norbert 1.2 1", "add Norbert 1.2 3"])
  answer = { ...answer, movedSeconds: 10 }
  await pass(2)
  expect(reporter.log).toHaveLength(3)
  time.dispose()
})

test("LeLab is read every 2 seconds while a run is on and every 15 otherwise; a run that ends is billed at once", async () => {
  begin()
  const run = lelab([
    [30, "armed", false],
    [30, "moving", true],
  ])
  const reporter = fakeReporter()
  const time = createRobotTime({ run: run.run, model: () => "Norbert 1.2", reporter })
  await settle()
  await pass(60)
  expect(run.reads.count).toBe(31)
  expect(reporter.added()).toBe(30)
  expect(reporter.log.at(-1)).toBe("flush")
  await pass(60)
  expect(run.reads.count).toBe(35)
  time.dispose()
  expect(reporter.log.at(-1)).toBe("dispose")
})

test("LeLab not answering for half a minute bills what was measured; signing out drops it and stops reading", async () => {
  begin()
  let answer: LeLabRun | undefined = { phase: "moving", runId: "run-a", movedSeconds: 0 }
  let model: string | undefined = "Norbert 1.2"
  let reads = 0
  const reporter = fakeReporter()
  const time = createRobotTime({
    run: async () => (reads++, answer),
    model: () => model,
    reporter,
  })
  await settle()
  answer = { phase: "moving", runId: "run-a", movedSeconds: 10 }
  await pass(10)
  answer = undefined
  await pass(28)
  expect(reporter.log.filter((item) => item === "flush")).toEqual([])
  await pass(4)
  expect(reporter.log.filter((item) => item === "flush").length).toBeGreaterThan(0)
  model = undefined
  await pass(16)
  expect(reporter.log.at(-1)).toBe("drop")
  const read = reads
  await pass(120)
  expect(reads).toBe(read)
  time.dispose()
})

test("the label is the chosen version's display name while signed in", () => {
  const versions = [
    { id: "v12", displayName: "Norbert 1.2" },
    { id: "v11", displayName: "Norbert 1.1" },
  ]
  const state = (patch: Partial<ModelAccountState>) =>
    ({
      status: "signed_in",
      versions,
      selection: { kind: "version", id: "v11", pinned: true },
      ...patch,
    }) as ModelAccountState
  const cases: [Partial<ModelAccountState>, string | undefined][] = [
    [{}, "Norbert 1.1"],
    [{ status: "signed_out" }, undefined],
    [{ selection: null }, undefined],
    [{ selection: { kind: "version", id: "gone", pinned: false } }, undefined],
    [{ selection: { kind: "generic", id: "v11", revision: "r" } }, undefined],
  ]
  for (const [patch, label] of cases) expect(robotModelName(state(patch))).toBe(label)
})
