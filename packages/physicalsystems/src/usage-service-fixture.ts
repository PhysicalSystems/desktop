// SPDX-License-Identifier: Apache-2.0
// Test fixture: the desktop usage routes, counting the way the service does. Each call counts the whole
// seconds since the session's last call, at most 120, and a session quiet for ten minutes is closed at
// its last call. It runs on the test's clock.
import { usageRequest } from "./usage-account"

type Session = { requestId: string; label: string; account: string; seen: number; seconds: number; ended: boolean }

export function usageService() {
  const sessions = new Map<string, Session>()
  const calls: string[] = []
  const state = { down: false, account: "account-a" }
  const failure = (status: number) => Object.assign(new Error("WORKCELL_HTTP_ERROR"), { status })
  const view = (id: string, session: Session) => ({ session: { id, label: session.label, seconds: session.seconds } })
  return {
    state,
    calls,
    sessions,
    /** Seconds counted for an account, over all its sessions. */
    counted: (account = "account-a") =>
      [...sessions.values()].filter((item) => item.account === account).reduce((sum, item) => sum + item.seconds, 0),
    open: () => [...sessions.values()].filter((item) => !item.ended).length,
    account: {
      async request(method: unknown, path: unknown, body?: unknown): Promise<Record<string, unknown>> {
        if (!usageRequest(method, path, body)) throw new Error(`REFUSED ${String(method)} ${String(path)}`)
        calls.push(`${String(method)} ${String(path)}`)
        if (state.down) throw failure(503)
        const now = Date.now()
        if (path === "/api/usage/desktop/sessions") {
          const input = body as { requestId: string; label: string }
          const existing = [...sessions].find(([, item]) => item.requestId === input.requestId)
          if (existing) return view(...existing)
          const id = `session-${sessions.size + 1}`
          const session = { ...input, account: state.account, seen: now, seconds: 0, ended: false }
          sessions.set(id, session)
          return view(id, session)
        }
        const [, id, action] = /sessions\/([^/]+)\/(report|end)$/.exec(String(path))!
        const session = sessions.get(id)
        if (!session || session.account !== state.account) throw failure(404)
        if (!session.ended && now - session.seen > 600_000) session.ended = true
        if (session.ended) {
          if (action === "end") return view(id, session)
          throw failure(409)
        }
        const gap = now - session.seen
        const seconds = Math.floor(Math.min(gap, 120_000) / 1000)
        session.seconds += seconds
        session.seen = gap > 120_000 ? now : session.seen + seconds * 1000
        if (action === "end") session.ended = true
        return view(id, session)
      },
    },
  }
}
