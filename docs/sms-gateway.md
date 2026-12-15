# Super Admin – Central Arkesel Account and API Management

## Requirement

The SchoolMA Super Admin dashboard must include a dedicated **SMS Gateway /
Arkesel Management** section where the platform owner can:

1. **Arkesel account balance** – see the current balance of the centrally
   registered account, refresh it through Arkesel, see when it was last read
   successfully, and be warned when it is low. The number shown must come from
   Arkesel's balance endpoint, never from SchoolMA's own usage arithmetic.
2. **API configuration** – manage the central credentials from the dashboard,
   stored securely on the backend, masked in every response, with a connection
   test and a status indicator.
3. **SMS monitoring** – totals across all schools, successful/failed/
   pending/delivered counts where delivery reports exist, filters by school, date
   and status, and consumption figures.
4. **School sender-ID management** – review and approve requested IDs, assign
   only IDs approved under the central account, and see which school sent each
   message.
5. **Gateway controls** – enable/disable SMS for the whole platform behind an
   explicit warning, inspect connection errors and delivery problems, and keep
   message references and provider responses for troubleshooting.

Every school continues to send through this single account. Schools never create
Arkesel accounts, never see the platform API key, and never see the platform
wallet balance; they see their own credit ledger and history.

## How it is implemented

### Storage

`sms_gateway_settings` is a single-row table (`id = 'central'`):

| Column | Purpose |
| --- | --- |
| `enabled` | Platform-wide SMS switch. Default `true`. |
| `api_key_ciphertext`, `api_key_last4` | AES-256-GCM sealed API key plus the last four characters for the dashboard mask. |
| `sender_id` | Optional platform sender override; school messages never use it. |
| `base_url` | Optional Arkesel base URL override. |
| `low_balance_threshold` | Credit level at which the dashboard warns. |
| `last_balance`, `last_balance_at`, `last_balance_account` | Cache of the last **successful** provider reading. |
| `last_balance_error` | Outcome of the most recent failed check. |

The environment (`ARKESEL_API_KEY`, `ARKESEL_SENDER_ID`,
`ARKESEL_DEFAULT_COUNTRY_CODE`, `ARKESEL_BASE_URL`) remains the bootstrap and
fallback. A database credential takes precedence once saved; clearing it (empty
`apiKey`) returns to the environment value.

### Encryption

`apps/api/src/sms/credential-vault.ts` seals the key with AES-256-GCM. The
encryption key is `SETTINGS_ENCRYPTION_KEY` when set (32-byte hex/base64 or any
passphrase), otherwise derived from `JWT_SECRET`. Rotating that material makes a
stored key unreadable; the gateway then reports the problem and keeps using the
environment key instead of silently sending with a broken credential.

### Runtime

`SmsGatewaySettingsService.runtime()` is the single source of truth for sends and
balance reads. It is cached for ten seconds and invalidated on every dashboard
change. `ArkeselSmsProvider`:

- refuses every send with `SMS_GATEWAY_DISABLED` while the switch is off (school
  and platform messages alike), without spending credits;
- resolves the school's approved sender exactly as before;
- uses the database credential and base URL when present.

### Endpoints (`PLATFORM_READ_ROLES` / `PLATFORM_SUPER_ROLES`)

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/v1/super-admin/sms/gateway` | Masked configuration + live balance check (cached), low-balance flag. |
| PATCH | `/api/v1/super-admin/sms/gateway` | Update key / sender / base URL / threshold. Super Admin only. |
| POST | `/api/v1/super-admin/sms/gateway/test` | Live connection test with latency. |
| PATCH | `/api/v1/super-admin/sms/gateway/enabled` | Enable, or disable with `confirmDisable: true`. Super Admin only. |
| GET | `/api/v1/super-admin/sms/overview` | Platform totals and per-school usage. |
| GET | `/api/v1/super-admin/sms/messages` | Message log with `schoolId`, `status`, `from`, `to` filters. |
| GET | `/api/v1/super-admin/sms/sender-identities` | Approval queue. |
| PATCH | `/api/v1/super-admin/sms/sender-identities/:schoolId` | Approve/reject/update. |
| GET | `/api/v1/super-admin/sms/connectivity` | Backwards-compatible summary. |

Credential changes, enable/disable and sender approvals are written to
`AuditLog` under module `SMS`; the key itself is never recorded.

### Transaction log

Each delivery keeps the provider's own answer alongside SchoolMA's summary:

| Column | Meaning |
| --- | --- |
| `provider_ref` | Arkesel's message id, when it returns one. |
| `error_code` | SchoolMA's normalised code (`PROVIDER_UNAUTHORIZED`, `SENDER_NOT_APPROVED`, `RATE_LIMITED`, …). |
| `error_message` | The operator-facing explanation. |
| `provider_status` | The HTTP status Arkesel answered with. |
| `provider_response` | The raw response body, capped at 1,000 characters, with the API key redacted. |

Both `notification_deliveries` and `guardian_message_recipients` carry these
columns, and the `/super-admin/sms/messages` response includes them so the
dashboard can show what Arkesel actually said. Local rejections (disabled
gateway, unapproved sender, invalid phone) and transport failures leave
`provider_status` null because no HTTP response exists.

### Provider facts

- **Balance** uses `GET /sms/api?action=check-balance&response=json`, the legacy
  endpoint Arkesel answers; the v2 wallet/balance routes return 404. The key is
  passed in the query string on that endpoint only, because Arkesel publishes no
  header-auth variant for it. Sends use the v2 endpoint with an `api-key` header.
- **Sending** is provider *acceptance*; delivery is only known from the DLR
  webhook (`/api/v1/webhooks/arkesel/sms`), so the dashboard keeps accepted,
  delivered and failed counts separate.
- Arkesel does not return a per-message cost in the send response beyond the
  credit count, so "credits used" is SchoolMA's ledger of charged credits, and is
  labelled as such. The provider balance is never derived from it.

## Acceptance evidence

`C:\Users\PC\AppData\Local\Temp\opencode\sms-gateway-e2e.cjs` (42 checks, all
passing against the live API and database) covers:

- live balance equals the provider's answer (614 credits, account
  "Melabah Philemon"), with `lastBalanceAt` recorded;
- low-balance alert follows the configured threshold;
- masked key, `database` vs `environment` source, ciphertext at rest, plaintext
  never returned;
- an invalid key fails the connection test while preserving the last good
  balance, and the environment key restores health;
- a school send with that invalid key is rejected by Arkesel, records HTTP 401
  plus the provider's `Unauthenticated` body, charges no credits, and the Super
  Admin message log surfaces both;
- disabling without confirmation is refused; disabling blocks a school send with
  `SMS_GATEWAY_DISABLED`, records `FAILED`, and charges no credits; re-enabling
  restores sending;
- school admins receive 403 on the gateway surface; message filters and the audit
  trail are verified.

Not verified: an SMS arriving on a real handset (no consented number), and the
per-message provider cost (Arkesel does not expose it in the send response).
