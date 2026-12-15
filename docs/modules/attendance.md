# Attendance Management (Manual + Fingerprint)

SchooMA supports two independent attendance methods that reconcile into one register per school, student, class, section, subject and day:

- **Manual attendance** — teachers and school administrators mark Present / Absent / Late / Excused from the dashboard. It works with no biometric hardware at all.
- **Fingerprint attendance** — an additional automated method. Compatible devices (or a local gateway) push device user IDs and timestamps to the backend, which creates or reconciles the same daily attendance row.

No raw fingerprint images are stored in SchooMA. Fingerprint matching and template storage stay on the device. SchooMA stores only the device user ID mapping, punch timestamps, mapped student, device metadata, consent record and audit trail.

## Data Model

- **AttendanceSession** — one register for `(schoolId, date, classId, sectionId, subjectId, sessionType)`. Daily fingerprint attendance uses `sessionType = DAILY` and `subjectId = null`.
- **StudentAttendance** — one row per `(attendanceSessionId, studentId)`. It is shared by both methods, so a manual mark followed by a fingerprint scan updates the same row and never creates a duplicate. Key fields:
  - `studentId`, `schoolId`, `enrollmentId`, `attendanceSessionId`
  - `status` (`PRESENT | ABSENT | LATE | EXCUSED`)
  - `source` (`MANUAL | BIOMETRIC | SYSTEM`)
  - `checkInTime`, `checkOutTime`, `minutesLate`
  - `biometricDeviceId`, `biometricUserId`, `biometricVerifiedAt` (when a device event was applied)
  - `markedBy`, `markedAt`, `updatedBy`
  - `manualOverride`, `correctedBy`, `correctedAt`, `correctionReason` (when a manual correction protects the row)
- **BiometricDevice** — registered school device: name, model, serial number, location, protocol, per-device API token, status, last seen/sync/punch/error timestamps.
- **BiometricEnrollment** — maps a `deviceUserId` on a device to a student of the same school, with guardian/student consent confirmation and a retention date.
- **BiometricPunch** — raw device event log. Unique key `(deviceId, deviceUserId, punchedAt)` makes device replays and offline re-syncs idempotent. Statuses: `PROCESSED`, `UNMATCHED`, `IGNORED`, `DUPLICATE`, `FAILED`. The original device timestamp is preserved.
- **BiometricSyncLog** — connectivity / sync outcome per request, including rejected unauthorized probes and failures.
- **AttendanceRecordHistory** — append-only audit trail per attendance row: `CREATED`, `CORRECTED`, `BIOMETRIC_CLOCK_IN`, `BIOMETRIC_CLOCK_OUT`, `BIOMETRIC_RECONCILED`, `BIOMETRIC_CLOCK_IN_CORRECTED`, `AUTO_ABSENT`, with before/after snapshots, actor, source, reason, device and punch IDs.
- **School attendance policy fields** — independent per school: opening, start, late grace, deadline, closing, clock-in/out requirements, biometric clock-out requirement, automatic absence, teacher permission to correct biometric records, notification preferences, retention days.

## Session Lifecycle

1. `OPEN` — created when the first mark or scan arrives (or manually).
2. `IN_PROGRESS` — marking started.
3. `COMPLETED` — submitted roll call.
4. `LOCKED` — only administrators can correct; device punches for a locked day are retained as `IGNORED` and never alter the register.

## Reconciliation Rules

- Manual works independently. It never requires a device.
- A fingerprint check-in for a student with no row creates a `BIOMETRIC` row; lateness is computed from the school start time and late grace window.
- A fingerprint scan for a student already marked manually (`PRESENT`, `ABSENT`, `LATE`, no manual override) updates the **same row**: status becomes `PRESENT`/`LATE`, source becomes `BIOMETRIC`, and the first scan becomes `checkInTime`.
- A later scan (at least the minimum gap) records `checkOutTime` on the same row.
- An earlier scan corrects `checkInTime` only if no manual override protects the row.
- A record with `manualOverride = true` (an authorised correction, source `MANUAL`) is never silently overwritten by a later device event. The punch is retained with status `IGNORED` and audited.
- `EXCUSED` records keep their status when a scan arrives, unless a teacher/admin explicitly corrects them.
- Every correction of an existing record requires a reason and writes history; marking a student `EXCUSED` also requires a reason.
- Automatic absence after the deadline (`SYSTEM` source) uses the same daily session and skips any student who already has a row.

## Permissions

- Teachers can mark attendance only for their assigned class/section/subject (enforced by `TeacherAccessService`).
- School Admins and Principals can manage all classes, lock sessions, change school attendance settings, register devices, map device IDs and retry failed events.
- Teachers can correct fingerprint records only when the school policy `teacherCanCorrectBiometric` is enabled. Otherwise the API returns `403` and the UI disables those rows.
- All attendance records are scoped by `schoolId`; one school cannot see another school's devices, punches, mappings or logs. Platform Super Admin endpoints are read-only across schools except for integration settings, which require `PLATFORM_SUPER_ADMIN`.

## Attendance Settings

Configured at **Settings → Attendance Settings** (`/settings/attendance`) and stored on the school record:

- `openingTime`, `startTime`, `lateGraceMinutes`, `deadlineTime`, `closingTime`
- `requireClockIn`, `requireClockOut`, `requireBiometricClockOut`
- `autoAbsentEnabled` — a background service marks missing students `ABSENT` (`SYSTEM`) once the school-local deadline passes
- `teacherCanCorrectBiometric`
- `notifyGuardians`, `notifyOnAbsent`, `notifyOnLate`, `notifySms`, `notifyEmail`
- `notifyOnClockIn`, `notifyOnClockOut`, `notifyOnCorrection`, `notifyInApp`
- `notifyMode` (`IMMEDIATE` or `BATCHED`), `notifyBatchTime`
- `notifyLanguage` (`en`, `fr`, `es`)
- `notifyMultipleGuardians` — when off, only the primary guardian is notified
- `biometricDataRetentionDays` (30–3650 days)

Each school's settings are independent.

## Guardian Notifications

Attendance events feed the existing communication rail (`GuardianMessage` / `GuardianMessageRecipient`) and the central Arkesel SMS provider — schools never need their own Arkesel credentials and SMS billing/credit balances are unchanged.

Supported events: `CLOCK_IN` (successful check-in), `LATE`, `ABSENT` (after the attendance deadline), `CLOCK_OUT` (if enabled), and `CORRECTION` (when a teacher/admin corrects a record). Each school enables events and channels independently through its attendance policy.

- **Channels** — SMS via the platform's central Arkesel account, in-app guardian notifications, and email when configured. Guardian-level preferences (`smsAlertsEnabled`, `emailAlertsEnabled`, `inAppAlertsEnabled`, `preferredLanguage`) and existing `NotificationPreference` records are respected; missing contacts are skipped rather than failing the attendance write.
- **Templates** — per school and event/channel (`NotificationTemplate`), editable under **Settings → Attendance → Notification templates**. Defaults exist for English, French and Spanish; templates use `{{studentName}}`, `{{guardianName}}`, `{{className}}`, `{{date}}`, `{{time}}`, `{{status}}`, `{{minutesLate}}` and similar placeholders. Saving/reverting a template is audited.
- **Duplicate protection** — each recipient row has a unique `dedupKey` (`attendanceId:event:guardianId:channel[:correctionKey]`). If manual and biometric flows refer to the same attendance record, the second attempt hits `P2002` and is counted as a duplicate instead of sending another SMS. Corrections carry a correction-specific key so a genuine correction still notifies once.
- **Immediate vs batched** — `IMMEDIATE` dispatches through the BullMQ `notifications` queue when Redis is available, falling back to inline delivery otherwise. `BATCHED` stores recipients as `PENDING` with `scheduledFor` set to the next school-local batch time; the automation tick flushes due batches (`flushDueBatches`) and marks them `QUEUED` before dispatch.
- **Invalid phones** — guardian phone numbers are normalised and validated before queueing. An invalid number is recorded as a `FAILED` recipient with `errorCode = INVALID_PHONE_NUMBER` and is never dispatched.
- **Retry and delivery status** — `GuardianDeliveryService` already consumes provider responses and webhook DLR updates (`SENT` → `DELIVERED`). Temporary failures (`PROVIDER_ERROR`, timeouts, etc.) can be retried via the notification history; permanent errors such as an invalid phone are rejected. Retries are tenant-scoped, audited and only allowed for `FAILED` rows without `sentAt`.
- **No test sends in production** — notifications are only created from real attendance events. In `NODE_ENV=test` attendance automation is disabled and tests mock the delivery queue/provider, so no SMS is sent.

### Notification API

| Method | Path | Roles | Purpose |
| --- | --- | --- | --- |
| `GET` | `/attendance/notifications` | Admin, Principal, Teacher (assigned classes) | Paginated delivery history with student, guardian, phone, event/channel, message, timestamps, status, provider reference, failure reason |
| `GET` | `/attendance/notifications/summary?days=` | Admin, Principal, Teacher (assigned classes) | Counts for dashboards, SMS balance and recent items |
| `POST` | `/attendance/notifications/retry/:id` | Admin, Principal | Retry a temporary failure |
| `POST` | `/attendance/notifications/flush-batches` | Admin, Principal | Flush due scheduled batches now |
| `GET` | `/attendance/notifications/templates` | Admin, Principal, Teacher | List per-event/channel templates |
| `PUT` / `DELETE` | `/attendance/notifications/templates/:event/:channel` | Admin, Principal | Save custom template / revert to default |
| `GET` | `/parent/attendance-notifications?days=` | Guardian | Alerts for linked children only |
| `GET` | `/super-admin/attendance/notifications/overview?days=` | Platform read/super roles | Platform-wide alerts, per-school breakdown, SMS usage and recent failures |

## Analytics and Exports

`GET /attendance/reports` now returns, in addition to the original summary/breakdown/records:

- **Period trends** — `daily`, `weekly` and `monthly` buckets with present/absent/late/excused totals, manual/biometric/system counts and attendance rate.
- **Manual vs biometric** — `sourceStats` per source and `biometricVsManual` share.
- **Late-arrival patterns** — `latePatterns` by weekday and per student (count, total/average minutes late).
- **Absence frequency** — per-student absences, late count, absence rate and `chronic` flag for top absentees.
- **Class comparison** — `classBreakdown` / `classComparison`.
- **Student history** — `studentHistory` whenever a student filter is applied.

`GET /attendance/reports/export` supports `format=csv` (default), `format=excel`/`xlsx`, and `format=pdf`. Excel workbooks include Summary, Daily, Weekly, Monthly, Class Comparison, Manual vs Biometric, Late Patterns, Absence Frequency and Records sheets. All exports are role- and tenant-scoped.

## Guardian Communication Preferences

Authorised administrators manage guardian contact details and alert preferences from the guardian detail page. The API validates phone numbers (E.164-style normalisation, duplicate checks) and persists `smsAlertsEnabled`, `emailAlertsEnabled`, `inAppAlertsEnabled` and `preferredLanguage`. Multiple guardians per student are supported through existing guardian/student relationships; when `notifyMultipleGuardians` is off only the primary guardian receives alerts. Notifications are only ever built from the attendance record's own student/guardian relations, so unrelated contacts are never messaged.

## Dashboards and Reports

- **Attendance hub** `/dashboard/attendance` — roll call, audit history, reports, guardian alerts, fingerprint devices (managers).
- **Manual roll call** `/teacher/attendance` (teachers) and `/dashboard/attendance/sessions/[id]` (admin/principal/teacher) — class/section selector, date, Present/Absent/Late/Excused, mark-all, required correction reasons, confirmation, audit history modal, policy badges.
- **Attendance Audit** `/dashboard/attendance/history` — filters by student/class/status/source/date, summary counts (manual vs fingerprint), correction/protection info, per-record history modal, CSV export.
- **Reports & Analytics** `/dashboard/attendance/reports` — daily/weekly/monthly/term summaries, class breakdown and comparison, daily/weekly/monthly trends, late-arrival patterns, absence frequency, manual vs biometric statistics, students not clocked in, individual student history, CSV / Excel / PDF download and print.
- **Guardian Alerts** `/dashboard/attendance/alerts` — not-clocked-in students, unmatched device events, sync failures.
- **Guardian Alert History** `/dashboard/attendance/notifications` (managers) and `/teacher/attendance/notifications` (assigned classes) — delivery summary, filters, message history, provider references, failure reasons, retry and batch flush.
- **Guardian dashboard** `/parent/dashboard` — attendance alert summary and recent alerts for linked children only.
- **School Admin dashboard** `/dashboard` — 30-day guardian attendance alerts card (today, sent, delivered, failed, scheduled).
- **Teacher dashboard** `/teacher/dashboard` — guardian alert counts/recent list for assigned classes.
- **Super Admin** `/super-admin` and `/super-admin/attendance/notifications` — platform-wide monitoring of alerts, delivery outcomes, per-school breakdown, SMS balances/credits used and recent failures.
- **Biometric Devices** `/dashboard/attendance/devices` — register devices, status/connectivity, token display/handling, student mapping with consent, recent events, sync error log, retry and retention purge.
- **Super Admin → Biometric Attendance** `/super-admin/attendance/biometric` — cross-school device overview, connectivity, logs/errors, failed events, supported model catalog and integration settings.

## Setup: Connecting a Supported Fingerprint Device

> Confirm the exact model and firmware with the vendor before purchase. Not every ZKTeco device speaks the same protocol. A device that cannot run ADMS/Cloud Server push needs the JSON gateway path below.

### Option A — ZKTeco ADMS / Cloud Server push

Supported when the device firmware exposes **Cloud Server Setting / ADMS** (push) and can send `ATTENDANCE` (`ATTLOG`) records.

1. **Deploy the API over HTTPS** on a public hostname (or a reachable VPN/reverse proxy). Terminate TLS at the reverse proxy; keep `Encrypt=0` only on a trusted local network or protect the public endpoint with HTTPS and firewall rules.
2. **Register the device** in SchooMA: **Dashboard → Attendance → Fingerprint Devices → Register Device**. Choose protocol `ADMS`, enter name, model, location and the device **serial number** (`SN` shown on the device Information menu). Save the generated device token immediately — it is only shown in full when created/rotated.
3. **Configure the device's Cloud Server Settings**:
   - Server address: your SchooMA API hostname (no `https://`, as the firmware expects a host/IP field; the port field takes `443` or `80`).
   - Server port: `443` (HTTPS) or the port exposed by your reverse proxy.
   - Path/endpoint: leave default (`/iclock`). SchooMA rewrites `/iclock/*` to its ADMS listener.
   - Enable domain name / HTTPS if the firmware supports it.
   - If the firmware lets you append a query token to the Cloud Server path, use `/iclock?token=<device-token>` or set the device token in a header via the firmware/gateway. Otherwise configure a firewall allowlist and enable the serial-only fallback explicitly (see below).
4. **Verify connectivity**: the device should call `/iclock/cdata?SN=...` and `/iclock/getrequest?SN=...`. In SchooMA the device status becomes `ONLINE` when it syncs within the online window (default 15 minutes).
5. **Enroll fingerprints on the device** (device-side biometric enrollment) and note the numeric user ID/PIN assigned to each student.
6. **Map device user IDs to students** in SchooMA: **Fingerprint Devices → Student Mapping** (or the device's Enroll action). Select the student, enter the same device user ID, confirm guardian/student consent and optionally a retention date. Mapping requires an active enrollment in the school's academic year.
7. **Test**: have a student scan. The punch appears under Recent Events; the daily attendance row is created or reconciled. Unmatched IDs remain visible as `UNMATCHED` and can be retried after mapping.

Network notes:
- Allow outbound HTTP/HTTPS from the device VLAN to the API host; allow inbound only to the reverse proxy.
- Keep device clocks accurate (NTP) because device wall-clock timestamps are interpreted in the school's configured timezone.
- Devices with offline buffering will re-send missed `ATTLOG` rows after reconnect; the unique `(device, user, timestamp)` key prevents duplicates.
- `BIOMETRIC_ADMS_ALLOW_SERIAL_ONLY=true` disables the per-device token requirement for ADMS. It is **not recommended**; only use it behind a strict IP allowlist because serial numbers are printed on the device. Default is disabled.

### Option B — Local gateway / SDK bridge (JSON push)

Use this for devices without ADMS push, or for any device/gateway that can POST JSON.

1. Register the device in SchooMA with protocol `JSON` and copy its `x-device-token`.
2. Run a local middleware/gateway (on-premise PC or school server) that reads the device's user attendance log using the vendor SDK and POSTs to:

   `POST https://<api-host>/api/v1/attendance/biometric/punch`

   Headers:
   - `Content-Type: application/json`
   - `x-device-token: <device token>`
   - optional `x-device-serial: <device serial>` (must match the registered device)

   Body (single or array up to 500):

   ```json
   {
     "punches": [
       {
         "deviceUserId": "1001",
         "punchedAt": "2026-12-15 07:42:10",
         "direction": "AUTO",
         "verifyType": 1
       }
     ]
   }
   ```

   `punchedAt` may be `YYYY-MM-DD HH:mm:ss` (school-local wall time) or ISO 8601. The gateway must never send fingerprint images or templates. It can queue punches locally while offline and replay them later; duplicates are ignored safely.
3. Map device user IDs to students and test as in Option A.

### Device requirements reference

| Path | Requirement |
| --- | --- |
| ADMS push | Firmware with Cloud Server/ADMS menu supporting `ATTLOG` upload and `RealTime=1` or timed `TransInterval`. Confirm with vendor. |
| JSON gateway | Any device readable by a local SDK/export gateway; requires a small middleware that holds the device token. |
| Generic JSON pusher | Any reader that can POST JSON with device user ID + timestamp. |

### Troubleshooting

- **Device shows Offline** — check DNS/HTTPS reachability, reverse proxy `/iclock` forwarding, device serial (`SN`) casing, device token query/header, and `lastError` on the device card / sync log.
- **`ERROR: DEVICE_NOT_REGISTERED`** — serial or token does not match an `ACTIVE` ADMS-enabled device. Check the device registry and that the token is present unless serial-only fallback is intentionally enabled.
- **Punch is `UNMATCHED`** — no active map for that `deviceUserId` or the student has no active class enrollment for the academic year. Create/fix the mapping in Student Mapping, then use **Retry** on the event or **Retry Failed**.
- **Punch is `IGNORED`** — the student already had a complete clock-in / later clock-out, the session is locked, or a manual correction protects the record. The punch is retained and audited; review the record history.
- **Punch is `DUPLICATE`** — the same device, user and timestamp was already received (normal after offline replay).
- **Wrong time or late calculation** — confirm the school timezone, opening/start time and late grace minutes in Attendance Settings, and the device clock/NTP.
- **Teacher cannot edit a fingerprint row** — the school policy `teacherCanCorrectBiometric` is off, or the session is locked. A School Admin/Principal can correct it or change the setting.
- **Failed sync** — open Fingerprint Devices → Synchronisation & integration errors, fix the cause, then retry the event or use Retry Failed.

## Privacy, Consent and Data Protection (Ghana Act 843 / DPC)

- Fingerprint matching/templates remain on the device. **Do not upload or store raw fingerprint images in SchooMA.** The API accepts only device user IDs, timestamps, status and protocol metadata.
- Student mapping requires an explicit guardian/student consent confirmation (checkbox + reference/who confirmed are recorded). A manual attendance alternative always remains available.
- Enrollment records store a `retentionUntil` date; expired mappings and old punches/sync logs can be purged from **Fingerprint Devices → Purge Expired** (or on a schedule) using the school's retention policy. Purging is audited.
- Device endpoints are authenticated per device with a token (ADMS falls back to serial-only only by explicit opt-in). Unauthorized attempts are logged with device/school/transport/IP where available.
- Audit trails cover enrollment/unenrollment, device registration/updates, punch ingestion/retry, corrections, settings changes and retention purges.
- Access to attendance and biometric records is role- and tenant-scoped; Super Admin device monitoring is read-only across schools and exposes no raw biometric data.
- Data subject rights (access, rectification, deletion subject to lawful retention) and breach/DPC obligations follow `docs/privacy-and-data-protection.md`. Each school is the data controller for its student records and should inform guardians of the purpose, retention period and manual alternative.

## Verification / Tests

Run from the repository root:

```bash
npx jest --config apps/api/package.json apps/api/test/biometric-attendance.spec.ts apps/api/test/dual-attendance.spec.ts apps/api/test/attendance-notifications.spec.ts --runInBand
```

The suite covers timestamp/timezone handling, ADMS parsing, manual register reconciliation, clock-out on the same row, duplicate/offline replay idempotency, locked-day protection, manual-override protection, unmatched retry, consent-required mapping, automatic absence, policy validation, correction reasons, teacher biometric-correction permission, device token rejection, plus notification cases: successful multi-guardian SMS/in-app/email delivery, duplicate manual/biometric event suppression, invalid guardian phone recorded as `FAILED` without dispatch, batched scheduling and flush, disabled policies and primary-guardian-only mode, guardian language and channel preferences, temporary vs permanent retry handling, and resilience when notification persistence fails.
