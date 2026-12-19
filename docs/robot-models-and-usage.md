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

Versions come from `GET /api/model-delivery/desktop/versions`: every version pushed to
all desktops, plus those given to one of the account's companies, so an account in no
company still sees pushed versions. A service without that list (403 or 404) is read
through `GET /api/model-delivery/desktop/companies/:id/versions` for every company of the
account instead. Either way the versions are merged and de-duplicated by id. Display
names, notes and dates are bounded and shown as plain text.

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

Robot time is the time the policy moves the arms. Standing still, holding, takeover (the
operator moving the arms) and going back to a point are not robot time. The Usage page
says so: "Robot time counts only while the robot is moving."

Measuring (`packages/physicalsystems/src/usage-robot-time.ts`): while the desktop
account is signed in and a version is chosen, the main process reads LeLab's
`GET /policy-run`, every 2 seconds while a run is on and every 15 seconds otherwise, at
the address the camera panel last reached (`http://127.0.0.1:8000` until then). LeLab's
`moved_seconds` grows only while the policy moves the arms, so the app adds up how much
it grew within a run. A new run counts from zero. The first answer after starting or
signing in is where counting begins, so a restarted app never bills moves it did not
see. A jump larger than the time that passed is not believed past it.

Billing (`createUsageReporter` in `packages/physicalsystems/src/usage-account.ts`): the
usage service counts the wall time between a session's calls, at most 120 seconds per
call, and closes a session that has been quiet for 10 minutes at its last call. So the
reporter keeps the measured moving time as a backlog:

- It opens a session once a minute of moving time waits, or as soon as the run has
  ended (or LeLab has not answered for half a minute).
- It reports every minute while the session is open.
- It ends the session when the service has counted what was measured.

Each answer's `seconds` is taken off the backlog. A late, lost or capped call is
therefore made up in the next session, and nothing is counted twice. No session stays
open while the robot stands still, so the 10-minute close never cuts a run short, and
**Current session** shows only time being counted. If the service did close a session
(the computer slept, say), the reporter gets `409 session_ended`. On `404` (a session of
the account used before a switch) it does the same: it opens a new session and bills
what is left. Each session is labelled with the version chosen when it opened
(`Norbert 1.2`).

Reporting never throws and nothing waits for it, so a failed call or an empty balance
cannot block, delay or stop a robot. LeLab is only read: the app never posts to it.
Billing trails the robot by up to a minute. Signing out drops time that was not counted
yet. When the app quits, an open session is ended, and what it had not counted is
dropped.

The app cannot tell whether LeLab's policy is the chosen model: `/policy-run` names a
job, not a released version. Every move counts under the chosen version.

## Credentials and requests

The main process sends every request with the desktop account token. The renderer
receives typed snapshots over `physicalsystems:models-*` and `physicalsystems:usage-read`.
The shared account allows only the version list, the two usage reads and the three
session calls of the account's own usage; recording credits stays on the website.

## Validation

`model-account.test.ts`, `usage-account.test.ts` and `desktop-account.test.ts` cover the
merged version list, following the newest version, malformed answers, the usage summary
and its unavailable states, the reporter's session lifecycle and the request allowlist.
`usage-robot-time.test.ts` bills a run armed for ten minutes that moves three as 180
seconds, takeover and going back as nothing, and covers restarts, new runs, LeLab not
answering and signing out; `usage-account.test.ts` bills against a fixture that counts
like the service (`usage-service-fixture.ts`), including its 10-minute close;
`lelab.test.ts` covers the bounded, GET-only read of the run.
`test-browser/physicalsystems-project-flow.test.ts` drives the menu, the gauge and the
Usage page through the real components with inert bridges.
