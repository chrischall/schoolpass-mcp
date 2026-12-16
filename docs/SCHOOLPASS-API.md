# SchoolPass API notes

Ground-truth notes for the SchoolPass REST API this server talks to. Unlike the
reverse-engineered fleet repos, SchoolPass publishes an OpenAPI/Swagger spec, so
most shapes come from there; the auth-response envelope and the parent tool
shapes are additionally verified against a live parent account (see
`scripts/live-check.mjs`). Every read tool's endpoint is confirmed live against a
real parent account (school 1183), and so is every dismissal write this server uses
(see "Writes" and "Activities, multi-date changes, and series cancel" below).

## Topology

- The web app is a classic ASP.NET WebForms site per school subdomain
  (`<school>.school-pass.net`, e.g. `scholarsacademy.school-pass.net`). The
  parent pages there are server-rendered and expose no JSON.
- The JSON API is a separate ASP.NET Core service on a **region-sharded** host,
  `busapi-<region>-ss.school-pass.net` (`busapi-east16-ss.school-pass.net` for
  Scholars Academy). Its Swagger UI is public at `/swagger/index.html` and the
  spec at `/swagger/v1/swagger.json` (541 paths across 61 tags).
- The newer Angular SPA (`schoolpass.cloud`) is a thin client over that same
  JSON API.

## Two facts that shape every call

1. **`AppCode: <schoolCode>` header on every request.** It selects the tenant;
   the same host serves many schools. A call without it (or with the wrong one)
   returns `401`. It is not a secret — a small integer (1183 = Scholars Academy).
2. **Real HTTP status codes.** `401` = token/AppCode rejected, `403` = the
   account lacks permission for that endpoint (a parent hitting an admin route),
   `2xx` = success. Nothing gates on a body-level status field.

## Auth

- Login form (`<school>.school-pass.net/default.aspx`) is a plain
  `POST` of `ent_login` + `password` — **no CSRF token, and reCAPTCHA is on the
  Contact-Us modal, not the login form.** A wrong password returns the page with
  `Incorrect E-mail or password.`; a nonexistent client identity is NOT what you
  get, which is how we know server-side login is viable.
- The JSON API auth flow (what this server uses):

  | Step | Request | Body | Returns |
  |------|---------|------|---------|
  | 1 | `POST Auth/users` | `{schoolCode,email,password,ssoToken:null,authType:"Credentials"}` | the identities that email owns at the school |
  | 2 | `POST Auth/token` | `{schoolCode,userId,userType,password,ssoToken:null,authType:"Credentials"}` | `{ access_token, refresh_token, … }` |
  | 3 | `POST Auth/token/refresh` | `{schoolCode,access_token,refresh_token}` | fresh `{ access_token, refresh_token }` |

  - `authType` goes over the wire as the **string** `"Credentials"` (enum:
    `Credentials`, `Google`, `Blackbaud`, `OneTimeToken`).
  - `userType` enum (index-aligned int32): `NA=0, Visitor=1, Student=2,
    Parent=3, Staff=4, Teacher=5, FlaggedVisitor=6`. A parent account is `3`;
    the web app stores this as `memberType` in localStorage.
  - **`Auth/users` element shape (verified live):** each element nests the id +
    type under a `user` object — `{ user: { userType, internalId }, firstName,
    lastName, email, phoneNumber, externalId, … }`. The parent's member id is
    `user.internalId` (e.g. 15348); it is what every parent endpoint's `memberId`
    query param takes. The client parses this nested shape and falls back to flat
    top-level variants. `access_token` / `refresh_token` field names on the token
    response are confirmed by the spec's `RefreshTokenInputModel` and live.
  - Access token is a JWT; its `exp` claim (epoch seconds) sets the refresh
    window. If it ever carries no `exp`, the client falls back to a 30-minute TTL.

- **Never auto-retry a rejected credential.** SchoolPass fronts its login with
  reCAPTCHA; hammering the auth endpoint with wrong passwords risks a challenge
  on the account. On a `400`/`401` from an auth endpoint the client throws once
  and stops.

## Unauthenticated probes (verified live)

- `GET version?schoolCode=<sc>` (AppCode header) → a status string, e.g.
  `Host:…,Version:5.0.4.7602,…,School:SprAPiServer 1183 Scholars Academy`. Used
  by the healthcheck to prove reachability + the region host.
- `GET Config/configsettings?schoolCode=<sc>` (AppCode header) → per-school
  config JSON (`showCarline`, `showBus`, `autoSignoutMinutes`, …). Public.
- `GET SchoolInfo/GetBasicSchoolInfo?schoolCode=<sc>` → **401 without a bearer.**

## Parent-scoped endpoints this server uses

The reads below are all `GET`; every call takes the `AppCode` header. The parent endpoints take a
`memberId` = the parent's `user.internalId`; `parent/getstudents` 500s without
it, so this server always passes it.

| Endpoint | Params | Notes |
|----------|--------|-------|
| `parent/getstudents` | `memberId` (required) | Array of `Student` (id, firstName, lastName, dismissalLocationId, gradeId, aftercare, sitePrefix, …). Verified live. |
| `parent/profile` | `memberId?` | Parent account profile: `carpoolName`, `studentNames`, `dismissalNames`, `pickupAreaNames`, `notificationSettings[]`, `parentId`, `user.internalId`. Verified live. |
| `parent/parentdrivers` | `memberId?, includeCarpool?, includeTags?` | Authorized pickup drivers (array of parent-like records with `carpool`, `parentId`, name, contact). Verified live. |
| `Student/StudentCalendar` | `schoolCode, studentId, startDate, endDate` | `{ dailyList: [{ timestamp, studentChangeType, isDefault, adType, description, moveToId, changeId, changeSeriesId }], studentId, wellnessStatus, siteId }`. Verified live. |
| `PickupChange/GetChanges` | `studentId, date` | Array of pickup/dismissal changes for a student on a date (empty when none pending). Verified live. |
| `dismissal/getDismissalLocations` | — | Array of `DismissalLocation` (id, name, locationTypeId, pickupAreaId, dismissalSessionTimeId). Verified live. |
| `SchoolInfo/GetBasicSchoolInfo` | `schoolCode` | Basic school info: `name`, `phone`, `vehicleIdMethod`, `carpoolType`, image-availability flags (needs bearer). Verified live. |
| `activity/getactivitiesforstudent` | `studentid, forparents=True` | The activities (aftercare, clubs, sports) a student may be moved to: `id` (the Activity change's `moveToId`), `name`, meeting-weekday flags, season span, times. Per student; cached per student for the process. Used by `schoolpass_list_activities`, activity submits, and the calendar's brief-view activity names. Verified live. |
| `v1/admin/cutofftimes` | `schoolCode` | Per-weekday cutoffs: early-pickup time and same-day submission deadline (see "Writes"). Admin path, parent-readable. Verified live. |

The dismissal writes this server uses (each confirm-gated, each verified live;
the driver and notification writes are in "Drivers and notifications"; add and remove are NOT verified):

| Endpoint | Method | Used by |
|----------|--------|---------|
| `studentchange` | `POST` | `schoolpass_submit_dismissal_change` — one single-day request per date. |
| `studentchange/DeleteMobileChange` | `DELETE` | `schoolpass_cancel_dismissal_change` — one date. |
| `v2/StudentChange/CancelStudentChangesSeries` | `PUT` | `schoolpass_cancel_dismissal_changes` — always `isSingleOccurrence: true` with explicit `selectedPickupChangeIds`; never the whole-series form. |

Documented below but deliberately **not** used: `studentchange/addmobilechange`
(expands an Activity change over the activity's whole schedule),
`studentchange/mobilechange` and `v2/studentchange/viewstudentchangesseries`
(series reads; the calendar's `changeId`/`changeSeriesId` are enough), and
`PickupChange/revertToCarpool` (500s for a parent account).

Parent authorization for each of these is confirmed live (school 1183) — the API
exposes far more (visitor management, carline ops, reports, bus routing), but a
parent token returns `403` for the admin-only routes, so only the subset above
is surfaced.

## Writes — verified live

Submitting and cancelling a dismissal/arrival change is verified end-to-end
against the live account (a MarkAsAbsent change was created, read back, and
deleted, restoring the day to default).

**Submit — `POST studentchange`** (query `schoolCode`, `parentMemberId`). Body
mirrors the app's own `createSubmitPayload` exactly:

```jsonc
{
  "studentId": 11278,
  "moveToId": null,            // target carpool/location id; null for absent
  "busStopId": null,
  "dateSet": {
    "dates": [],               // ALWAYS EMPTY — populating it 500s
    "daysOfWeek": [1],         // NUMERIC ids, Monday=1 … Sunday=7 — a string ("Monday") 500s
    "startDate": "2026-09-14",
    "endDate": "2026-09-14",
    "recurringWeeks": 0
  },
  "notes": "",
  "pickupDropoffPerson": null,
  "willReturn": false,
  "timeOfDay": null,
  "changeSeriesId": 0,
  "changeType": 1,             // E2 enum: Absent=1, LateArrival=2, EarlyDismissal=3, Carpool=4, Activity=5, Bus=6
  "adType": 3,                 // app inits adType to Departure(3); server may normalize (absent stored as Both=4)
  "userType": 3,
  "modifiedBy": 15348          // parent member id (user.internalId); MUST be present, and equals parentMemberId
}
```

Traps, each observed live:
- `modifiedBy` (= the parent's `user.internalId`) is required and must equal the
  `parentMemberId` query param — omitting it 500s.
- On `POST studentchange`, `dateSet.dates` must be **empty**; the day is selected by the single-day
  `startDate`/`endDate` range filtered by `daysOfWeek`. An empty `daysOfWeek`
  400s ("Date range does not produce any dates"); a populated `dates` 500s.
- `daysOfWeek` entries are **numeric day ids** (Monday=1 … Sunday=7), not the
  string names the Swagger enum implies.
- `moveToId` for a Carpool move is a **carpool id** (not a dismissal location
  id), and moving to the carpool the student is already in 500s.
- A `200`/`true` is not proof — re-read `Student/StudentCalendar` for the date
  and confirm a non-default entry (`isDefault:false`, a populated `changeSeriesId`)
  appeared. The submit tool does this automatically, and matches the entry
  against the `changeType`/`moveToId` it asked for: a plain before/after diff
  would call an idempotent re-submit a failed write (nothing moves because the
  day is already in the requested state) while passing a write that landed as
  some *other* change. The tool reports that no-op case as `alreadyInPlace`.
  Once the POST resolves the tool never errors: a match is `verified:true`;
  a re-read that throws or does not (yet) show the change is `verified:false`
  with a "do not resubmit" note, because a retried POST (`changeSeriesId: 0`)
  can create a duplicate change series on the day.
- `busStopId` is sent on every submit (the app does the same) but **no Bus
  change has been captured live**, so whether a bus move requires a stop id, and
  what id space it uses, is UNVERIFIED. The `bus_stop_id` tool argument passes
  straight through; treat a bus move as unproven until one is captured.
- `moveToId` is enforced by the submit tool for `carpool`, `bus` and `activity`
  — an Activity change's `moveToId` is the activity id from
  `activity/getactivitiesforstudent` (see "Activities" below).

**Early-dismissal cutoff — `GET v1/admin/cutofftimes`** (query `schoolCode`).
Despite the admin path a parent token reads it (verified live, school 1183,
2026-11-20; `v2/` answers the same):

```jsonc
[{ "day": 1, "earlyPickup": "2:10 PM", "pmCutoff": "2:55 PM", "amCutoff": "7:00 AM" }, … one row per school day (1=Mon … 5=Fri)]
```

- `day` is .NET `DayOfWeek` (Sunday=0); Monday–Saturday match the ISO ids the
  submit body uses.
- `earlyPickup` is the **latest pickup time** an `EarlyDismissal` may request.
  SchoolPass enforces it at submit with `400 "This change is after the cutoff
  time and will not be accepted. Please contact the school."` That text reads
  like a missed submission deadline, but it is not one. On 2026-11-20 a 14:30
  early dismissal was refused three times starting at 7:04 AM (hours before the
  cutoff), while 14:00 for the same day went through and verified. Times
  between 14:01 and 14:10 have not been tried live. The boundary is assumed to
  be inclusive.
- `pmCutoff` is the latest time of day a dismissal change **for that same day**
  may be submitted, compared in school-local time. SchoolPass refuses a later
  one with the SAME 400 text as a too-late `earlyPickup`. Verified live for a
  departure-side activity change only: on 2026-12-15 one sent at 20:20 was
  refused, while one on 2026-10-26 saved at 14:35 had been accepted. (14:35
  local is past 14:55 read as UTC, so the comparison is not in UTC.) The exact
  minute is not proven: nothing between 14:35 and 20:20 has been tried. Carpool
  and bus changes are assumed to behave the same but are UNVERIFIED.
- The submit tool refuses a same-day, departure-side activity change past
  `pmCutoff` before any confirmToken, with `CHANGE_AFTER_SUBMISSION_CUTOFF`
  (`cutoff`, `now`). It translates the server's 400 into the same error for
  activity, carpool and bus changes, and for an early dismissal sent after
  `pmCutoff`. "Now" needs the school's timezone: with `SCHOOLPASS_TIMEZONE`
  unset on a server running in UTC, the up-front check is skipped.
- `amCutoff` is probably the same deadline for arrival-side changes. That is
  UNVERIFIED and not used. It does not block departure-side changes: same-day
  activity and early-dismissal changes have been saved after it.
- Submitting uses the change types listed above (LateArrival=2, Activity=5).
  `PickupChange/GetChanges` reports `changeType` in a DIFFERENT numbering
  (activity=2, early dismissal=5), so never copy a value from one to the other.
- Other places checked, none of which carry the limit: `Config/configsettings`,
  `Config/psasettings` (only `showChangeEarlyDismissal: true`),
  `dismissal/getDismissalSessionTimes` (empty), every dismissal location's
  `dismissalSessionTimeId` (0), and the student calendar.
- The submit tool reads this cutoff on every early-dismissal call. It refuses a
  later `time_of_day` before any confirmToken is issued, with
  `EARLY_DISMISSAL_AFTER_CUTOFF`. If the read fails, it falls back to
  `SCHOOLPASS_EARLY_DISMISSAL_LATEST`. There is no built-in value: with neither,
  the up-front check is skipped. It also translates the server's 400 into the
  same error (`latestAllowed: null` when no cutoff is known).

**Cancel — `DELETE studentchange/DeleteMobileChange`** (query `schoolCode`,
`ChangeSeriesId`, `ChangeType`, `ADType`, `dt`). Keyed on the `changeSeriesId`
the calendar reports for the change. A date can carry more than one change, so
the cancel tool takes an optional `change_series_id` and REFUSES an ambiguous
date rather than deleting whichever entry happens to come first. Verified: deleting the created change
restored the day to all-default. (`PickupChange/revertToCarpool` returns 500 for
this account and is not used.)

## Activities, multi-date changes, and series cancel — verified live 2026-12-02

Captured from the iOS parent app (`com.schoolpass.psa` 26.40.0) through
mitmproxy, then exercised directly against the live account (school 1183). The
app does not pin certificates. Redacted copies of the captured bodies live in
`tests/fixtures/` (`activities-*.json`, `mobilechange-series.json`,
`view-series.json`, `cancel-series-request.json`, `addmobilechange-request.json`).

### Enums

| Field | Values |
|-------|--------|
| `changeType` / `studentChangeType` | Absent=1, LateArrival=2, EarlyDismissal=3, Carpool=4, Activity=5, Bus=6 |
| `adType` | Arrival=2, Departure=3, Both=4 (the app's own `addmobilechange` sent `1` for a departure and the server stored `3`; this server always sends `3`) |
| `userType` | Parent=3 (see Auth) |
| `activityGroupId` | 1 = Aftercare Program, 2 = Sport, 3 = General — matched against the web portal's grouping; `activityGroupName` comes back `null` |

### `GET activity/getactivitiesforstudent` — the activity dropdown

Query `studentid`, `forparents=True`. Returns the activities **this student**
may be moved to (the list is per student: one account saw 11, its sibling 4).
Each element: `id` (the `moveToId` for an Activity change), `name`,
`description`, `startDate`/`endDate` (ISO, school-year span), `dateMon` …
`dateFri` (booleans — the activity's meeting weekdays), `activityStartTime` /
`activityEndTime` (`"3:15 PM"`), `activityGroupId`, `active`, `cancelDate`,
`allowOccasionalUse`, `isForSchoolYear`, and more. Specific meeting dates (e.g.
"first Thursday of the month") are **not** exposed — only weekdays.

Activities do **not** appear in `dismissal/getDismissalLocations`.

### Creating: two endpoints, very different behaviour

- **`POST studentchange`** (what this server uses; body in "Writes" above) with a
  single-day range creates **exactly that day**, also for an Activity change.
  Verified: a Wednesday-only activity created on 2027-03-10 produced one entry
  (one new `changeSeriesId`), with the activity's other Wednesdays untouched.
- **`POST studentchange/addmobilechange`** (what the app uses) **expands an
  Activity change over the activity's whole schedule** — every meeting weekday
  from the requested start through the activity's `endDate`. It honours
  neither `dateSet.dates`, nor the request's `endDate`, nor an empty
  `daysOfWeek`: a request listing six explicit dates with `daysOfWeek: []` and
  `endDate` 2027-05-13 created 27 Thursdays through 2027-06-03. **Never use it.**
- **A new change takes over any existing change on the same day.** When the app's
  every-Thursday create ran, a pre-existing six-date series for the same
  activity disappeared: its days now belonged to the new series, so cancelling
  the new series wiped all six. Any multi-day write must check every target day
  for existing changes first.

### Reading a series

- `GET studentchange/mobilechange?schoolCode&changeSeriesId&adType` → the series
  as a create-shaped body. `dateSet.dates` holds the dates the series **still
  has** (after cancellations); `dateSet.recurringDates` is the full original
  expansion; `recurringWeeks` is the week interval; `overwriteChanges: true`.
- `GET v2/studentchange/viewstudentchangesseries?schoolcode&pickupChangeId` → one
  row per remaining occurrence: `{ pickupChangeId, changeDate ("December 03th
  2026"), changeDay, notes, lastModifiedBy, … }`.
- A calendar entry's `changeId` **is** the occurrence's `pickupChangeId`.

### `PUT v2/StudentChange/CancelStudentChangesSeries` — bulk cancel

Query `schoolCode`. Body (as the app sends it):

```jsonc
{
  "studentId": 11090,
  "pickupChangeId": 82448,        // any occurrence of the series (calendar changeId)
  "lastModifiedId": 15348,        // parent member id
  "firstName": "…", "lastName": "…",  // the parent's name
  "notes": "", "description": null, "days": null, "recurWeeksDescription": null,
  "dateTo": null, "dateFrom": null,
  "isSingleOccurrence": false,    // false → cancel the WHOLE series
  "selectedPickupChangeIds": []
}
```

Returns `200` with an empty body.

- `isSingleOccurrence: false` cancels **every** occurrence of the series that
  `pickupChangeId` belongs to.
- `isSingleOccurrence: true` with `selectedPickupChangeIds: [ids…]` cancels
  **exactly those occurrences** and leaves the rest of the series alone.
  Verified with one id and then twenty ids in a single call; the six unlisted
  occurrences survived both.
- As with every write, `200` is not proof. Re-read the calendar.

### Cancelling one date

`DELETE studentchange/DeleteMobileChange` (see "Writes") still removes a single
date and remains valid; the bulk call above is preferred for more than one.
`schoolpass_cancel_dismissal_changes` uses the bulk call, always in its
single-occurrence form with exactly the previewed occurrence ids.

## Drivers and notifications — reads verified live 2026-12-15, edits verified, add/remove UNVERIFIED

Both edits were sent live for an existing driver with the parent's token and
confirmed by a re-read: SchoolPass accepts them although the portal offers no edit
control. Adding and removing a driver have **not** been tried; those requests come
from the SchoolPass web app's bundle (`schoolpass.cloud`, its admin screens) and
the API spec.

### Reads

- `parent/parentdrivers` lists the whole family, the signed-in parent included.
  Parent 1 has `primaryParentId: null`; a driver's is Parent 1's `parentId`.
- `parent/profile?memberId=<driver>` works for each of them with the parent's
  token and adds `notificationSettings`, `quickPIN` and the carpool.
- **The profile answers `relationship: null` for a driver whose list record has
  one.** Sending a profile back as read could erase it.
- A person with no email is filed as `<digits>@noemail`.
- Another household of the same student (the other Parent 1) has its own driver
  list, which this account cannot see.

### Who gets notified

- Email: `optOutEmail` on the profile.
- Texts and push: `notificationSettings[]`, `{ notificationMode,
  userNotificationType, allow }`, in no fixed order. Modes: Email=1, Sms=2,
  Push=3. Types: ALL=0, WellnessReminder=1, EnnMessage=2, EnnEmergency=3,
  ActivityCheck=4, OffenderCheck=5. Live profiles carry Sms/ALL (the portal's
  "Allow non-emergency text messages") and Push/1–5, never an Email entry.

### What the portal lets a parent do (school 1183)

Add and delete drivers. There is no edit control for an existing driver, and
their Email Opt-out box is disabled. The parent's own name, login and phones are
disabled too; only their text-message choice is open.

### Writes

| Endpoint | Method | Notes |
|----------|--------|-------|
| `parent/profile` | `PUT` | Verified live 2026-12-15 for a driver's `email` and `lastName`: nothing else moved (`otherPdNames` follows the name). **`relationship` is accepted and ignored**: null → text answered 200, but neither the list nor the profile showed it afterwards (2026-12-15). Other fields and `optOutEmail` not tried. The whole `ParentProfile` back with the change made. Used for driver details and `optOutEmail`. Sent with `skipNullQuickPin=true`: a person may have no PIN. |
| `User/notificationPermission` | `PUT` | Query `UserType=3`, `InternalId`; body is ONE notification setting, numeric enums. Verified live 2026-12-15 for Sms/ALL on a driver, with the parent's token; push settings not tried. |
| `parent/parentdriver` | `POST` | UNVERIFIED. New driver: `user.internalId: 0`, `parentId: 0`, `primaryParentId` = Parent 1's `parentId`, plus the carpool. |
| `parent/DeleteDriver` | `DELETE` | UNVERIFIED. Query `memberId`. |
