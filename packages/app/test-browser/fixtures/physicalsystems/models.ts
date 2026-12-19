import type {
  ModelAccountBridge,
  ModelAccountState,
  RobotModelSelection,
  RobotModelVersion,
} from "../../../../physicalsystems/src/model-account-types"
import type { UsageBridge, UsageState } from "../../../../physicalsystems/src/usage-account-types"

const compatibility = {
  runtime: "lerobot-act-v1",
  platform: "linux-aarch64",
  robotType: "so101_follower",
  configurationSha256: "a".repeat(64),
}
const listeners = new Set<(value: ModelAccountState) => void>()
const initial: ModelAccountState = {
  revision: 1,
  status: "signed_out",
  account: null,
  companies: [],
  companyId: null,
  releases: [],
  devices: [],
  selection: null,
  versions: [],
  pending: null,
  checkedAt: null,
  error: null,
  generic: [
    {
      id: "lerobot/smolvla_base",
      name: "SmolVLA base",
      source: { repoId: "lerobot/smolvla_base", revision: "d9f33c94a60fb382c90dea2164c96845bd955e28" },
      kind: "training_base",
      status: "runtime_setup_required",
      architecture: "smolvla",
      robotCompatibility: "unverified",
      canRun: false,
      description: "Training base",
    },
  ],
}
const released = (version: string, approvedAt: string, notes: string[]): RobotModelVersion => ({
  id: `norbert-${version}`,
  modelId: "model-norbert",
  version: `v${version}`,
  displayName: `Norbert ${version}`,
  title: "Norbert",
  releaseNotes: notes,
  approvedAt,
})
export const versions = [
  released("1.2", "2026-12-15T09:00:00.000Z", ["Steadier grasps", "Slows down near the table edge"]),
  released("1.1", "2026-12-10T09:00:00.000Z", ["Faster start"]),
  released("1.0", "2026-12-01T09:00:00.000Z", ["First release"]),
]
export const models = {
  state: structuredClone(initial),
  calls: [] as string[],
  refreshes: 0,
  emit() {
    models.state.revision++
    for (const listener of listeners) listener(structuredClone(models.state))
    return structuredClone(models.state)
  },
  approve() {
    Object.assign(models.state, {
      status: "signed_in",
      pending: null,
      account: { id: "fixture-account", name: "Lienert Fixture", email: "fixture@example.invalid" },
      companies: [
        { id: "company-a", name: "Robot lab", role: "viewer" },
        { id: "company-b", name: "Other company", role: "owner" },
      ],
      companyId: "company-a",
      versions: structuredClone(versions),
      selection: { kind: "version", id: versions[0].id, pinned: false },
      checkedAt: new Date().toISOString(),
      releases: [
        {
          releaseId: "release-a",
          modelId: "Collars to tray",
          version: "v1",
          manifestSha256: "b".repeat(64),
          createdAt: new Date().toISOString(),
          compatibility,
          evaluation: { kind: "offline", reportPath: "evaluation/report.json" },
          keyId: "fixture",
          signatureVerified: true,
        },
      ],
      devices: [
        {
          id: "device-a",
          name: "Thor fixture",
          compatibility,
          revoked: false,
          expiresAt: new Date(Date.now() + 3600_000).toISOString(),
          desired: null,
          staged: { releaseId: "release-a", manifestSha256: "b".repeat(64) },
          selected: null,
          lastReport: { status: "staged", createdAt: new Date().toISOString() },
        },
      ],
    })
    return models.emit()
  },
}
export const modelBridge: ModelAccountBridge = {
  snapshot: async () => structuredClone(models.state),
  refresh: async () => {
    models.refreshes++
    return models.emit()
  },
  subscribe: (listener) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
  signIn: async () => {
    models.calls.push("signIn")
    models.state.status = "signing_in"
    models.state.pending = {
      userCode: "1234567890ABCDEF",
      verificationUrl: "https://physicalsystems.ai/model-delivery/connect?code=1234567890ABCDEF",
      expiresAt: new Date(Date.now() + 300_000).toISOString(),
      browserOpened: true,
    }
    return models.emit()
  },
  cancelSignIn: async () => {
    models.calls.push("cancel")
    models.state.pending = null
    models.state.status = "signed_out"
    return models.emit()
  },
  signOut: async () => {
    models.calls.push("signOut")
    const revision = models.state.revision
    models.state = { ...structuredClone(initial), revision }
    return models.emit()
  },
  company: async (id) => {
    models.calls.push(`company:${id}`)
    models.state.companyId = id
    models.state.selection = null
    models.state.releases = []
    models.state.devices = []
    return models.emit()
  },
  select: async (selection: RobotModelSelection | null) => {
    models.calls.push(`select:${selection?.kind === "version" ? selection.id : selection?.kind}`)
    // The main process decides whether a choice is pinned; this stub only records the choice.
    models.state.selection = selection
    return models.emit()
  },
}

/** The account's usage as the main process passes it on. Signed out unless the model account is signed in. */
export const usage = {
  mode: "ready" as "ready" | "unavailable",
  purchases: false,
  session: true,
  balance: 2300,
  reads: 0,
}
export const usageBridge: UsageBridge = {
  read: async (): Promise<UsageState> => {
    usage.reads++
    if (models.state.status !== "signed_in") return { status: "signed_out" }
    if (usage.mode === "unavailable") return { status: "unavailable" }
    return {
      status: "ready",
      purchases: usage.purchases,
      checkedAt: new Date().toISOString(),
      summary: {
        unit: { secondsPerCredit: 60, dataCreditsPerAcceptedMinute: 5 },
        balance: { credits: usage.balance, seconds: usage.balance * 60 },
        session: usage.session
          ? { label: "Norbert 1.2", startedAt: "2026-12-18T09:00:00.000Z", seconds: 4320, credits: 72 }
          : null,
        week: { since: "2026-12-14T00:00:00.000Z", seconds: 50700, credits: 845 },
        data: { acceptedSeconds: 2760, credits: 230 },
        gauge: { usedCredits: 930, totalCredits: 3230, fraction: 0.288 },
      },
    }
  },
}
