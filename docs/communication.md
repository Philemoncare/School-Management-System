# Communication & Notification System

## Overview
The platform uses a centralized communication engine to handle in-app alerts, emails, SMS, and realtime updates via WebSockets.

## Key Components
- **CommunicationService**: The single entry point for sending notifications.
- **TemplateEngine**: Resolves dynamic variables like `{{student_name}}` into final messages.
- **BullMQ Queue**: Handles asynchronous delivery to avoid blocking the main API thread.
- **Providers**: Pluggable adapters for Email (SendGrid, AWS SES) and SMS (Twilio).
- **CommunicationGateway**: Manages WebSocket connections and realtime broadcasting.

## Delivery Workflow
1. **Event Trigger**: An application event occurs (e.g., `STUDENT_ABSENT`).
2. **Preference Check**: The system checks the recipient's `NotificationPreferences`.
3. **Template Resolution**: Best-matching templates (school-specific or platform-default) are selected.
4. **Queueing**: Delivery jobs are added to the `notifications` queue with appropriate priority.
5. **Processing**: Background workers execute provider calls and track delivery status.

## Realtime Updates
Realtime events are emitted over WebSockets for:
- `notification`: New in-app alerts.
- `new_message`: Instant chat updates.

## SMS Delivery Receipts (Arkesel)

SMS sends are accepted by Arkesel, not delivered by it. Arkesel reports the
final outcome asynchronously through a delivery callback (DLR). The API exposes
a public endpoint for those callbacks:

```
GET|POST {API_URL}/api/v1/webhooks/arkesel/sms
```

Configure that URL as the callback on the Arkesel account, then set the shared
secret Arkesel shows for signature verification:

```env
ARKESEL_WEBHOOK_SECRET="<shared secret>"
ARKESEL_WEBHOOK_TOLERANCE_SECONDS="300"
```

- With a secret set, callbacks must carry `X-Arkesel-Webhook-Timestamp` and
  `X-Arkesel-Webhook-Signature`; an invalid HMAC or a timestamp outside the
  tolerance window is rejected with `401`.
- With no secret, callbacks are still accepted (matching Arkesel's own
  behaviour when signature verification is disabled) and a warning is logged.
- Delivery data is read from the query string. Known aliases for the message
  reference, recipient, and status are handled, so `message_id`/`messageId`/`id`,
  `to`/`recipient`/`phone`, and `delivered`/`failed` variants all work.
- A receipt flips the matching `NotificationDelivery` from `SENT` to `DELIVERED`
  or `FAILED`, stamping `deliveredAt`/`failedAt`. Matching uses `providerRef`
  first and falls back to the most recent accepted SMS to the same number.
- Receipts are idempotent: a repeated `delivered` is a no-op, and a late
  `failed` never overwrites a confirmed delivery.
- The endpoint is unauthenticated by session (the gateway has none) but is
  exempt from the per-IP API throttle so bulk receipts are not dropped.

The endpoint must be reachable over public HTTPS; `localhost` only works when
a tunnel (ngrok, cloudflared) forwards to the API.

## Audit & Tracking
Every notification and delivery attempt is logged in the database (`NotificationDelivery`). This allows administrators to troubleshoot failed messages and monitor platform-wide communication volume.

## Central account and sender identities

All SMS goes through the platform's single Arkesel account. The Super Admin
manages that account (balance, credentials, enable/disable) from
`/super-admin/sms`; each school presents its own approved sender ID. See
[sms-gateway.md](./sms-gateway.md) for the credential handling and controls, and
[school-registration.md](./school-registration.md) for how a school requests a
sender ID.
