// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, jest, test } from "bun:test"
import type { ModelAccountState } from "./model-account-types"
import { createRobotTime, robotModelName } from "./usage-robot-time"

afterEach(() => {
  jest.useRealTimers()
})

const settle = async () => {
  for (let index = 0; index < 5; index++) await Promise.resolve()
}

// LeLab's run phase and the chosen model as the watcher sees them, and what it asked the reporter to do.
function setup(phases: (string | undefined | Error)[], model: () => string | undefined = () => "Norbert 1.2") {
  const reports: string[] = []
  const reads = { count: 0 }
  const time = createRobotTime({
    async phase() {
      const value = phases[Math.min(reads.count++, phases.length - 1)]
      if (value instanceof Error) throw value
      return value
    },
    model,
    reporter: {
      start: (label) => reports.push(`start ${label}`),
      stop: () => reports.push("stop"),
      dispose: () => reports.push("dispose"),
    },
    intervalMs: 1_000,
  })
  const tick = async (times = 1) => {
    for (let index = 0; index < times; index++) {
      jest.advanceTimersByTime(1_000)
      await settle()
    }
  }
  return { time, reports, reads, tick }
}

test("a run is robot time from armed until it stops, reported once under the model it started with", async () => {
  jest.useFakeTimers()
  let model = "Norbert 1.2"
  const run = setup(
    ["idle", "preparing", "armed", "moving", "holding", "takeover", "going_back", "stopped", "idle"],
    () => model,
  )
  await settle()
  await run.tick()
  expect(run.reports).toEqual([])
  await run.tick()
  expect(run.reports).toEqual(["start Norbert 1.2"])
  model = "Norbert 1.3"
  await run.tick(4)
  expect(run.reports).toEqual(["start Norbert 1.2"])
  await run.tick(2)
  expect(run.reports).toEqual(["start Norbert 1.2", "stop"])
  run.time.dispose()
  expect(run.reports.at(-1)).toBe("dispose")
})

test("a fault and a phase this client does not know end the session", async () => {
  jest.useFakeTimers()
  for (const ending of ["fault", "calibrating"]) {
    const run = setup(["moving", ending])
    await settle()
    await run.tick()
    expect(run.reports).toEqual(["start Norbert 1.2", "stop"])
    run.time.dispose()
  }
})

test("LeLab not answering for a minute ends the session; a shorter gap does not", async () => {
  jest.useFakeTimers()
  const gap = setup(["moving", undefined, new Error("timeout"), undefined, "moving"])
  await settle()
  await gap.tick(5)
  expect(gap.reports).toEqual(["start Norbert 1.2"])
  gap.time.dispose()
  const gone = setup(["moving", undefined])
  await settle()
  await gone.tick(3)
  expect(gone.reports).toEqual(["start Norbert 1.2"])
  await gone.tick()
  expect(gone.reports).toEqual(["start Norbert 1.2", "stop"])
  gone.time.dispose()
})

test("signed out or without a chosen model, LeLab is not read and a running session ends", async () => {
  jest.useFakeTimers()
  const none = setup(["moving"], () => undefined)
  await settle()
  await none.tick(3)
  expect(none.reads.count).toBe(0)
  expect(none.reports).toEqual([])
  none.time.dispose()
  let model: string | undefined = "Norbert 1.2"
  const signOut = setup(["moving"], () => model)
  await settle()
  model = undefined
  await signOut.tick(2)
  expect(signOut.reports).toEqual(["start Norbert 1.2", "stop"])
  expect(signOut.reads.count).toBe(1)
  signOut.time.dispose()
})

test("disposing ends the run's session and stops checking", async () => {
  jest.useFakeTimers()
  const run = setup(["moving"])
  await settle()
  run.time.dispose()
  const reads = run.reads.count
  await run.tick(3)
  expect(run.reports).toEqual(["start Norbert 1.2", "stop", "dispose"])
  expect(run.reads.count).toBe(reads)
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
