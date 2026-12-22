// SPDX-License-Identifier: Apache-2.0
// Robot time: the seconds LeLab's policy moved the arms while a robot model is chosen. LeLab is only
// read, one GET at a time. Nothing here can start, stop, delay or steer a robot, and nothing on the
// robot waits for it.
import type { LeLabRun } from "./lelab"
import type { ModelAccountState } from "./model-account-types"

/** LeLab's phases while a run is on. It is read every 2 seconds then, every 15 seconds otherwise. */
export const RUN_ON_PHASES: readonly string[] = ["preparing", "armed", "moving", "holding", "takeover", "going_back"]
const ON_MS = 2_000
const OFF_MS = 15_000
/** LeLab not answering this long: what was measured is billed without waiting for the run to end. */
const BLIND_MS = 30_000

/** The chosen version's display name, the label robot time is reported under. */
export function robotModelName(state: ModelAccountState) {
  const selection = state.selection
  if (state.status !== "signed_in" || selection?.kind !== "version") return
  return state.versions.find((version) => version.id === selection.id)?.displayName
}

/**
 * Measures robot time from LeLab's `moved_seconds`, which grows only while the policy moves the arms:
 * standing still, holding, takeover and going back add nothing. Each new run counts from zero; the
 * first answer after starting or signing in is where counting begins, so a restarted app never bills
 * moves it did not see. The reporter bills what is measured.
 */
export function createRobotTime(input: {
  /** LeLab's policy run, or undefined when LeLab cannot be read. */
  run(): Promise<LeLabRun | undefined>
  /** The chosen model's display name while signed in; undefined otherwise. */
  model(): string | undefined
  reporter: { add(label: string, seconds: number): void; flush(): void; drop(): void; dispose(): void }
}) {
  /** The last answer counted from. */
  let seen: { runId?: string; moved: number; at: number } | undefined
  let on = false
  let blindSince: number | undefined
  let disposed = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const schedule = () => {
    if (disposed) return
    timer = setTimeout(() => void check(), on ? ON_MS : OFF_MS)
    timer.unref?.()
  }
  const forget = () => {
    if (seen) input.reporter.drop()
    seen = undefined
    on = false
    blindSince = undefined
  }
  async function check() {
    // Signed out or no model: LeLab is not read at all.
    if (!input.model()) {
      forget()
      return schedule()
    }
    const run = await input.run().catch(() => undefined)
    if (disposed) return
    const label = input.model()
    if (!label) {
      forget()
      return schedule()
    }
    const now = Date.now()
    if (!run) {
      blindSince ??= now
      if (now - blindSince >= BLIND_MS) input.reporter.flush()
      return schedule()
    }
    blindSince = undefined
    if (seen) {
      const moved = run.runId === seen.runId ? run.movedSeconds - seen.moved : run.movedSeconds
      // Never more than the time that passed since the last answer: a counter that jumps is not believed.
      const seconds = Math.min(Math.max(moved, 0), (now - seen.at) / 1000 + 1)
      if (seconds > 0) input.reporter.add(label, seconds)
    }
    seen = { runId: run.runId, moved: run.movedSeconds, at: now }
    on = RUN_ON_PHASES.includes(run.phase)
    if (!on) input.reporter.flush()
    schedule()
  }
  void check()
  return {
    dispose() {
      disposed = true
      clearTimeout(timer)
      input.reporter.dispose()
    },
  }
}
