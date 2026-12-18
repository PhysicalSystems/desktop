// SPDX-License-Identifier: Apache-2.0
// Robot time: while LeLab runs a policy and a robot model is chosen, the usage reporter counts it.
// LeLab is only read, one GET at a time. Nothing here can start, stop, delay or steer a robot, and
// nothing on the robot waits for it.
import type { ModelAccountState } from "./model-account-types"

/** The run phases in which the robot is engaged under the model: from armed until the run stops. */
export const ROBOT_TIME_PHASES: readonly string[] = ["armed", "moving", "holding", "takeover", "going_back"]
const CHECK_MS = 15_000
/** LeLab not answering this many checks in a row (about a minute) ends the run's session. */
const MISSES = 4

/** The chosen version's display name, the label robot time is reported under. */
export function robotModelName(state: ModelAccountState) {
  const selection = state.selection
  if (state.status !== "signed_in" || selection?.kind !== "version") return
  return state.versions.find((version) => version.id === selection.id)?.displayName
}

/**
 * Checks LeLab's run every 15 seconds while a model is chosen, and starts the reporter when a run is
 * engaged and stops it when the run ends. The label stays the one the run started under.
 */
export function createRobotTime(input: {
  /** LeLab's policy-run phase, or undefined when LeLab cannot be read. */
  phase(): Promise<string | undefined>
  /** The chosen model's display name while signed in; undefined otherwise. */
  model(): string | undefined
  reporter: { start(label: string): void; stop(): void; dispose(): void }
  intervalMs?: number
}) {
  let reporting = false
  let checking = false
  let disposed = false
  let misses = 0
  const end = () => {
    misses = 0
    if (!reporting) return
    reporting = false
    input.reporter.stop()
  }
  async function check() {
    if (checking || disposed) return
    // Signed out or no model: LeLab is not read at all.
    if (!input.model()) return end()
    checking = true
    const phase = await input.phase().catch(() => undefined)
    checking = false
    const label = input.model()
    if (disposed) return
    if (!label) return end()
    if (phase === undefined) {
      if (reporting && ++misses >= MISSES) end()
      return
    }
    misses = 0
    // A phase this client does not know is not robot time.
    if (!ROBOT_TIME_PHASES.includes(phase)) return end()
    if (reporting) return
    reporting = true
    input.reporter.start(label)
  }
  const timer = setInterval(() => void check(), input.intervalMs ?? CHECK_MS)
  timer.unref?.()
  void check()
  return {
    check,
    dispose() {
      disposed = true
      clearInterval(timer)
      end()
      input.reporter.dispose()
    },
  }
}
