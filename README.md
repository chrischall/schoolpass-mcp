# schoolpass-mcp

MCP server for **SchoolPass** — read AND change your child's school arrival &
dismissal from a parent account. Talks to the SchoolPass REST API used by the
SchoolPass web and mobile apps, authenticating server-side with your own parent
email and password (no browser, no extension).

> Developed and maintained by AI (Claude Code). Use at your own discretion.

Parent-scoped: read tools plus confirm-gated dismissal-change writes — submit
(one date or many), cancel one date, and cancel several dates of a series — and
confirm-gated driver and notification changes.

## Tools

| Tool | What it does |
|------|--------------|
| `schoolpass_healthcheck` | Reachability + authentication, reported separately. |
| `schoolpass_whoami` | The parent identity the server signed in as. |
| `schoolpass_list_students` | Your linked students — name, grade, home dismissal location, aftercare. |
| `schoolpass_get_profile` | The parent account profile. |
| `schoolpass_list_drivers` | Authorized pickup drivers; `include_carpool: true` adds their carpools (other families' contact/vehicle fields dropped unless `view: "full"`). |
| `schoolpass_list_notification_settings` | Who in the family gets notified: email, texts and each kind of push alert, for you and every driver. |
| `schoolpass_set_notifications` | Turn one person's email, text or push notifications on or off (confirm-gated). |
| `schoolpass_update_driver` | Edit a driver's name, email or phones (confirm-gated). SchoolPass ignores relationship edits. |
| `schoolpass_add_driver` | Add an authorized pickup driver (confirm-gated). |
| `schoolpass_remove_driver` | Remove an authorized pickup driver (confirm-gated). |
| `schoolpass_get_calendar` | A student's arrival/dismissal calendar over a date range. `view: "brief"` gives one line per day, returned as `data: string[]` inside the untrusted-content envelope (`-- none` for an empty range); a changed activity day ends in the activity's name (from the student's activity list, sanitized, never the day's free-text description). |
| `schoolpass_list_pickup_changes` | Pickup/dismissal changes for a student on a date. |
| `schoolpass_list_dismissal_locations` | The school's dismissal locations, with ids. |
| `schoolpass_get_school_info` | Basic school info and per-school config. |
| `schoolpass_list_activities` | The activities (aftercare, clubs, sports) a student can be dismissed to, with ids and meeting weekdays (not specific dates). |
| `schoolpass_submit_dismissal_change` | Submit a dismissal/arrival change on one date, a list of `dates`, or a recurrence (confirm-gated: preview + single-use `confirmToken`). See [Changes on several dates](#changes-on-several-dates). |
| `schoolpass_cancel_dismissal_change` | Cancel a change, back to default (confirm-gated: preview + `confirmToken`). |
| `schoolpass_cancel_dismissal_changes` | Cancel several dates of one change series in one call — chosen `dates`, a `start_date`/`end_date` range, `all`, or all except `keep_dates` (confirm-gated: the preview lists every date cancelled and kept). |

When the server can list your students at start, `student_id` on `schoolpass_get_calendar`, `schoolpass_list_pickup_changes` and `schoolpass_list_activities` is published as a string enum of their names (it was an integer id before). The names are the schema's contract; the server still accepts the integer student id from `schoolpass_list_students`, so a client that does not validate against the schema keeps working.

## Drivers and notifications

Editing a driver's email and text-message setting is proven on a live account.
**Adding and removing a driver have not been tried live yet**; those requests come
from SchoolPass's own web app and API spec. Each tool re-reads the account afterwards and reports what SchoolPass actually shows
(`verified`, and `applied` / `not-applied` for each setting of an edit).

Your own record is managed by the school: it cannot be edited or removed here,
but you can change your own notifications.

## Changes on several dates

**Activities.** Call `schoolpass_list_activities` first: the list is per
student, and it gives each activity's id, meeting weekdays and season.
`schoolpass_submit_dismissal_change` with `change_type: "activity"` takes the
activity by name as `activity` (resolved against that student's list) or by id
as `move_to_id`. A date outside the activity's season is refused
(`OUTSIDE_ACTIVITY_SPAN`); a date on a weekday it does not meet is allowed but
flagged `offSchedule`.

**Dates.** Give the dates exactly one way:

- `date` — one day;
- `dates` — an explicit list of up to 60 days;
- a recurrence — `start_date` + `end_date` + `days_of_week` (e.g.
  `["thursday"]`), plus an optional `every_n_weeks` (2 = every other week,
  counted from the Monday-start week containing `start_date`). It is expanded
  here into explicit dates; more than 60 is refused with `TOO_MANY_DATES`.

The preview lists **every** date the change will be made on, any existing
change on those days that SchoolPass may replace, and every request body, with
a warning when there are more than three dates. One confirmation covers them
all. Each date is then sent as its own single-day `POST studentchange`, and the
result reports each date as verified, unverified, unknown, failed or not-sent.

**Why not `addmobilechange`.** The SchoolPass app creates changes with
`POST studentchange/addmobilechange`. Captured live, that endpoint expands an
Activity change over the activity's **whole schedule** — every meeting day
through the end of its season — ignoring the dates, end date and weekdays it
was sent. This server never calls it; a single-day `POST studentchange` creates
exactly the day asked for (see `docs/SCHOOLPASS-API.md`).

**Cancelling several dates.** `schoolpass_cancel_dismissal_changes` cancels
dates of ONE change series (`change_series_id`, the `changeSeriesId` from the
calendar) in a single request that names exactly the previewed occurrences —
never SchoolPass's whole-series cancel. Choose the dates exactly one way:
`dates`, a `start_date`/`end_date` range, `all: true`, or `keep_dates`. For
example, "cancel series 29791 except January 7 and February 4" is:

```json
{
  "student_id": 101,
  "change_series_id": 29791,
  "keep_dates": ["2027-01-07", "2027-02-04"]
}
```

The preview lists every date it will cancel and every date it keeps; after
confirming, the result reports each cancelled date as `cancelled` or
`still-present` and each kept date as `keptIntact` or `missing`.

## Configuration

| Env var | Required | Notes |
|---------|----------|-------|
| `SCHOOLPASS_EMAIL` | yes | Your SchoolPass parent account email. |
| `SCHOOLPASS_PASSWORD` | yes | Your SchoolPass password. |
| `SCHOOLPASS_SCHOOL_CODE` | yes | The numeric school id (the `AppCode` / `appCode` value; e.g. `1183`). |
| `SCHOOLPASS_API_HOST` | no | Regional API host override (default `busapi-east16-ss.school-pass.net`). Must be an https `*.school-pass.net` host — the password is sent there, so `http://` or any other domain is refused. |
| `SCHOOLPASS_TIMEZONE` | no | The school's IANA timezone (e.g. `America/New_York`), used for the "today" default of the calendar and pickup-change reads, and to tell whether the school's deadline for same-day changes has passed (that check is skipped when this is unset on a server running in UTC). Defaults to the server's local zone; set it when the server runs elsewhere (a hosted server runs in UTC, so evening defaults would otherwise point at tomorrow). |
| `SCHOOLPASS_EARLY_DISMISSAL_LATEST` | no | Fallback latest pickup time (24-hour `HH:MM`) for an early dismissal. The server reads the school's own cutoff live from SchoolPass (`earlyPickup`) and uses this only when that read fails. No default: with neither, the time is not checked up front (SchoolPass's own rejection is still reported clearly). A later pickup is refused before confirmation with `EARLY_DISMISSAL_AFTER_CUTOFF`. |
| `MCP_CONFIRM_MODE` | no | How the three writes confirm on a client that cannot show a prompt: `ask-user` (default — preview + token, the user approves in chat), `auto` (the model may use the token after reviewing the preview), or `refuse`. |
| `MCP_CONFIRM_ELICITATION` | no | `off` never shows a confirmation prompt, so every client gets the `MCP_CONFIRM_MODE` behaviour. Set it for a client that says it can show prompts but never does (the write hangs — opencode 2.0.x). Default `on`; any other value is treated as `on`, with a warning on stderr. |
| `MCP_CONFIRM_TTL_SECONDS` | no | How long a confirm token stays valid (default `600`). |
| `MCP_CONFIRM_SECRET` | no | HMAC key for confirm tokens; set only if tokens must survive a restart. On mcp-host the host supplies a stable per-child key (`MCP_HOST_CONFIRM_SECRET`) and spent tokens are recorded under `MCP_DATA_DIR`, so an approval survives an idle restart. |

**Finding your school id and region host:** sign into your school's
`<school>.school-pass.net` portal, open the new SchoolPass app, and read
`appCode` (the id) and `apiUrl` (the host) from its browser `localStorage`.

## Install

```json
{
  "mcpServers": {
    "schoolpass": {
      "command": "npx",
      "args": ["-y", "schoolpass-mcp"],
      "env": {
        "SCHOOLPASS_EMAIL": "you@example.com",
        "SCHOOLPASS_PASSWORD": "your-password",
        "SCHOOLPASS_SCHOOL_CODE": "1183"
      }
    }
  }
}
```

## Notes

- **Parent scope only.** A parent token cannot reach admin routes (visitor
  management, carline operations, reports, bus routing); those return `403`.
- **Never retry a rejected login.** SchoolPass fronts its login with reCAPTCHA;
  repeated failures can get the account challenged. A password SchoolPass
  refuses (400/401) is tried once per process: later calls return the same
  error without contacting SchoolPass until the configured credentials change
  or the server restarts. A CDN/WAF block page (CloudFront, Cloudflare, …) is
  not a refusal: it is reported as an edge block, never latched, and never
  spends or discards the stored session.
- **No credentials, still boots.** The server starts without configuration and
  answers `tools/list`; the config error surfaces on the first tool call.

## Without the server: `curl`

The SchoolPass API is reachable server-side, so a one-off shell read needs no
MCP process — see the bundled **`schoolpass-curl`** skill
(`skills/schoolpass-curl/`) for a `curl` + `jq` recipe set.

## Development

```bash
npm install
npm test            # tsc typecheck + unit + boot tests
npm run build       # tsc + esbuild bundle
node --env-file=.env scripts/live-check.mjs   # live read-only check (needs .env)
```

## License

MIT
