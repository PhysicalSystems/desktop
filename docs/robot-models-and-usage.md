# Robot models and usage

The bottom bar shows the robot model in use and a small usage gauge. Settings has a
**Usage** page. All three only show what the Physical Systems account reports; none of
them loads, starts or stops anything on a robot.

## Robot model menu

The pill beside the chat model opens one row per released version, newest first, with
a tick on the one in use. **What's new** opens the newest version's date and release
notes. Opening the menu refreshes the list.

The newest version of a model is used automatically. Choosing an older version keeps
it until it is withdrawn or another version is chosen. Whether a choice counts as older
is decided in the main process from the version list, not by the renderer. Signed out,
the menu says so and offers **Sign in**.

Versions come from `GET /api/model-delivery/desktop/companies/:id/versions` for every
company of the account, merged and de-duplicated by id. Display names, notes and dates
are bounded and shown as plain text.

## Usage gauge and Settings › Usage

One credit is one minute of robot time. The ring fills with the share of the credits
used since the last top-up. Hovering shows the current session, this week, data
credits earned this week and what is left; **See all** opens Settings › Usage.

The page lists the balance, the current session and this week with a thin bar for each
period's share (its time over its time plus what is left), and the data credits added
this week with the rule from the unit. There is no Buy button while the service reports
`purchases: false`.

Both read `GET /api/usage/meta` and `GET /api/usage/desktop/summary` once a minute
while the window is visible. Signed out, or when the service answers 404 or 503 or
anything malformed, the gauge is hidden and the page says usage is not available.

## Reporting robot time

`createUsageReporter` in `packages/physicalsystems/src/usage-account.ts` opens a
session per run under a model, reports about once a minute, ends it when the run stops
and starts a new session after `409 session_ended`. Reporting never throws and nothing
waits for it, so a failed report or an empty balance cannot block, delay or stop a
robot.

It is not connected yet: this app does not know when a policy runs. Connecting it needs
a read-only signal of a running policy, such as LeLab's `GET /policy-run`.

## Credentials and requests

The main process sends every request with the desktop account token. The renderer
receives typed snapshots over `physicalsystems:models-*` and `physicalsystems:usage-read`.
The shared account allows only the version list, the two usage reads and the three
session calls of the account's own usage; recording credits stays on the website.

## Validation

`model-account.test.ts`, `usage-account.test.ts` and `desktop-account.test.ts` cover the
merged version list, following the newest version, malformed answers, the usage summary
and its unavailable states, the reporter's session lifecycle and the request allowlist.
`test-browser/physicalsystems-project-flow.test.ts` drives the menu, the gauge and the
Usage page through the real components with inert bridges. The usage routes were not
deployed when this was written, so nothing here was checked against the live service.
