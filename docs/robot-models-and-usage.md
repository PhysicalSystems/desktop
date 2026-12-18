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

While LeLab runs a policy and a robot model is chosen, the main process reports the
robot time to the account (`packages/physicalsystems/src/usage-robot-time.ts`):

- Every 15 seconds it reads LeLab's `GET /policy-run`, at the address the camera panel
  last reached (`http://127.0.0.1:8000` until then), and only while the desktop account
  is signed in and a version is chosen. Signed out or with no model, LeLab is not read.
- A run is robot time from `armed` until it stops: `armed`, `moving`, `holding`,
  `takeover` and `going_back`. `idle`, `preparing`, `stopped`, `fault` and phases this
  client does not know are not.
- One session per run, labelled with the chosen version's display name when the run
  started (`Norbert 1.2`). A session is ended when the run ends, when the account signs
  out, or when LeLab has not answered for about a minute.

`createUsageReporter` in `packages/physicalsystems/src/usage-account.ts` opens that
session, reports about once a minute and ends it. After `409 session_ended` (ten quiet
minutes) or `404` (a session of the account used before a switch) it opens a new one.
Reporting never throws and nothing waits for it, so a failed report or an empty balance
cannot block, delay or stop a robot. LeLab is only read: the app never posts to it.
When the app quits mid-run, the server closes the session at its last report.

The app cannot tell whether LeLab's policy is the chosen model: `/policy-run` names a
job, not a released version. Every engaged run counts under the chosen version.

## Credentials and requests

The main process sends every request with the desktop account token. The renderer
receives typed snapshots over `physicalsystems:models-*` and `physicalsystems:usage-read`.
The shared account allows only the version list, the two usage reads and the three
session calls of the account's own usage; recording credits stays on the website.

## Validation

`model-account.test.ts`, `usage-account.test.ts` and `desktop-account.test.ts` cover the
merged version list, following the newest version, malformed answers, the usage summary
and its unavailable states, the reporter's session lifecycle and the request allowlist.
`usage-robot-time.test.ts` covers which phases count, LeLab not answering, signing out
and the label; `lelab.test.ts` covers the bounded, GET-only read of the run phase.
`test-browser/physicalsystems-project-flow.test.ts` drives the menu, the gauge and the
Usage page through the real components with inert bridges.
