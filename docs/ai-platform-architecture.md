# SchooMA AI Platform — Phase 8 Audit & Architecture Plan

**Status:** Planning only — no AI features, tables, endpoints, dependencies, or UI have been implemented.
**Date:** 2026-12-21
**Scope:** Central AI gateway, school assistant, Super Admin AI control centre, entitlements/usage/cost controls, and constraint-based timetable intelligence.
**Related existing docs:** `docs/security-architecture.md`, `docs/threat-model.md`, `docs/timetable.md`, `docs/sms-gateway.md`, `docs/workflow-engine.md`, `docs/reporting-architecture.md`, `docs/platform-permissions.md`.

---

## 1. Codebase Audit (what is actually in the repository)

### 1.1 Runtime and structure

| Area | Existing implementation | Relevance to AI |
| --- | --- | --- |
| API | NestJS in `apps/api`, global prefix `/api/v1` (`apps/api/src/main.ts`), global `ValidationPipe({ whitelist: true, transform: true })` | New AI routes use the same prefix/validation pipeline. |
| Web | Next.js App Router in `apps/web/src/app` with role portals under `(dashboard)` and platform console under `(platform)/super-admin` | Assistant entry points fit `AuthenticatedLayout`; admin UI fits `super-admin/*`. |
| Python sidecar | FastAPI in `python-services/app.py` (`/health`, `/qr`, `/analytics/attendance`), shared `x-api-key` via `PYTHON_SERVICE_API_KEY`; `PythonClientService` in `apps/api/src/common/python/python-client.service.ts` | Natural host for an OR-Tools CP-SAT module behind a new authenticated endpoint. |
| Data | Prisma + PostgreSQL (`apps/api/prisma/schema.prisma`), Redis/BullMQ queues (`notifications`), Socket.IO gateway `communication.gateway.ts` with `school:${schoolId}` rooms and membership checks | Use BullMQ for async AI jobs/solver runs and existing realtime infrastructure only if needed. |
| Storage | R2 storage migration implemented (`StorageModule`, `FileAsset`/`FileAssetVariant`, presigned uploads, server-side asset resolution); local-provider flow verified, live R2/CDN delivery pending real credentials | Document ingestion/RAG must wait for completed live R2 verification and reuse `StorageService`. |
| AI/LLM | **No AI provider SDK, AI model, prompt, embedding, vector store, or assistant code exists.** `Sparkles` usages in the web app are decorative icons. | Phase 8 starts from a clean slate. |

### 1.2 Authentication, tenancy, authorization

- **Global guards** (`apps/api/src/app.module.ts`): `ThrottlerGuard` (100 req/60s), `JwtAuthGuard`, `SubscriptionAccessGuard`; global `SessionInterceptor`.
- **Tenant enforcement**: `TenantGuard` (`apps/api/src/auth/guards/tenant.guard.ts`) derives `request.schoolId` from `x-school-id` (or `params.schoolId`) and validates `SchoolMembership`/support grants; `@ActiveSchool()` exposes it. Platform super admins bypass tenant membership checks. Support access is read-only and requires an approved, unexpired grant.
- **Role/permission system**
  - Canonical roles and matrices: `apps/api/src/auth/platform-roles.ts` (`PLATFORM_SUPER_ADMIN`, `PLATFORM_OPERATIONS_ADMIN`, `PLATFORM_SUPPORT_ADMIN`; school roles `SCHOOL_ADMIN`, `PRINCIPAL`, `TEACHER`, `STUDENT`, `GUARDIAN`, `ACCOUNTANT`, `LIBRARIAN`, `HR_OFFICER`, `RECEPTIONIST`, `NURSE`, plus roles such as `ACADEMIC_COORDINATOR`, `TIMETABLE_OFFICER`, `ADMISSIONS_OFFICER`, `TRANSPORT_MANAGER`, `HR_MANAGER` used in controllers).
  - DB RBAC models: `Role`, `Permission`, `RolePermission`, `UserRole`; `PermissionsGuard` checks platform permissions from the static matrix and school permissions from persisted roles. `@Permissions(...)` is currently only used by `health.controller.ts`; almost every other controller uses `@Roles(...)`.
  - `EntitlementGuard` + `@RequiredFeature(...)` exist and are used by `communication.controller.ts` and `messages.controller.ts` through `SubscriptionsService.checkFeature`.
  - `StepUpGuard` (`apps/api/src/security/guards/step-up.guard.ts`) exists but is **not wired to any route**, and it reads `session.lastMfaAt || session.createdAt` while `UserSession` has no `lastMfaAt` field. Treat it as unfinished infrastructure, not an active control; fix it (add an explicit MFA timestamp or use the intended session field) before relying on it for high-risk AI confirmations.
- **Known auth/security inconsistencies relevant to AI** (from code): `ImpersonationService.startImpersonation` checks legacy role name `'SUPER_ADMIN'` and returns a raw `SessionService` token while `JwtStrategy` expects a signed JWT with `sid`; MFA recovery codes are returned once but not stored/verifiable (`verifyRecoveryCode` always false); `AuthService` hard-codes lockout threshold `5`; `PermissionsGuard` is applied only on `HealthController`; `EntitlementGuard` only on communications/messages. AI routes must not build on these unfinished flows without fixing/scoping them.
- **Platform observability**: `AllExceptionsFilter` logs error responses with correlation IDs and metadata redaction; no global success-request access logger was found. `StepUpGuard`/MFA issues should be tracked as prerequisites if high-risk confirmations need step-up MFA.
- **Teacher scoping**: `TeacherAccessService` (`apps/api/src/common/access/teacher-access.service.ts`) resolves assigned sections/classes/subjects for teachers and supports an explicit `school.results.read.all` grant. Many analytics/service methods either accept an `actor` or rely on controller role checks; AI tools must not assume those checks happened.
- **Subscription enforcement**: `SubscriptionAccessGuard` restricts lapsed subscriptions to auth/billing/notifications/health/style endpoints; platform super admins are exempt.

**Implication:** AI endpoints must combine `JwtAuthGuard` + `TenantGuard` + `RolesGuard`/`PermissionsGuard` + an AI-specific policy/entitlement layer on every route. The model is never an authorization principal.

### 1.3 Subscriptions, feature flags, usage

- `SubscriptionPlan.features` is a free-form JSON document; `SubscriptionsService.checkFeature(schoolId, code)` first rejects missing, `PENDING`, lapsed-trial/trial-without-grace, or out-of-grace subscriptions, then checks `FeatureFlagOverride`, then `plan.features` keys (case variants). If the key is absent (or `plan.features` is falsy) for a subscription that passes the status checks, it **returns `true`**. That permissive fallback is unsafe for paid AI features — AI must be **default-deny** and use explicit keys/limits.
- `CommunicationUsage` is read in communication dashboard stats but no write path was found; SMS metering currently relies on `School.smsCreditBalance`, `SmsCreditPurchase`, `NotificationDelivery.smsChargedAt/smsCreditsCost`, and audit logs. This must not be reused as an AI usage ledger.
- `FeatureFlag`/`FeatureFlagOverride` are managed through `SuperAdminSettingsController` (`/super-admin/settings/features`), with school-level overrides in `SettingsService.toggleFeatureOverride`.
- Existing usage/billing building blocks:
  - `CommunicationUsage` (per school/channel/billing period), `SmsPackage`, `SmsCreditPurchase`, `SubscriptionCredit`.
  - `GuardianMessagingService` enforces SMS credits (`assertSmsCredits`) and previews recipients/costs.
  - There is **no generic request/token/cost metering** and no AI usage ledger.
- Plans/pricing are managed at `/super-admin/plans` and `/super-admin/subscriptions`; invoices/payments use `PlatformInvoice`/`PlatformPayment`.

### 1.4 Secrets, audit, security

- **Central audit**: `AuditService.log(...)` (`apps/api/src/audit/audit.service.ts`) writes `AuditLog` rows and redacts sensitive metadata keys; accepts a transaction client.
- **Credential encryption pattern**: `apps/api/src/sms/credential-vault.ts` implements AES-256-GCM (`v1:iv:tag:payload`) using `SETTINGS_ENCRYPTION_KEY` (or a JWT-derived fallback), with `sealSecret` / `openSecret` / `last4Of`. `SmsGatewaySettings` stores ciphertext + last4, caches runtime config, masks secrets in API views, and is tested in `apps/api/test/credential-vault.spec.ts`. This is the right pattern to mirror for AI provider keys.
- Older `security/services/encryption.service.ts` uses a hard-coded default key fallback and should **not** be used for AI credentials.
- Security module has `SecurityEventService`, `SecurityIncidentService`, `SecurityPolicyService`, `SecurityRiskService`, `SessionService`, `MfaService`, `PrivacyService`, `FileSecurityService`, `ResourceAuthorizationService`.
- Integration status endpoint: `GET /api/v1/integrations/status` (`apps/api/src/integrations/integrations.controller.ts`) backed by `IntegrationStatusService` (SMS, EMAIL, PAYMENTS, STORAGE, REDIS, WHATSAPP). An `AI` capability can be added without exposing secrets.
- Global throttling is coarse (100/min/IP-ish via `ThrottlerGuard`); AI needs per-user/per-school limits and spend caps.

### 1.5 Domain modules available for AI tools

All are NestJS feature modules already registered in `AppModule`:

- **Students/guardians/teachers/staff**: `StudentsService` (CRUD, filters, export, overview, actor-scoped), `TeachersService`, `StaffModule`, `GuardiansModule`.
- **Academics/enrollments**: academic years, terms, classes, sections, subjects, class subjects, promotion; `EnrollmentsModule`.
- **Attendance**: `AttendanceService` (sessions, manual/bulk marking, policy, reports/CSV/Excel/PDF), biometric attendance, reporting analytics.
- **Assessments/grading/results**: assessments, grading engine/presets/policies, results workflow (submit/review/approve/publish/void), report cards, correction requests, imports, `PerformanceService` analytics/shares/schedules.
- **Examinations**: exam periods/sessions/attendance and analytics.
- **Timetable** (detailed in §6): `TimetableService`/`TimetableController` (`/api/v1/timetable`), `Room`, `BellSchedule`, `Period`, `TimetableEntry`, `TimetableVersion`, `TeacherAvailability`, `TeacherSubstitution`, `TemporaryScheduleChange`, `RoomBooking`; web pages at `/dashboard/academics/timetable` plus teacher/student/parent timetable views.
- **Student progress**: `StudentProgressService` (derived progress, goals, achievements, feedback, resources).
- **Admissions**: campaigns, applications, documents, decisions, offers, admission confirmation, admission letter PDF, public application flow.
- **Finance/payments**: fee categories/structures (`FeeService`), invoices/bulk billing (`FinanceService`, `BillingService`), payments (`PaymentService`), receipts, ledger (`LedgerService`), adjustments (`FinancialAdjustmentService`), refunds (`RefundService`), billing runs, statements, outstanding, reports (`FinanceDashboardService`, analytics). The finance controller mixes a legacy `FinanceService` with the newer per-domain services; AI tools should reuse the newer domain services or existing analytics rather than add new raw queries. Paystack integration (`PaymentsService`, `PaystackClient`, `PaystackWebhookController`) handles subscription payments/webhooks; no separate payment reconciliation service exists.
- **Communication/messaging**: `CommunicationService` (audience preview, communications, announcements, delivery logs/retry, direct messages, Arkesel SMS), `GuardianMessagingService` (preview/send/credits with `GuardianDeliveryService` idempotent charging), `MessageTemplateService`, `ScheduledCommunicationService`, direct `MessagesModule`, and Socket.IO `CommunicationGateway` (`sendToUser`, `broadcastToSchool`, `broadcastToPlatform`). School announcements also exist as a separate module under `notifications/` (`AnnouncementsController` at `/announcements`, `AnnouncementsService` with publish/resend/cancel and SMS-credit checks). Note: `CommunicationCampaign`, `CommunicationCampaignStep`, `CommunicationRule`, and `CommunicationApproval` exist in Prisma (`CommunicationStatus` includes approval states) but have **no service/controller implementation** in `apps/api/src`; do not assume campaign/approval workflows exist. `ScheduledCommunication` and `CommunicationIdempotencyRecord` are implemented.
- **Reporting/analytics**: `ReportsService` (definitions, execute, schedules, downloads), `AnalyticsService` (school/finance/academic/attendance/admissions/HR/library/transport/communication/documents/examinations/operations/platform analytics, data quality, snapshots), cron scheduling.
- **Search**: `SearchIndex` + `SearchService.globalSearch/advancedSearch/suggest` with role/permission filtering (`TeacherAccessService`), saved searches/history. Lexical matching only — no embeddings or vector index.
- **Workflow/outbox**: `WorkflowInstance`/`WorkflowStep`, `OutboxEvent`, domain event handlers and BullMQ processors.
- **Library, transport, health, HR, front office, inventory, procurement, electives, lesson notes, ID cards, SMS, storage, support, settings, backups**.
- **Python sidecar**: health, QR generation, attendance analytics only; requirements are `fastapi`, `uvicorn`, `pydantic`, `qrcode`, `pillow`, `pandas`, `numpy`, `matplotlib`. No OR-Tools yet.

#### 1.5.1 Verified module integration matrix

All route paths below are relative to the global `/api/v1` prefix. Except where noted, controllers use `JwtAuthGuard + RolesGuard + TenantGuard` (some with `@Roles` on every handler, some class-level) and resolve `schoolId` via `@ActiveSchool()`. `@Permissions` is currently encountered only on `HealthController`; almost every other module uses `@Roles`. No module currently has AI endpoints or services.

| Domain | Actual controllers / routes found | Actual services and models (key) | AI integration opportunity and boundary |
| --- | --- | --- | --- |
| Students & guardians | `students.controller.ts` (`/students`: POST, GET, `import/validate`, `import`, `export`, `:id`, `:id/overview`, `:id` PATCH); `lifecycle.controller.ts` (`bulk-status`, `:id/status`); `guardians.controller.ts` (`/guardians`: CRUD, `link/:studentId`, `student/:studentId`, `unlink/:studentId/:guardianId`, `link/:studentId/:guardianId`) | `StudentsService` (`findAll/findOne/getOverview/exportCsv`, scoped by `TeacherAccessService`, `getOverview` hides finance for teacher scope), `LifecycleService`, `StudentImportService` (`validate` max 1000 rows, `validateRow`), `GuardiansService`, `GuardianAccessService`; models `Student`, `Enrollment`, `Guardian`, `StudentGuardian` | Read summaries, locate student records, surface data-quality/import issues. Student creation/status/guardian linking remain existing endpoints; AI cannot delete students or bulk-change status. |
| Teachers & staff | `/teachers` (POST/GET/GET `:id`/PATCH); `/teacher-assignments` (incl. `workload`); `/teacher-tasks` (stats, teacher summary); `/teachers/:id/duties` & `work-summary`; `/teachers/:teacherId/{certifications,documents,qualifications}`; `/teacher-portal/*`; `/staff` (+ `me`, `:id`); `/hr` (departments, positions, leave, attendance, `documents`, `staff/:id/documents`, `staff/:id/profile`) | `TeachersService`, `TeacherAssignmentsService` (`getWorkload` counts assignments/sections, not periods), `TeacherDutyService` (`getWorkSummary` weighted score), `TeacherTaskService`, `StaffService`, `HrService`; models `Teacher`, `TeacherAssignment`, `TeacherDuty`, `TeacherTask`, `Staff`, `StaffDocument`, `Department`, `Position`, leave models | Read workload/task/duty summaries and draft teacher tasks only behind Phase 2 confirmation. No AI-created accounts, staff documents, certificates, or leave approvals in MVP. |
| Academics & enrollments | `/academic-years` (CRUD/current/activate), `/academic-terms`, `/classes` (+ `:id/promote`, `promote-bulk`), `/sections`, `/subjects`, `/class-subjects`, `/enrollments`, `/promotions` (`preview`, `records`, `policy`) | `AcademicYearsService`/academics services, `EnrollmentsService`, `PromotionService` (policy incl. `allowIncompleteRecords`; blockers `INCOMPLETE_RECORDS`); models `AcademicYear`, `Term`, `Class`, `Section`, `Subject`, `ClassSubject`, `Enrollment`, `StudentPromotion`, `PromotionPolicy` | Resolve school academic context and read structure. Promotion/class changes are business-critical and excluded from AI write tools. |
| Admissions | `/admissions/dashboard`; `campaigns` GET/POST/PATCH; `public/campaigns/:slug` GET and `/apply` POST (`@Public`); `applications` GET/POST, `:id`, `:id/status`, `:id/decision`, `:id/offer`, `offers/:id/accept` (`@Public`), `:id/confirm`, `:id/admission-letter`; `:id/documents` POST, `documents/:documentId` DELETE | `AdmissionsService` (`getDashboardMetrics`, campaign validation, `makeDecision`, `issueOffer`, `acceptOffer`, `confirmAdmission` transaction creating Student/Guardian/Enrollment + `ADMISSION_CONFIRMED` outbox, admission letter PDF, document storage binding); models `AdmissionCampaign`, `AdmissionApplication`, `AdmissionApplicationDocument`, `AdmissionDecision`, `AdmissionOffer`; `AdmissionInterview`, `AdmissionAssessment`, `AdmissionWaitlist` are schema-only | Read pipeline overview/summaries and draft follow-up communications; admission decisions/offers/confirmation are excluded from AI execution. Do not infer interview/assessment features that have no services. |
| Attendance | `attendance.controller.ts` (`/attendance`: sessions, records, history, settings/policy, reports summary/export, eligible-students, mark/bulk-mark/complete/lock); `/attendance/notifications` (history/summary/retry/flush-batches/templates); `/attendance/biometric` (devices/enrollments/punches/sync logs/finalize-day/retention/purge); public ADMS endpoints `/attendance/biometric/iclock/*` and punch ingest (device token auth); `/super-admin/attendance/*` monitoring | `AttendanceService` (`getReport` returns `absenceFrequency` chronic≥3, `latePatterns`, `missingAttendance`, `notClockedIn`, `biometricVsManual`, `sourceStats`; Python analytics fallback to `'unavailable'`), `AttendancePolicyService`, `AttendanceAutomationService`, `AttendanceNotificationService`, `BiometricService` (`finalizeDay`, auto-absent, idempotent/reconciled punches); models `AttendanceSession`, `StudentAttendance`, `AttendanceRecordHistory`, `BiometricDevice`, `BiometricEnrollment`, `BiometricPunch`, `BiometricSyncLog` | Read-only irregularity detection, chronic absence/late summaries, and grounded explanations using `getReport`/analytics. Marking corrections, lock/unlock, auto-absent policy changes, device/token management, and biometric ingestion are excluded. Health remarks/reasons are not sent to providers. |
| Assessments, grading, results, report cards & examinations | `/assessments` (types, assessments, `ca-compilation`, completion, workflow submit/review/approve/reject/publish, scores/bulk/import, eligible-students); `/grading` (scales, grade-points, policies/preview/effective, presets, structures); `/results` (exam-periods & sessions, `completion`, `calculate`, `publish`, `void`, import, workflow, report-cards CRUD/generate/publish/lock/pdf, transcripts, history, subject-results, corrections); `/results/performance` (overview, student, shares, report-schedule); `/public/performance/:token`; `/super-admin/grading-presets` | `AssessmentsService` (`getCompletionStatus`, `getCaCompilation`), `ScoresService`, `GradingService`, `AssessmentStructuresService`, `ResultsService` (`getCompletionStatus`, workflow, `publishResults`, `publishReportCards`, correction handling, `assertNoSessionClash`), `ResultCalculationService`, `ReportCardService` (`generateReportCards`, `preview`, PDF), `PerformanceService` (`overview`, `studentPerformance` teacher-scoped, public shares); models `Assessment*`, `StudentAssessmentScore`, `GradingScale`/`Band`/`Policy`/`Preset`, `SubjectResult`, `OverallResult`, `ReportCard*`, `ExaminationPeriod`, `ExaminationSession`, `ExaminationAttendance` | Read published/approved performance and completion/incomplete-record views; summarise results with teacher/role scope. Result calculation, approval/publish/void, exam period/session writes, report-card generation/publish and corrections are excluded from AI. **Examinations live inside results, not a separate module**; there is no seating, invigilation, exam attendance marking, or exam timetable generator, and `ExaminationAttendance` has no write path (analytics only reads it). `MarkExamAttendanceDto` is unused. |
| Timetable | `/timetable/dashboard`; `rooms` GET/POST/PATCH; `bell-schedules` GET/POST; `entries` GET/POST; `substitutions` GET/POST; `calendar` GET/POST/PATCH/DELETE. Role-limited to admins/timetable officer/academic coordinator; `entries` GET supports teacher/student portal scoping | `TimetableService` (`findAllEntries` filters incl. `versionId`, `status`; `createTimetableEntry` creates `PUBLISHED` entries after allocation/assignment and overlap checks; `checkConflicts` teacher/class/room only; substitutions PENDING; calendar/metrics); `TeacherAccessService`; teacher/student/parent portal timetable routes; models `Room`, `BellSchedule`, `Period`, `TimetableVersion`, `TimetableEntry`, `TeacherSubstitution`, `AcademicCalendar`; `TeacherAvailability`, `TemporaryScheduleChange`, `RoomBooking` schema-only; `CreateTimetableVersionDto` unused | Phase 4 CP-SAT optimize/solve/explain, draft versions, human validation/edit/publish. Must not auto-publish/overwrite or assume availability/booking/version APIs exist. Existing entries can have `versionId = null` and are inserted as `PUBLISHED`; lifecycle design must preserve/ migrate this behavior deliberately. |
| Finance & payments | `/finance` (dashboard, fee-categories/structures, invoices, `billing/bulk`, `billing-runs`, payments record/list, receipts, refunds, adjustments, ledger, student statement, outstanding, reports summary/collections); `/subscriptions/payments` (gateway, initiate, `:reference/verify`, list payments/invoices/detail); public `/webhooks/paystack`; `/subscriptions` (plans/subscription/upgrade/downgrade/cancel/usage/invoices) | Controller mixes legacy `FinanceService` (duplicate invoice/payment/category methods) with `FeeService`, `BillingService`, `PaymentService`, `LedgerService`, `FinancialAdjustmentService`, `RefundService`, `FinanceDashboardService`; `PaymentsService`/`PaystackClient` (webhook HMAC via `PaymentWebhookEvent` idempotency, subscription payment verification/credit); models `FeeCategory`, `FeeStructure`, `Invoice`/`Item`, `Payment`/`Allocation`, `Receipt`, `LedgerEntry`, `FinancialAdjustment`, `Refund`, `BillingRun`, `PlatformInvoice`/`Payment`/`WebhookEvent`/`SubscriptionCredit` | Read outstanding balances/finance summaries for finance roles via newer domain services/analytics; no invoices/payments/refunds/adjustments/fee changes from AI. No dedicated reconciliation service exists. |
| Communication, direct messages, SMS & announcements | `/communications` (dashboard, templates, communications, announcements, audience-preview, delivery-logs/retry, `guardians/audience`, `guardians` preview/send/list/get/retry, `send-direct`) `@RequiredFeature('messaging')`; `/messages` (`capabilities`, `group-options`, conversations, recipients, send attachments) `@RequiredFeature('messaging')`; `/announcements` (CRUD/publish/resend/cancel); school `/school/sms` (identity, usage, messages, packages, balance, transactions, purchases); platform `/super-admin/sms...`, `/super-admin/sms-packages...`, `/super-admin/sms-credits...`; webhook `/webhooks/arkesel` (`@Public`) | `CommunicationService` (audience preview, create/send, direct message restrictions, Arkesel), `GuardianMessagingService` (`preview`/`send`, `assertSmsCredits`), `GuardianDeliveryService` (delivery + `chargeOnce`), `AnnouncementsService` (separate announcements surface with publish/resend/cancel and SMS-credit checks), `ScheduledCommunicationService`, `MessageTemplateService`, `MessagesService` (`MAX_PARTICIPANTS=25`, 3 attachments max/2 MB each/5 MB total, asset-bound), `SmsService` (`chargeSmsDelivery`/`chargeSmsCredits`, atomic balance decrement, packages/purchases), `SchoolSmsIdentityService`, `SmsGatewaySettingsService`, `ArkeselSmsProvider`; models `Communication*`, `GuardianMessage*`, `Notification*`, `Announcement*`, `Conversation`/`Message`/`MessageAttachment`, `SmsPackage`, `SmsCreditPurchase`, `SmsGatewaySettings`, `CommunicationUsage`; `CommunicationCampaign*`, `CommunicationRule`, `CommunicationApproval` schema-only | Draft parent/guardian communications and audience/SMS-cost previews using existing services, with confirmation before send/create; SMS credits re-checked at execution. Direct-message sending and SMS gateway/credit changes excluded. Campaign/approval tables must not be treated as working features. |
| Reporting, analytics & search | `/reporting` (definitions CRUD/execute/delete, datasets/fields, executions/download, schedules, analytics overview/finance/academic/attendance/admissions/hr/library/transport/communication/documents/examinations/operations/platform, data-quality); `/search` (global, suggestions, recent, saved, commands, quick-actions, advanced, reindex, `platform` `@Roles('SUPER_ADMIN')` only) | `ReportsService` (`executeReport` enqueues `reports` queue, `downloadExecution` checks expiry/completion; `report-utils` dataset delegate allowlist + `MAX_EXPORT_ROWS=5000`; exports PDF/Excel/CSV/JSON), `AnalyticsService` (all per-domain methods + `getDataQualityMetrics`), `ReportingCronService`, `ReportProcessor`; `SearchService` (lexical `SearchIndex` queries with role/teacher/announcement/conversation filters; `getCommands`/`getQuickActions`, `indexEntity`/`removeEntity`, `reindexSchool`), `IndexingService`, `SearchEventHandler`; `DataIntegrityService.runFullIntegrityCheck` | Read-only summary/report tools with role checks, caps and audit. Report execution/downloads need special care (async queue, export permissions, no external URL sharing by AI). Search tools reuse permission-filtered `SearchService`; no embedding/vector search exists. `SearchIndexingHandler` is present but not registered as a provider; `IndexingService.indexDocument` lacks a `DRIVER` branch. |
| School administration & settings | `/schools` (`SUPER_ADMIN` only: create/list/get/status), `/schools/me` (profile/settings + legacy simple CRUD for teachers/students/staff/classes/subjects/attendance/notices/activities), `/school-profile` (profile/appearance), `/schools/dashboard` (metrics/activity), `/schools/search`, `/memberships` (list/status/roles), `/settings` (`effective`, `features`, `localization`, `:key` get/put, `platform/:key` `SUPER_ADMIN`, `numbering/rules`, numbering update) | `SchoolsService`, `SchoolProfileController`, `MembershipsController`, school dashboard service, `SettingsService`, feature flags/overrides; models `School`, `SchoolMembership`, `SchoolSetting`, `PlatformSetting`, `Role`, `Permission`, `RolePermission`, `UserRole`, `NumberingRule` | Resolve school identity/locale/timezone/term/feature context for AI policy and prompts (read-only). School settings, memberships, role changes, branding updates and numbering rules remain non-AI paths. |
| HR, health, front office, library, transport, inventory, procurement, lesson notes, electives, progress, ID cards, support, backups | Verified controllers: `/hr`; `/health` (JWT+Tenant+Roles+Permissions, roles `SCHOOL_ADMIN`/`NURSE`/`MEDICAL_OFFICER`, `health.*` perms incl. break-glass); `/front-office` (receptionist/admin/principal); `/library` (librarian/admin, portal own-scope); `/transport` (admins/officers/driver own-scope; vehicle/driver doc upload/delete); `/inventory`, `/procurement`; `/lesson-notes` (teacher submit, admin/coordinator approve/reject); `/electives` (student submit, admin review); `/student-progress` (teacher/admin scoped), `/student/*`, `/parent/*`; `/id-cards` + public `/public/id-cards/verify/:token`; `/school/support/tickets`, `/super-admin/tickets`; `/school-backups`, `/super-admin/school-backups` | Respective services (`HrService`, `HealthService`, `FrontOfficeService`, `LibraryService`, `TransportService`, `InventoryService`, `ProcurementService`, `LessonNotesService`, `ElectivesService`, `StudentProgressService`, `StudentPortalService`, `ParentPortalService`, `IdCardsService`, support ticket services, `BackupsService`); all write paths audit with `AuditService.log` in module-specific modules | Phase 5 candidates only for most: progress/attendance summaries, library/transport dashboards, elective/lesson-note drafting maybe. Health data and documents, ID-card private data, backups, tickets, and inventory/procurement mutations are excluded from MVP AI tools. Portal access must use `StudentAccessService`/`GuardianAccessService`. |
| Documents, storage & generated files | `/storage` (`uploads/init`, `uploads/:assetId/complete`, `assets/:assetId` get/download-url/replace/update/delete; local provider `local/upload` and signed `local/object`); document routes under `/hr/documents`, `/teachers/:teacherId/documents`, `/health/documents`, `/admissions/.../documents`, `/transport/vehicles|drivers/.../documents`, `/messages` attachments; generated PDFs via report/result/admission/id-card/finance/portal endpoints; `/school-backups`; `/super-admin/school-backups` | `StorageService` (`bindAsset`, `retireIfUnreferenced`, `resolveManyForResponse`, `readAssetBufferForServer`, capability resolution, reference checks), `StorageAssetUrlInterceptor` (global), `PdfService` (`renderReportCardPdf`, `renderTranscriptPdf`, `renderIdCardsPdf`, `renderAttendanceReportPdf`, `renderPerformanceSummaryPdf`, `renderAdmissionLetterPdf`, `renderTabularReportPdf`, `renderReceiptPdf`), storage policy by purpose; models `FileAsset`, `FileAssetVariant`, `StaffDocument`, `HealthDocument`, etc. | No AI document ingestion/Q&A/attachments in MVP; Phase 5 RAG only after R2 verification, using `StorageService` authorization and tenant-filtered retrieval. Never pass private asset URLs or file bytes to providers in MVP. |
| Background/event infrastructure | BullMQ queues `notifications`, `reports`, `outbox`, `performance-reports`, `school-backups`; global `WorkflowModule`/outbox processor; `/operations` workflow endpoints (admin/super admin); `/integrations/status` | `OutboxService`, `OutboxProcessor`, `EventDispatcherService` handlers (admission confirmed, student promoted/lifecycle, teacher created, result published, staff lifecycle), `WorkflowService`; `IntegrationStatusService` (SMS, EMAIL, PAYMENTS, STORAGE, REDIS, WHATSAPP) | Confirmed AI proposals can enqueue existing domain work/outbox after validation, but AI runs/proposals need their own state/idempotency. Add AI capability to `IntegrationStatusService`; no AI system should execute unconfirmed domain events. |

### 1.6 Frontend

- `apps/web/src/lib/api/client.ts` exposes `apiFetch`, adding `Authorization`, `x-school-id`, `x-support-grant-id`, and handling 401/session cleanup.
- `AuthenticatedLayout` (`components/layout/authenticated-layout.tsx`) renders sidebar, top bar, `CommandPalette`, `GlobalFeedback`; plus `useRealtime` hooks.
- `(platform)/layout.tsx` guards the platform console to platform roles and hosts `/super-admin/*` pages (announcements, audit, backups, billing, dashboard, departments, dev-mode, launch-readiness, maintenance, monitoring, operations, payments, plans, schools, security, settings, sms, sms-credits, sms-packages, subscriptions, support-access, tickets, users, etc.).
- No assistant components, AI state, or AI API client exist.

### 1.7 Gaps identified for Phase 8

1. No central AI gateway, provider adapters, credentials vault for AI, policy, quotas, metering, or audit table for AI runs.
2. No default-deny AI entitlement model or token/cost quotas; existing `checkFeature` defaults to allowed when a key is missing.
3. No tool registry, action proposal/confirmation workflow, or safe mutation path for AI.
4. No AI permission names or role matrix entries; `PermissionsGuard` is barely adopted.
5. No conversation/message storage, retention, or feedback mechanism.
6. No timetable version lifecycle endpoints, approval/publish workflow, or CP-SAT solver.
7. Timetable inputs are incomplete for optimization: `ClassSubject` has no weekly period demand, no explicit per-teacher workload limits or solver policy, `TeacherAvailability` exists in schema but is not referenced by `TimetableService`/controller or `checkConflicts`, and room type/capacity/facilities are not part of conflict checks. `checkConflicts` only detects teacher/class/room double-booking.
8. `TimetableVersion` model and `CreateTimetableVersionDto` exist but there are no controller/service routes for creating/listing/publishing/archiving versions. Its unique constraint `(schoolId, academicYearId, termId, versionNumber)` is ineffective when `termId` is null in PostgreSQL (NULL values do not conflict) — needs handling before relying on it.
9. No knowledge ingestion/embedding capability; document Q&A would need explicit scope and permission-aware retrieval. Do not add global RAG by default.
10. `IntegrationStatusService` has no AI status; `PlatformSetting` JSON is suitable for policy defaults but not for encrypted credentials.
11. No `pgvector`/vector index is present in the Prisma schema; semantic retrieval would require an explicit migration/extension decision.
12. Several Prisma structures are schema-only (`CommunicationCampaign`, `CommunicationCampaignStep`, `CommunicationRule`, `CommunicationApproval`); `TimetableVersion` has a model and DTO but no routes. AI planning must not treat these as working features. `AnnouncementsService` (under `notifications/`) and `CommunicationService.createAnnouncement` are separate surfaces.
13. Workflow/outbox infrastructure (`WorkflowService`, `OutboxService`/`OutboxProcessor`, domain event handlers, BullMQ queues `notifications`, `reports`, `outbox`, `performance-reports`, `school-backups`) exists and can carry post-confirmation async work, but AI actions still need their own proposal/idempotency state.
14. **No dedicated "incomplete records" or risk engine exists.** Requests such as "find students with incomplete records" or "attendance irregularities" must be mapped to real signals: `AnalyticsService.getDataQualityMetrics` (`studentsWithoutEnrollment`, `studentsWithoutGuardian`, `incompleteStaffRecords`, `missingAssessmentScores`, `unbalancedInvoices`, `expiredDocuments`), `StudentImportService.validateRow`, `AssessmentsService.getCompletionStatus`/`getCaCompilation`, `ResultsService.getCompletionStatus`, `ReportCard.isIncomplete`, `AttendanceService.getReport` (`absenceFrequency` chronic ≥3, `latePatterns`, `missingAttendance`, `notClockedIn`, `biometricVsManual`), `PerformanceService` (`needsSupport`), and `StudentProgressService` deterministic indicators. Do not invent a risk score. `DataIntegrityService.runFullIntegrityCheck()` covers DB integrity issues.
15. **Examinations are part of `/results`**, not a standalone module: `ExaminationPeriod`/`ExaminationSession` CRUD + `assertNoSessionClash`; `ExaminationAttendance` has **no write path** and `MarkExamAttendanceDto` is unused; no seating plan, invigilation assignment, exam attendance marking or exam timetable generation exists. Examination analytics only aggregates existing rows.
16. **Timetable write model is immediate-publish:** `TimetableService.createTimetableEntry` inserts entries with `status = PUBLISHED`, no update/delete route exists, and existing entries may have `versionId = null`. `TimetableVersion`, `TeacherAvailability`, `TemporaryScheduleChange`, and `RoomBooking` are schema-only (the `CreateTimetableVersionDto` is unused). Introducing draft versions and CP-SAT requires deliberate handling of pre-existing published entries and null `versionId`, plus new lifecycle/manual-edit APIs. `checkConflicts(teacher/class/room)` only compares overlapping `Period`/time ranges; it ignores availability, breaks, capacity, room type/status, and workload limits.
17. **Search/analytics caveats:** `SearchService` is lexical only (`SearchIndex` ILIKE/contains) with manual role/teacher/announcement/conversation filtering; `SearchIndexingHandler` is not registered in `SearchModule` providers; `IndexingService.indexDocument` has no `DRIVER` branch. `ReportExecution.fileUrl` and generated PDFs use local/derived outputs and generated report exports are limited to `MAX_EXPORT_ROWS = 5000`; `PdfService` centralizes PDF rendering and resolves R2 assets server-side.
18. **Duplicate finance logic:** `/finance` mixes legacy `FinanceService` methods with newer per-domain `FeeService`, `BillingService`, `PaymentService`, `LedgerService`, `FinancialAdjustmentService`, `RefundService`, and `FinanceDashboardService`. New AI read tools must call the newer services/analytics, never copy SQL; any future write integration must target the specific owning service. Paystack webhook verification is idempotent via `PaymentWebhookEvent`; there is no dedicated reconciliation service.
19. **Guards/permissions reality:** `PermissionsGuard` with `@Permissions('health.*')` is applied only on `HealthController`; `EntitlementGuard`/`@RequiredFeature('messaging')` only on `/communications` and `/messages`; most endpoints rely on `@Roles`. `HealthController` excludes parents/guardians; portal controllers are role-gated (`STUDENT`, `PARENT`) and use `StudentAccessService`/`GuardianAccessService`; `TenantGuard` enforces school membership/active membership and approved support access. No global `PermissionsGuard` exists, so AI routes must add explicit permission + role/entitlement checks rather than assume existing guards cover them.
20. **Document/asset scope:** documents are stored under `StaffDocument`, `HealthDocument`, `AdmissionApplicationDocument`, `VehicleDocument`, `DriverDocument`, `MessageAttachment`, `TeacherTask`, and file assets; there are no HR/health document delete endpoints observed, while admissions/transport documents expose delete (with asset retirement), teacher documents expose delete, and message attachments are bound via Storage. Report execution files and `SchoolBackup.filename` remain derived/local outputs outside the R2 asset lifecycle (`SchoolBackup.fileAssetId` now stores completed backup archives through the storage module with legacy filename fallback), and need an explicit scope decision before any AI file tool is considered.

---

## 2. Architecture Principles

1. **One central AI gateway.** All model calls go through `AiModule` → `AiGatewayService`. No controller, cron job, or domain module calls a provider SDK directly.
2. **AI never touches business data directly.** Models choose only from a server-defined, schema-validated tool registry. Tool handlers call existing domain services (or thin wrappers) with the authenticated actor and tenant context; no raw SQL, no arbitrary Prisma filters, no dynamic table/column selection from model output.
3. **Tenant and actor context are server-owned.** `schoolId`, `userId`, roles, membership, support-grant status, and conversation ownership are resolved from the authenticated request. Model output, request bodies, and tool arguments cannot override `schoolId` or act as another user.
4. **Read-only by default; mutations require explicit human confirmation.** AI may read permitted data and draft content. Any write/publish/send action is stored as a proposal bound to school, user, conversation, tool, arguments hash, expiry, and is executed only by an explicit authenticated confirmation endpoint after fresh authorization. The model never holds a token that authorizes execution.
5. **Existing services own business rules.** AI flows reuse `CommunicationService`/`GuardianMessagingService` (audience + SMS credits), `ReportsService`, `PerformanceService`, `SearchService`, `TimetableService`, etc. No reimplementation of grading, fee, messaging, or scheduling rules inside prompts or tools.
6. **Default-deny entitlements.** Every AI task requires an explicit enabled feature (`AI_ASSISTANT`, `AI_MESSAGE_DRAFTS`, `AI_TIMETABLE_OPTIMIZER`, etc.), explicit permissions, and remaining quota. No provider call happens if any check fails.
7. **Cost and abuse controls before provider calls.** Quotas, token/context/output caps, tool-round caps, timeouts, concurrency limits, and kill switch. Reserve budget, then reconcile provider-reported usage.
8. **Secrets are write-only.** Provider API keys are sealed with AES-256-GCM in a dedicated vault, never returned by any API, never sent to the browser, never logged, and never written into prompts/tool results.
9. **Ground answers in tool results.** The assistant must clearly say when data is unavailable; it must not invent figures, records, or schedules. Tool outputs are cited/surfaced in UI where practical.
10. **Everything is auditable.** Requests, tool invocations, proposals, confirmations, provider/model, tokens, cost, latency, failures, admin configuration changes, and solver runs are audited and/or recorded in AI-specific tables with retention controls.
11. **Fail closed and degrade gracefully.** Local/dev uses a deterministic mock provider; production fails with a clear `SERVICE_UNCONFIGURED` condition if no usable provider/route exists. Provider outages never block core school operations.
12. **Phase gates.** Each implementation phase below ships with tests and security review before the next begins.

---

## 3. Target Backend Architecture

### 3.1 Module layout (proposed)

```text
apps/api/src/ai/
  ai.module.ts
  ai.controller.ts                    # school endpoints: /api/v1/ai/*
  ai-admin.controller.ts              # platform endpoints: /api/v1/super-admin/ai/*
  configuration/
    ai-config.service.ts              # platform + school runtime config, cache, versioning
    ai-credential.service.ts          # seal/open keys, last4, rotation, test
  providers/
    ai-provider.interface.ts          # normalized request/response/tool/usage types
    openai-compatible.adapter.ts      # OpenAI, Azure/OpenAI-compatible, DeepSeek, Groq, Ollama/vLLM
    anthropic.adapter.ts
    google-gemini.adapter.ts
    mock.adapter.ts                   # dev/tests only
    provider-registry.service.ts
  gateway/
    ai-gateway.service.ts             # turn orchestration, tool loop, streaming, cancellation
    ai-context.service.ts             # school locale/timezone/year/term + user scope summary
    ai-policy.service.ts              # permissions, feature, data classification, task caps
    ai-entitlement.service.ts         # default-deny plan/flag/quota resolution
    ai-usage.service.ts               # reserve/reconcile/rollup cost & tokens
    ai-rate-limit.service.ts          # Redis sliding window + concurrency
  tools/
    ai-tool.registry.ts
    ai-tool.types.ts
    ai-confirmation.service.ts
    school-overview.tools.ts
    student.tools.ts
    attendance.tools.ts
    finance.tools.ts
    results.tools.ts
    timetable.tools.ts
    admissions.tools.ts
    communication.tools.ts
    reporting.tools.ts
    search.tools.ts
  conversations/
    ai-conversations.service.ts
    ai-messages.service.ts
  timetable/
    timetable-optimizer.service.ts    # calls Python solver, validates, stores draft/job
    timetable-validator.service.ts    # deterministic hard-constraint validation
  audit/
    ai-audit.service.ts               # wraps AuditService + security signals
  dto/
  prompts/
    system-prompts.ts                 # versioned, reviewed; not user-editable free text initially
```

**Dependency direction:** `AiModule` imports the domain modules whose exported services its tools use (one-way dependency). Domain modules do not import `AiModule`; they should not need to know AI exists. If a tool needs data a module does not export today, add an explicit export — do not duplicate queries.

### 3.2 Request lifecycle

```text
Browser/API client
  -> POST /api/v1/ai/conversations/:id/messages
     guards: JwtAuthGuard, TenantGuard, RolesGuard, PermissionsGuard, EntitlementGuard
     @Roles(...) + @Permissions('school.ai.use')
  -> AiController
  -> AiGatewayService.runTurn(ctx, input)
       1. Validate DTO, message length, conversation ownership (schoolId + userId)
       2. AiPolicyService: role/permission, feature flag, data policy, allowed tasks/tools
       3. AiEntitlementService: default-deny feature + monthly limits + school status
       4. AiRateLimitService: per-user/school rate + concurrency (Redis)
       5. AiUsageService.reserve(): estimate max cost/tokens against budget (Postgres rollup + Redis)
       6. Build context: compact school/user scope (no secrets); persisted message history summary
       7. Load allowed tools for this actor/role (server registry); strict JSON schemas
       8. Call provider adapter with timeout
       9. If model requests tool: validate args -> re-check tool permission -> execute against
          existing service with server actor/school -> cap result -> append tool message -> repeat
          (max 8 tool rounds / configurable cap)
      10. If model requests a write-risk tool: DO NOT execute; create AiActionProposal and
          return a "needs confirmation" result to the model/UI
      11. Stream or return final message; persist redacted trace; reconcile actual usage/cost
      12. Audit run summary, tool calls, policy denials
```

### 3.3 Provider adapters

- Interface normalizes: messages (system/user/assistant/tool), tool definitions (JSON Schema), tool call payloads, streaming chunks, finish reason, token usage, provider request ID.
- Adapters are the only place provider SDK/HTTP specifics live. Initial candidates: OpenAI-compatible (also covers many hosted/self-hosted gateways), Anthropic, Google Gemini. Adding a provider requires only a new adapter + model config; no gateway/tool changes.
- Per-call controls: connect/read timeout (default 30s, configurable), max output tokens, temperature defaults per task, single retry only on idempotent pre-stream 429/5xx with jitter and `Retry-After` respect, circuit breaker per provider config, no automatic retry after stream starts.
- Local development/testing: `MockAiProvider` returns deterministic tool calls/text with zero network access.
- Credentials resolution order: enabled DB provider config (encrypted) → optional bootstrap env values (comma/newline-free single provider) → no provider. DB wins. No provider key is ever read from client requests.
- Cost calculation: model pricing stored in integer micro-units of a configured billing currency (no floating point), `costMicros = ceil(inputTokens * inputPriceMicrosPerM / 1_000_000) + ceil(outputTokens * outputPriceMicrosPerM / 1_000_000)`. Actual provider usage is authoritative; estimates are used only for reservations when provider usage is absent (mark `estimated=true`).
- Credentials: `ai-credential.service.ts` uses AES-256-GCM with a dedicated key (`AI_CREDENTIALS_KEY`, or HKDF/domain-separated derivation from `SETTINGS_ENCRYPTION_KEY`/`JWT_SECRET` with a distinct context string, unlike SMS's derivation) and stores `keyVersion` for rotation. If no key material exists, saving credentials fails closed. `GET` endpoints only expose `last4`, `keyVersion`, `configured`, `lastTestedAt`, `lastTestStatus`, latency, and model availability.

### 3.4 Policy, entitlement, and quota model

- **AI features** (explicit, default-deny):
  - `AI_ASSISTANT` — school assistant chat (read tools + drafts).
  - `AI_MESSAGE_DRAFTS` — communication drafting/proposals.
  - `AI_TIMETABLE_OPTIMIZER` — CP-SAT solve/explain workflow.
  - Future: `AI_KNOWLEDGE` (document Q&A), `AI_REPORT_NARRATION`, `AI_STUDENT_INSIGHTS`.
- **Permission names**:
  - School: `school.ai.use`, `school.ai.timetable.optimize`, `school.ai.settings.manage` (for school-level AI preferences/acknowledgement).
  - Platform: `platform.ai.read` (overview/usage/audit; operations/support read roles), `platform.ai.manage` (provider/models/routes/school overrides; `PLATFORM_SUPER_ADMIN` only, optionally operations for non-secret switches), `platform.ai.credentials` (super admin only). Explicit status test operations audited.
- **Role defaults (proposal for approval)**: `SCHOOL_ADMIN`, `PRINCIPAL`, `ACADEMIC_COORDINATOR`, `TEACHER`, `ACCOUNTANT`, `HR_OFFICER`, `TIMETABLE_OFFICER`, `ADMISSIONS_OFFICER`, `LIBRARIAN`, `TRANSPORT_MANAGER` get `school.ai.use`; `STUDENT`/`GUARDIAN`/`RECEPTIONIST`/`NURSE` do not in MVP (health/nurse tools are out of scope; student/guardian assistant deferred with own-scope verification). Each tool additionally requires its domain permission/role and applies teacher assignment scoping where applicable.
- **Plan features**: keep in `SubscriptionPlan.features` under explicit keys, e.g.
  ```json
  {
    "AI_ASSISTANT": true,
    "AI_MESSAGE_DRAFTS": true,
    "AI_TIMETABLE_OPTIMIZER": false,
    "ai": {
      "monthlyRequests": 500,
      "monthlyInputTokens": 2000000,
      "monthlyOutputTokens": 300000,
      "monthlyCostMicros": 5000000,
      "maxInputChars": 12000,
      "maxOutputTokens": 1500,
      "maxToolRounds": 6,
      "allowStreaming": true
    }
  }
  ```
  Missing AI keys mean **disabled** (dedicated `AiEntitlementService`, not `SubscriptionsService.checkFeature`'s permissive default). `FeatureFlagOverride` for AI feature names can enable/disable per school; limits come from plan `features.ai`, overridable per school via `AiSchoolConfig` (audited).
- **Quota ledger**: `AiUsageRecord` rows are the source of truth; `AiUsagePeriod` rollup (schoolId + periodStart unique) enables efficient checks and atomic increments. Reservation in Redis for in-flight requests to prevent concurrent overspend, reconciled to Postgres after each call. On limit exceeded: HTTP 403 `AI_QUOTA_EXCEEDED` with reset date (or configurable soft-overage after approval; default hard cap). Platform super admin actions and status checks are not billable.
- **School-level controls**: school admin can disable assistant for their school, set a lower monthly cap, set retention preference, and acknowledge data-processing notice — stored in `AiSchoolConfig` (or `SchoolSetting` if kept simple; dedicated table preferred for limits). AI never runs without acknowledgement in production (configurable).

### 3.5 Tool registry and safety rules

Every tool definition includes:
- `name` (stable, server-owned, no dynamic names), `description`, `inputSchema` (JSON Schema/class-validator), `requiredPermissions`/allowed roles, `risk` (`READ`, `DRAFT`, `WRITE`, `HIGH_RISK`), `dataClassification` (PUBLIC/INTERNAL/CONFIDENTIAL/RESTRICTED), `maxResultRows`/`maxResultBytes`, `timeoutMs`, `handler`.
- **Argument rules:** strict schemas with `additionalProperties: false`; arguments named `schoolId`, `actorId`, `userId` are rejected or stripped and always injected from request context; IDs validated as UUID/strings and resolved within the school; dates/enums validated; pagination hard-capped; no SQL, raw filters, regex, or unbounded loops.
- **Execution rules:** tool handler runs after a fresh authorization check; calls existing services with `schoolId` and actor; teacher-scoped data uses `TeacherAccessService` or service-level actor checks; results are truncated with explicit truncation notice; errors return safe structured messages (no stack traces, SQL, file paths, or secrets to model/user).
- **Prompt-injection boundary:** tool outputs and retrieved records are untrusted data. They are inserted in clearly delimited tool-result messages, never concatenated into system instructions. The model cannot add tools, disable policy, change roles, or call confirmation endpoints. Tool execution decisions are validated against the registry, not inferred from natural language.
- **Max loop:** default 6–8 tool rounds and a per-turn wall-clock/token budget; repeated identical tool calls are rejected; abort on user disconnect/cancel.

**Initial read-only tools (reusing existing services):**

| Tool | Backing service (existing) | Notes / required scope |
| --- | --- | --- |
| `search_school_records` | `SearchService.globalSearch/advancedSearch` | Already filters by role/permission and teacher access; cap query/results. |
| `search_school_commands` / `get_quick_actions` | `SearchService.getCommands`, `getQuickActions` | Role-filtered navigation/action hints; link only to actual routes. |
| `get_feature_help` | Server-owned help/feature registry (new static metadata keyed to actual modules/routes) | Explains only features that exist and the current user can access. Do not let model invent UI steps; no RAG needed for MVP. |
| `get_school_overview` | `AnalyticsService.getSchoolOverview`, `getDataQualityMetrics` | Role-gated; limit to school scope. |
| `get_school_structure` | academics services (`AcademicYears`, `Terms`, `Classes`, `Sections`, `Subjects`) | Read-only academic context; teacher-scoped where relevant. |
| `get_student_summary` | `StudentsService.findOne/getOverview`, `StudentProgressService.getProgress` | Enforce `TeacherAccessService.assertStudentAccess`/role; teacher `getOverview` hides finance; exclude health/documents in MVP. |
| `get_data_quality_issues` | `AnalyticsService.getDataQualityMetrics`, `DataIntegrityService.runFullIntegrityCheck` | Admin/principal roles; return counts and capped issue lists; do not expose raw cross-domain rows unnecessarily. |
| `get_attendance_irregularities` | `AttendanceService.getReport` (`absenceFrequency`, `latePatterns`, `missingAttendance`, `notClockedIn`, `sourceStats`), `AnalyticsService.getAttendanceAnalytics` | Role/teacher scope; aggregate or capped rows; no health remarks. |
| `get_results_overview` | `PerformanceService.overview`, `studentPerformance`, `AnalyticsService.getAcademicAnalytics` | Use actor-aware `PerformanceService.overview`; respect `TeacherAccessService`; no raw scores beyond permitted views. |
| `get_assessment_and_result_completion` | `AssessmentsService.getCompletionStatus`/`getCaCompilation`, `ResultsService.getCompletionStatus` | Admin/coordinator/assigned teacher; incomplete-record signal for reports/triage. |
| `get_finance_summary` | `AnalyticsService.getFinanceAnalytics`, `FinanceDashboardService.getFinancialReport`, `FinanceService.getOutstandingBalances` (existing `/finance/outstanding`) | Finance roles only; prefer newer analytics/domain services; never expose bank/account details. |
| `get_timetable` | `TimetableService.findAllEntries` (respects teacher/student/version/status filters), room/bell-schedule reads | Read-only; teacher/student/parent portal scoping per existing services. |
| `get_teacher_workload` | `TeacherAssignmentsService.getWorkload`, `TeacherDutyService.getWorkSummary`, `TeacherTaskService.getStats` | Admin/principal/HR or own-teacher scope; counts are assignments/sections and tasks, **not** period workload. |
| `get_exam_schedule` | `ResultsService.findAllExamPeriods`, `findExamSessions` | Admin/coordinator/principal; read-only; no exam attendance write path exists. |
| `get_admissions_overview` | `AnalyticsService.getAdmissionsAnalytics`, `AdmissionsService.getDashboardMetrics` | Admissions roles/admin only; aggregate or application-level as permitted. |
| `get_library_overview` | `AnalyticsService.getLibraryAnalytics`, `LibraryService` dashboard | Library/admin roles. |
| `get_transport_overview` | `AnalyticsService.getTransportAnalytics`, `TransportService` dashboard | Transport/admin roles; no driver/vehicle private documents. |
| `preview_guardian_audience` | `GuardianMessagingService.preview` / `CommunicationService.previewAudience` | Returns counts/cost preview; no sending. |
| `list_report_definitions` / `run_report` | `ReportsService.findAllDefinitions/executeReport` | Use existing report permission checks; queue execution; cap rows/exports; downloads remain separately authorized. |
| `summarise_report_execution` | `ReportsService.getExecutions`/`downloadExecution` only where caller owns permission | Reads completed output; no external URL sharing by AI. |

**Draft/proposal tools (execute only after confirmation):**

| Tool | Execution service | Confirmation requirements |
| --- | --- | --- |
| `draft_announcement` / `create_announcement` | `AnnouncementsService` (`/announcements`) or `CommunicationService.createAnnouncement` depending on the chosen surface | Create proposal with title/body/audience; UI confirm; role check; audience resolution; SMS-credit checks if applicable; audit. Must not mix the two announcement systems. |
| `draft_guardian_message` / `send_guardian_message` | `GuardianMessagingService.preview` then `.send` | Proposal shows audience count, channels, SMS credits required; confirmation re-runs preview + credit check; execution is server-side call; idempotency key. |
| `draft_teacher_task` (optional Phase 2) | `TeacherTaskService.create` | Only if scope approved; confirmation; role check and audit. |
| Future `draft_exam_period` / `draft_exam_session` (explicit approval required) | `ResultsService.createExamPeriod`/`createExamSession` | Would use existing association and `assertNoSessionClash` validation; no publish/automatic scheduling. Deferred by default. |

**Deliberately excluded from AI tools (initially):** arbitrary SQL/Prisma, raw exports to external URLs, user/role/permission management, credential settings, fee structure/invoice/payment/refund mutations, results approval/publish/void, student deletion, bulk imports, health records, file/document downloads, timetable publish, and any "send to all" action without a preview/confirmation.

### 3.6 Confirmation / proposal workflow

1. Model calls a `WRITE`-risk tool. Gateway does **not** call the service; it validates args, re-runs policy, resolves previews (e.g., audience counts, cost), and persists `AiActionProposal` with `status=PROPOSED`, `argsHash`, `idempotencyKey`, `expiresAt` (default 15 min), `userId`, `schoolId`, `conversationId`, `toolName`.
2. Response/UI shows a proposal card: exact payload summary, affected counts, SMS credit cost (if any), and Confirm/Cancel. The card only contains the proposal ID, never an execution token in model text.
3. `POST /api/v1/ai/action-proposals/:id/confirm` requires authenticated membership, ownership of the proposal, matching `schoolId`, `status=PROPOSED`, unexpired TTL, and current authorization (feature + permission + role) re-evaluated. Args are loaded server-side from DB and hash-checked — the client cannot alter arguments.
4. Execute in a DB transaction where the underlying service supports it, with `idempotencyKey` and a `status` guard (`PROPOSED → EXECUTING → EXECUTED/FAILED`, or `REJECTED/EXPIRED`). On replay/duplicate click, return the stored result; never execute twice.
5. High-risk future actions (e.g., bulk send above threshold, publishing) also require step-up MFA and optionally a second approver; initially only low/medium drafts are enabled. The existing `StepUpGuard` is not currently wired/fixed (missing `lastMfaAt`), so Phase 2 must first fix it or implement equivalent recent-MFA verification using `MfaService` + session timestamps; do not claim step-up protection until tested.
6. All transitions are audited (`AI_ACTION_PROPOSED`, `AI_ACTION_CONFIRMED`, `AI_ACTION_REJECTED`, `AI_ACTION_EXECUTED`, `AI_ACTION_FAILED`).

### 3.7 Streaming and conversation API

- Non-streaming JSON for MVP; streaming via `POST /api/v1/ai/conversations/:id/messages` with `stream: true` returning `text/event-stream` (`token`, `tool_start`, `tool_result` with redacted summary, `action_proposal`, `done`, `error`) parsed by `fetch` + `ReadableStream` (works with `Authorization` header; `EventSource` cannot send headers). Socket.IO is not required; if used later, it must join the verified `school:${schoolId}` room and re-check membership per event.
- Persistence: conversations/messages per school + user; history sent to provider is reconstructed server-side with role/tool structure and token-budget truncation/summarization; sensitive tool payloads are summarized/redacted; retention job purges old conversations and tool traces per platform policy.
- Cancel/stop: client abort closes provider stream; gateway records `CANCELLED` and reconciles any provider usage reported.
- Input attachments for chat (documents/images) are **out of MVP**; if added, reuse `StorageService` asset authorization, restrict MIME/size, never pass raw private URLs to providers, and treat extracted text as untrusted.

---

## 4. Data Model Changes (proposed Prisma migration)

All IDs `String @id @default(uuid())`, snake_case `@map`, `createdAt/updatedAt` standard, school-scoped rows always carry `schoolId` + indexes. Do not store provider plaintext keys.

### 4.1 Platform/provider configuration

- **`AiProviderConfig`** (`ai_provider_configs`)
  - `id`, `provider` (enum/string: `OPENAI`, `ANTHROPIC`, `GEMINI`, `OPENAI_COMPATIBLE`, `OLLAMA`, `MOCK`), `name` (display/unique per provider), `baseUrl String?`, `apiKeyCiphertext String?`, `apiKeyLast4 String?`, `keyVersion Int @default(1)`, `isEnabled Boolean @default(false)`, `priority Int @default(100)`, `timeoutMs Int @default(30000)`, `maxRetries Int @default(1)`, `metadata Json?` (non-secret provider options), `lastTestedAt DateTime?`, `lastTestStatus String?`, `lastTestError String?`, `createdById`, `updatedById`, timestamps. Unique `(provider, name)`.
- **`AiModel`** (`ai_models`)
  - `id`, `providerConfigId` FK, `modelKey String` (provider model id), `displayName`, `contextWindow Int?`, `maxOutputTokens Int?`, `supportsTools Boolean @default(true)`, `supportsVision Boolean @default(false)`, `supportsStreaming Boolean @default(true)`, `inputPriceMicrosPerM BigInt/Int`, `outputPriceMicrosPerM`, `cachedInputPriceMicrosPerM?`, `priceCurrency String @default("USD")`, `isEnabled Boolean @default(true)`, timestamps. Unique `(providerConfigId, modelKey)`.
- **`AiTaskRoute`** (`ai_task_routes`)
  - `id`, `taskType` (enum: `ASSISTANT_CHAT`, `MESSAGE_DRAFT`, `REPORT_SUMMARY`, `ADMISSIONS_SUMMARY`, `TIMETABLE_EXPLAIN`, etc.), `primaryModelId` FK, `fallbackModelId?` FK, `maxOutputTokens`, `temperature Decimal? @db.Decimal(4,2)`, `maxToolRounds Int`, `isEnabled`, `updatedById`, timestamps. Unique `(taskType)`.
- **`PlatformSetting` / `PlatformSettingVersion`**: reuse for non-secret global AI settings (e.g., `ai.enabled`, default quotas, retention days, streaming enabled, system policy version), managed through existing `SettingsService` audit/versioning. Or add `AiGlobalSettings` if stronger typing is desired; avoid duplicating settings mechanisms.

### 4.2 School configuration and usage

- **`AiSchoolConfig`** (`ai_school_configs`)
  - `id`, `schoolId @unique`, `assistantEnabled Boolean @default(true)` (still requires plan feature), `monthlyRequestLimit Int?`, `monthlyInputTokenLimit Int?`, `monthlyOutputTokenLimit Int?`, `monthlyCostLimitMicros BigInt?`, `retentionDays Int?`, `dataProcessingAcknowledgedAt DateTime?`, `dataProcessingAcknowledgedById String?`, `settings Json?` (non-secret preferences: language, tone), `updatedById`, timestamps.
- **`AiUsageRecord`** (`ai_usage_records`)
  - `id`, `schoolId`, `userId?`, `runId?`, `provider`, `modelKey`, `taskType`, `inputTokens Int`, `outputTokens Int`, `cachedInputTokens Int?`, `totalTokens Int`, `costMicros BigInt`, `priceCurrency String`, `estimated Boolean @default(false)`, `billable Boolean @default(true)`, `occurredAt DateTime @default(now())`, `metadata Json?` (no prompt content, no PII). Indexes `(schoolId, occurredAt)`, `(schoolId, provider, modelKey, occurredAt)`.
- **`AiUsagePeriod`** (`ai_usage_periods`)
  - `id`, `schoolId`, `periodStart DateTime`, `periodEnd DateTime`, `requests Int @default(0)`, `inputTokens BigInt @default(0)`, `outputTokens BigInt @default(0)`, `costMicros BigInt @default(0)`, `updatedAt`. Unique `(schoolId, periodStart)`. Updated atomically in the same transaction as each usage record; period timezone/billing boundary aligns with subscription billing or calendar month (decide; default calendar month in school timezone with UTC stored boundaries).

### 4.3 Conversations, runs, tools, proposals

- **`AiConversation`** (`ai_conversations`)
  - `id`, `schoolId`, `userId`, `title String?`, `mode String @default("SCHOOL_ASSISTANT")`, `contextType String?`, `contextId String?` (UI hint only; never authorization), `status String @default("ACTIVE")`, `lastMessageAt DateTime?`, `totalInputTokens Int @default(0)`, `totalOutputTokens Int @default(0)`, `createdAt`, `updatedAt`, `archivedAt DateTime?`. Indexes `(schoolId, userId, updatedAt)`.
- **`AiMessage`** (`ai_messages`)
  - `id`, `conversationId`, `schoolId` (denormalized for isolation queries), `role` (`USER`, `ASSISTANT`, `TOOL`, `SYSTEM`), `content String?` (user/assistant text; tool messages store redacted summary or payload reference), `toolCalls Json?`, `toolCallId String?`, `runId String?`, `status` (`COMPLETE`, `STREAMING`, `FAILED`, `CANCELLED`), `provider?`, `modelKey?`, `inputTokens Int @default(0)`, `outputTokens Int @default(0)`, `createdAt`. Index `(conversationId, createdAt)`, `(schoolId, createdAt)`. Optional `redacted Boolean @default(false)`.
- **`AiRun`** (`ai_runs`)
  - `id`, `conversationId?`, `schoolId`, `userId?` (null for platform/system jobs), `taskType`, `status` (`PENDING`, `RUNNING`, `COMPLETED`, `FAILED`, `NEEDS_CONFIRMATION`, `CANCELLED`, `TIMEOUT`), `provider?`, `modelKey?`, `finishReason?`, `inputTokens`, `outputTokens`, `costMicros`, `latencyMs?`, `toolRoundCount Int @default(0)`, `errorCode String?`, `errorMessage String?` (safe message), `traceId String?` (correlation ID), `createdAt`, `completedAt?`. Indexes `(schoolId, createdAt)`, `(status)`.
- **`AiToolInvocation`** (`ai_tool_invocations`)
  - `id`, `runId`, `schoolId`, `toolName`, `risk`, `argumentsJson Json?` (sanitized/redacted), `argumentsHash String`, `resultSummary Json?` (bounded, redacted), `resultHash String?`, `status` (`SUCCESS`, `DENIED`, `ERROR`, `PROPOSED`), `errorCode?`, `durationMs Int?`, `createdAt`. Index `(runId)`, `(schoolId, toolName, createdAt)`.
- **`AiActionProposal`** (`ai_action_proposals`)
  - `id`, `schoolId`, `conversationId?`, `runId?`, `userId`, `toolName`, `argumentsJson Json` (server-stored exact args; encrypted-at-rest optional for sensitive drafts), `argumentsHash String`, `previewJson Json` (sanitized summary shown to user), `risk`, `status` (`PROPOSED`, `CONFIRMED`, `REJECTED`, `EXECUTING`, `EXECUTED`, `FAILED`, `EXPIRED`), `idempotencyKey String @unique`, `expiresAt DateTime`, `confirmedAt?`, `executedAt?`, `resultRef String?`, `resultJson Json?` (bounded/safe), `failureReason?`, `createdAt`, `updatedAt`. Indexes `(schoolId, userId, status)`, `(expiresAt)`.
- **`AiFeedback`** (`ai_feedback`)
  - `id`, `schoolId`, `conversationId`, `messageId`, `userId`, `rating Int` (-1/0/1), `comment String?`, `createdAt`. Unique `(messageId, userId)`.

### 4.4 Timetable intelligence (Phase 4)

- **`TimetableRequirement`** (`timetable_requirements`)
  - `id`, `schoolId`, `academicYearId`, `termId?`, `classId`, `sectionId`, `subjectId`, `teacherId?` (nullable: solver picks among qualified assigned teachers or required active `TeacherAssignment`), `periodsPerWeek Int`, `maxPeriodsPerDay Int?`, `requiresDoublePeriod Boolean @default(false)`, `preferredRoomType RoomType?`, `requiredRoomId?`, `priority Int @default(0)`, `isActive Boolean @default(true)`, timestamps. Unique active requirement per `(schoolId, academicYearId, termId, sectionId, subjectId, teacherId?)` requires explicit handling of null `termId` (use a separate `termKey`/partial unique index or non-null term selection in UI). This is the missing "demand" input; no default period counts are invented.
- **`TimetablePolicy`** (`timetable_policies`) or fields in `AiSchoolConfig`: max teacher periods/day, max teacher periods/week, max consecutive periods, max daily consecutive free periods, allow teacher free periods, room-sharing rules, solver time limit, soft-constraint weights, minimum days between repeated subjects. Versioned per school/year/term.
- **`TimetableGenerationJob`** (`timetable_generation_jobs`)
  - `id`, `schoolId`, `academicYearId`, `termId?`, `createdById`, `status` (`QUEUED`, `RUNNING`, `SOLVED`, `PARTIAL`, `INFEASIBLE`, `FAILED`, `TIMED_OUT`, `CANCELLED`, `APPLIED`), `solverStatus` (`OPTIMAL`, `FEASIBLE`, `INFEASIBLE`, `UNKNOWN`), `constraintsSnapshot Json` (input snapshot hash + versioned payload/metadata, no cross-tenant data), `objectiveValue Decimal?`, `softPenalties Json?`, `diagnostics Json?`, `requestedTimeoutMs Int`, `resultVersionId String?` (draft `TimetableVersion`), `appliedById?`, `appliedAt?`, `errorMessage?`, `createdAt`, `completedAt?`. Indexes `(schoolId, createdAt)`, `(status)`.
- **Existing `TimetableVersion` / `TimetableEntry`** reused for drafts. Add lifecycle endpoints and fix null-term uniqueness before production use. `TimetableGenerationJob.resultVersionId` points to a DRAFT version; publishing stays a separate human endpoint.

---

## 5. API Surface (proposed, all under `/api/v1`)

### 5.1 School assistant endpoints (`apps/api/src/ai/ai.controller.ts`)

All require `JwtAuthGuard`, `TenantGuard`, `RolesGuard`, `PermissionsGuard`, `EntitlementGuard @RequiredFeature('AI_ASSISTANT')` (or per-route feature where applicable), `@Permissions('school.ai.use')` (plus role allowlist), and resolve actor/school from the request.

| Method & path | Purpose |
| --- | --- |
| `GET /ai/status` | Return `{ enabled, features: {...}, limits/usage, providerConfigured, dataNoticeAcknowledged }` for the current user/school; never secrets. Must remain lightweight and honor same guards (frontend hides launcher on 403). |
| `POST /ai/conversations` | Create conversation `{ title?, contextType?, contextId? }`; context is a UI hint only. |
| `GET /ai/conversations?cursor=&limit=` | List own conversations in active school. |
| `GET /ai/conversations/:id` | Conversation header + messages (own school+user only; support access is read-only and excluded from AI). |
| `DELETE /ai/conversations/:id` | Archive/delete own conversation. |
| `POST /ai/conversations/:id/messages` | `{ content: string, stream?: boolean }` → message/run + optional pending proposals, or SSE stream. |
| `POST /ai/action-proposals/:id/confirm` | Confirm own proposal (server-loaded args, re-authz, idempotent). |
| `POST /ai/action-proposals/:id/reject` | Reject own proposal. |
| `POST /ai/feedback` | `{ messageId, rating, comment? }`. |
| `GET /ai/tools` (optional) | Return enabled tool names/descriptions for UI transparency; no schemas/secrets needed. |

### 5.2 Timetable optimizer endpoints

- `POST /api/v1/timetable/generation-jobs` (or `/api/v1/ai/timetable/jobs`) — roles `SCHOOL_ADMIN`/`TIMETABLE_OFFICER` (plus `PRINCIPAL` read-only? decide), `@Permissions('school.ai.timetable.optimize')`, feature `AI_TIMETABLE_OPTIMIZER`. Body: academicYearId, termId, bellScheduleId?, optional objective weights/overrides within bounds. Creates job + enqueues BullMQ/solver call.
- `GET /api/v1/timetable/generation-jobs/:id` — status, diagnostics, soft penalties, resulting draft version summary.
- `POST /api/v1/timetable/generation-jobs/:id/apply-draft` — creates/updates a DRAFT `TimetableVersion` + entries transactionally from the solved proposal (idempotent); never publishes. Requires fresh role check.
- `POST /api/v1/timetable/generation-jobs/:id/cancel` — cancel queued/running job; audit.
- **Timetable version lifecycle** (not AI-only; needed for safe human publishing):
  - `GET /api/v1/timetable/versions?academicYearId=&termId=`
  - `GET /api/v1/timetable/versions/:id`
  - `POST /api/v1/timetable/versions` / `POST /api/v1/timetable/versions/:id/entries` / `PATCH`/`DELETE` for draft editing
  - `POST /api/v1/timetable/versions/:id/publish` — human-only explicit endpoint: revalidates conflicts/availability/requirements, sets version (and its entries, consistently) to `PUBLISHED`, archives previously published version for the same year/term in a transaction, audits. **No AI tool or model path can call this.**
  - `POST /api/v1/timetable/versions/:id/archive` / restore draft copy.
- `GET /api/v1/timetable/teacher-availability` & `PUT`/`POST` for teachers (or admin managing availability) before solver can use it. Extend `checkConflicts` to validate teacher availability, break periods, room capacity/type and active room status.

### 5.3 Super Admin AI control centre endpoints

Controller prefix `@Controller('super-admin/ai')`, guarded by `JwtAuthGuard`, `RolesGuard`, `@Roles(...PLATFORM_READ_ROLES / PLATFORM_OPERATOR_ROLES / PLATFORM_SUPER_ROLES)` plus `@Permissions('platform.ai.*')`; platform super admin bypasses tenant requirement.

| Area | Endpoints |
| --- | --- |
| Overview | `GET /super-admin/ai/overview` — provider health (configured/enabled/last test), monthly requests/tokens/cost, top schools, error rate/latency, quota alerts, kill-switch state. |
| Providers | `GET /super-admin/ai/providers` (masked views), `POST /providers` (create with sealed key), `PATCH /providers/:id` (update metadata; optional rotate key), `POST /providers/:id/test` (server-side minimal call, returns latency/models/status only), `POST /providers/:id/enable|disable`, `DELETE /providers/:id` (only if no active models/routes; else disable). Secret input is write-only; responses never echo ciphertext/plaintext. |
| Models | `GET/POST /super-admin/ai/models`, `PATCH/DELETE /models/:id` (pricing/caps/capabilities/enabled). |
| Task routes | `GET/PUT /super-admin/ai/routes` (primary/fallback per task, caps, temperature). Validate capability compatibility and fallback existence. |
| Schools | `GET /super-admin/ai/schools?search=&page=` (usage/limits/feature state), `GET /super-admin/ai/schools/:schoolId`, `PATCH /super-admin/ai/schools/:schoolId` (overrides: enable/disable, monthly limits, retention; audited). |
| Usage | `GET /super-admin/ai/usage?from=&to=&schoolId=&provider=&modelKey=&taskType=` (aggregates + pagination), `GET /super-admin/ai/usage/export` (CSV; audited). |
| Runs/audit | `GET /super-admin/ai/runs?filters`, `GET /super-admin/ai/runs/:id` (metadata/tool names/redacted summaries; no secrets; raw content off by default), link to existing `/super-admin/audit` filter. |
| Settings | `GET/PUT /super-admin/ai/settings` (global enable/kill switch, quotas defaults, retention days, streaming, allowed tasks/provider list); reuses `SettingsService` versioning/audit. Feature flags remain under `/super-admin/settings/features`. Prompt templates, if editable later, get versioned storage + review, never raw free-text execution. |
| Integration status | Extend `IntegrationStatusService` with `AI` capability (configured provider/model, not secrets) exposed via existing `/integrations/status`. |

---

## 6. Timetable Intelligence (Constraint-Based Scheduling)

### 6.1 Existing state and gaps

- Models exist: `Room` (type, capacity, facilities, status), `BellSchedule`/`Period` (start/end, break flag, dayOfWeek), `TeacherAssignment`, `TeacherAvailability`, `TimetableVersion` (DRAFT/PUBLISHED/ARCHIVED), `TimetableEntry` (teacher, class, section, subject, room, period/day/time, status, optional versionId), `TeacherSubstitution`, `TemporaryScheduleChange`, `RoomBooking`.
- Manual UI exists: `/dashboard/academics/timetable` (and portal timetable pages). `TimetableService` provides CRUD for rooms/bell schedules/entries/substitutions/calendar and `checkConflicts` for teacher/class/room overlaps; no availability/capacity/type checks; no version lifecycle; no solver.
- Missing demand data (`periodsPerWeek` per class/section/subject), teacher workload limits, room requirements, and a policy model; must be configured by the school before solving, never guessed.

### 6.2 Solver service (Python sidecar)

- Add `timetable_solver.py` and route `POST /timetable/solve` in `python-services/app.py` (or split into a dedicated container/service if load grows; keep same auth pattern `x-api-key` / `PYTHON_SERVICE_API_KEY`). Add `ortools` to requirements and Docker setup.
- Stateless request/response; internal network only; no direct DB access; payload contains IDs and constraint data only (minimal PII — preferably teacher/room/subject IDs, names optional for diagnostics). Enforce request size, timeout (default 30s, max 120s configurable), solver workers, deterministic `random_seed`, and response schema validation.
- `POST /timetable/solve` input: bell schedule periods (excluding breaks), days, requirements (section, subject, allowed/assigned teachers, periodsPerWeek, maxPerDay, double-period flag, room requirements), teacher availability and workload caps, rooms (type, capacity, facilities, active), existing locked entries, room bookings/calendar blocks, policy weights, time limit, seed.
- Output: `status` (`OPTIMAL`/`FEASIBLE`/`INFEASIBLE`/`UNKNOWN`), `assignments` (requirementId, dayOfWeek, periodId/start/end, teacherId, roomId), `softPenalties` breakdown, `objectiveValue`, `solveTimeMs`, `diagnostics` (for infeasible/unbounded constraints: which requirements/teachers/rooms are over-constrained, suggested relaxations as factual counts, no fabricated schedules).

**CP-SAT model sketch:**

- Decision variable `x[r, d, p, t, rm]` (boolean) for requirement `r` (section+subject+eligible teacher+room option), day `d`, period `p`; or staged variables to keep model size manageable. Include optional locked/forced entries as fixed true.
- Hard constraints:
  - Each requirement gets exactly `periodsPerWeek` placements (or paired slots for double periods); max `maxPeriodsPerDay` per requirement/day.
  - Each section/class at most one lesson per `(day, period)`; each teacher at most one lesson per `(day, period)`; each room at most one lesson per `(day, period)`; break periods unavailable; room bookings/calendar blocks respected.
  - Teacher eligible via active `TeacherAssignment` (and subject/section match); teacher availability windows respected; teacher max periods/day and max periods/week; optional max consecutive teaching periods.
  - Room active, type/capacity matches requirement (if required); single room per lesson.
  - No lesson outside bell schedule; respect locked existing entries.
- Soft objective (weighted, configurable): minimize teacher idle gaps, minimize room changes for a section, spread repeated subjects across days, prefer lower-capacity adequate rooms, honor preferred periods/teachers, minimize consecutive-heavy loads. Hard constraints always dominate.
- Feasibility diagnostics: pre-checks in NestJS validator (`TimetableValidatorService`) for missing requirements, demand > available slots, teacher demand > availability, room capacity shortage; solver infeasible returns these plus CP-SAT status; no schedule is applied automatically.

### 6.3 Orchestration and human approval

1. Authorized timetable officer configures requirements/availability/policy in UI.
2. NestJS captures an immutable constraints snapshot (versioned/hash) in `TimetableGenerationJob`, enqueues a BullMQ job (or calls solver with timeout); solver result is schema-validated by `TimetableValidatorService` (independent of solver): all requirements placed, no double booking, availability respected, room rules, breaks excluded, locked entries preserved; any violation marks job `FAILED`/`PARTIAL` with details and blocks apply.
3. Result stored as proposal in job; UI shows draft grid, objective/soft penalties, hard-constraint summary, and diff vs current timetable. User can edit draft entries using existing manual conflict checks.
4. `apply-draft` creates/updates a DRAFT `TimetableVersion` transactionally and is idempotent per job. It **never sets PUBLISHED**.
5. Publishing is only via the explicit human `POST /timetable/versions/:id/publish` endpoint/UI button with role check, transaction, conflict/validator re-check, audit, and portal visibility update. AI may summarize what changed after publish; it has no publish tool.
6. Notifications to staff/students/guardians after publish reuse existing timetable/communication paths (not AI-sent automatically).

### 6.4 Role of the central AI gateway in timetable

- The AI gateway is not required to solve timetables; it may (later, feature-gated) explain a solved draft/diff/diagnostics or help translate natural-language constraints into requirement drafts that a human confirms. Optimization is deterministic CP-SAT, never an LLM guess.
- No timetable publish/overwrite from chat; overwriting an existing published version is only through an explicit publish action that archives the prior version and is audited.

---

## 7. Super Admin AI Control Centre (Frontend)

Add routes under `apps/web/src/app/(platform)/super-admin/ai/` using the existing platform layout, `apiFetch`, and UI conventions (pages: `page.tsx` overview, `providers`, `models`, `routes`, `schools`, `usage`, `audit`, `settings`). All server-enforced; UI is convenience only.

1. **Overview**: kill switch; active providers/routes; monthly requests/tokens/cost vs previous period; latency/error rates; schools near quota; recent security/policy denials; link to audit.
2. **Providers & credentials**: table with provider, masked key (`••••` + last4), key version, status, last test, priority; create/edit modal where entering a key seals it server-side; "Test connection" button; disable/enable with audit; no "reveal key" action; rotation UI.
3. **Models & routes**: model catalog with context limits, capabilities, pricing (micro-unit input/output); per-task route builder with primary/fallback; validation (tools capability, enabled provider); save audited.
4. **Schools & entitlements**: usage/limits per school, search, overrides (enable/disable assistant, lower/increase monthly limits within platform max, retention days), link to `/super-admin/plans` to set plan `features.ai` defaults (extend plans UI with structured AI/limits fields or JSON editor with validation); link to feature flag overrides in settings.
5. **Usage & cost**: filterable by date/school/provider/model/task; totals and per-school table; CSV export; currency display (integer micros → human currency); no prompt content in usage views.
6. **Audit & safety**: AI runs list with status/latency/tokens/cost, tool invocation counts (names/status only), proposal queue stats, denied-policy events, prompt-injection/security alert hooks, retention cleanup status.
7. **Settings**: global enable/kill switch, default quotas, allowed tasks, retention days, streaming toggle, data-processing notice text/version.

**School-level UI**:
- Assistant launcher in `AuthenticatedLayout` (button/shortcut opening drawer or `/dashboard/assistant`), hidden when `/ai/status` says disabled/no permission; context-aware "Ask assistant" actions on existing pages (student profile, class attendance, finance overview, results/performance, timetable). Role-aware suggestions only; no capabilities not allowed by server.
- Chat page/drawer: streaming response, tool activity indicators, source links to existing records (authorized routes), proposal cards with exact previews and Confirm/Cancel, feedback buttons, archive conversation, clear "AI can make mistakes; verify" notice and data-handling notice on first use.
- Timetable page `/dashboard/academics/timetable`: add "Generate draft" flow (requirements step → solve job progress → draft preview/edit → Save draft; separate "Publish" confirmation with diff and validation summary), solver infeasible diagnostics panel, version history/diff; teacher availability management. Portal timetable pages stay read-only.
- Feature gating/plan-restricted states use existing `ApiError.isPlanRestricted()`/`isPermissionDenied()` helpers and `UnsupportedFeature` components where appropriate.

---

## 8. Security, Privacy, and Reliability Controls

### 8.1 Threat coverage (OWASP LLM Top 10 mapped)

| Risk | Controls |
| --- | --- |
| Prompt injection (LLM01) | Untrusted data delimited; server-enforced tool allowlist/permissions independent of model; no credentials in context; writes require user confirmation; never let model change system policy/roles; injection test fixtures. |
| Insecure output handling (LLM02) | Validate tool args with strict schemas; render text as plain text (React escaping, no `dangerouslySetInnerHTML`); never execute model-generated code/SQL/HTML; output length caps. |
| Supply chain (LLM03) | Only server-defined adapters/tools; pinned dependencies; no dynamic plugins/tool loading; dependency review; no arbitrary URLs from model (SSRF blocked). |
| Data poisoning (LLM04) | MVP has no document ingestion; if added, ingest only via authorized `StorageService`/admin flow, track provenance, permission-scoped chunks. |
| Excessive agency (LLM05) | Read-only default; `DRAFT`/`WRITE` tools become proposals; no publish/payment/role/credential tools; loop/tool budget; confirmation re-authz. |
| Sensitive info disclosure (LLM06) | Minimal context, field projection, role/tenant filters before model call, PII redaction in logs/audit, key vault, no provider data training claims, retention cleanup; health/documents excluded from MVP tools. |
| System prompt leakage (LLM07) | Treat prompts as non-secret; keep enforcement in server code; don't put credentials or sensitive policies in prompts. |
| Vector/embedding weaknesses (LLM08) | No vector store in MVP; any future retrieval must filter by `schoolId` + permissions in the database query before returning chunks, not post-filter model context. |
| Misinformation (LLM09) | Answers grounded in tool outputs; explicit "no data" behavior; citations/links to source records; system prompt forbids inventing figures; proposal previews show computed values. |
| Unbounded consumption (LLM10) | Rate limits, concurrency caps, token/context/output caps, tool-round cap, timeouts, circuit breaker, quotas/budgets, kill switch, cost alerts. |

### 8.2 Tenant isolation specifics

- Every AI table has `schoolId` in its own right; every query filters `{ id, schoolId, userId }` for user-owned objects (conversations/proposals); platform admin listing endpoints are the only cross-school reads and are guarded by platform roles + audit.
- Tool handlers ignore/reject `schoolId`, `userId`, `actorId` arguments; always use `AiRequestContext` built by the controller/guards.
- Support-access sessions: TenantGuard marks `isSupportAccess`; AI endpoints should reject or be read-only with explicit policy (proposed: AI disabled during support access in MVP; support staff use normal read endpoints). Platform super admins use platform endpoints, not school assistant unless explicitly impersonating through approved flow (out of scope).
- Cross-tenant tests must cover conversations, messages, proposals, runs, usage, school overrides, search tools, student/finance/attendance/results/timetable tools, and `AiProviderConfig` secret endpoints.

### 8.3 Privacy and retention

- Store only what is necessary: conversation content and redacted tool metadata; configurable retention (`AI_RETENTION_DAYS` / per-school override) with scheduled cleanup; deleting a conversation removes messages/proposals links (audit rows retain IDs/minimal metadata per legal policy, not sensitive content).
- Announce data processing to school admins (provider/model/region, retention, no training by provider where contractual terms guarantee); record acknowledgement on `AiSchoolConfig`. Provide export/delete support via existing privacy service patterns for DSARs.
- Never log prompt content by default; structured logs carry IDs, model, token counts, latency, error codes only. Debug prompt logging must be opt-in per environment and off in production.

### 8.4 Operational safeguards

- Feature flags/kill switch can disable AI globally or per school within one request (cached config with short TTL + invalidation).
- Health/circuit breaker per provider; `IntegrationStatusService` AI status; alerts (security events/logs) on error spikes, spend spikes, repeated denials.
- Queue/worker context includes `schoolId`/`userId`/runId and re-checks authorization before executing any confirmed action; never trust serialized job payloads without re-validation.
- Backups already exist; document whether AI usage/conversation tables are included in backup policy and restore tests.

---

## 9. Implementation Sequence (gated phases)

### Phase 0 — Foundation (no user-facing assistant yet)
1. Prisma migration for provider/model/route/school config/usage/conversation/run/tool/proposal/feedback tables + timetable job/requirement/policy tables (or split timetable tables into Phase 4 migration to reduce risk; recommended: foundation tables in Phase 0, timetable tables in Phase 4).
2. `AiModule` skeleton, `AiCredentialService` (vault, rotation), config cache/service, provider interface + mock provider, `IntegrationStatusService` AI check.
3. Default-deny `AiEntitlementService`, policy/rate-limit/usage services, permissions additions in `platform-roles.ts` + seed/migration for `Permission`/`RolePermission`.
4. Super-admin provider/model/route endpoints + minimal admin UI; audit wiring.
5. Tests: vault/rotation/redaction, default-deny, quota reservation/reconcile, provider adapter contract with mock/fixtures, admin authz.

**Exit criteria:** admin can configure a mock provider/model/route; no school AI endpoints yet or status-only; all secret paths masked; migrations reversible; typecheck/tests pass.

### Phase 1 — Read-only school assistant
1. Conversation/message/run persistence + gateway tool loop (non-streaming first, then SSE streaming) with strict tool schemas.
2. Read-only tools mapped in §3.5 (search/commands, feature help, school overview/structure, student summary, data-quality issues, attendance irregularities, results/assessment completion, finance summary, timetable/exam reads, teacher workload, admissions/library/transport overview, audience preview, report list/run) with permission/teacher-scope checks and result caps.
3. School routes `/ai/*` (status, conversations, messages, feedback) + frontend launcher/drawer/assistant page, `/ai/status` gating, and contextual "ask assistant" entry points using the static feature/navigation registry.
4. Usage metering/reporting, audit events, global/per-school kill switches, retention job.
5. Tests: tenant isolation, tool authz matrix, prompt injection fixture (including malicious tool outputs), tool loop bounds, streaming cancel, quota/limit enforcement, frontend components. Confirm guards perform real checks (not just presence) on every AI route.

**Exit criteria:** chosen roles can ask read-only questions and receive grounded, permission-filtered answers using existing services, with mock provider e2e; no write actions exist; live provider smoke can be run once credentials are supplied.

### Phase 2 — Safe draft actions with confirmations
1. `AiActionProposal` workflow + confirm/reject endpoints, idempotency, TTL, re-authorization, audit.
2. Draft tools: announcement/message drafting via existing communication previews/cost checks; optionally teacher task draft if approved. Keep the school announcements surface and communication announcement surface distinct; pick the target per workflow.
3. UI proposal cards with computed previews (audience count, SMS credits) and confirmation; optional step-up for configured thresholds after fixing/prerequisite-testing MFA step-up (existing `StepUpGuard` is unfinished and unused).
4. Tests: expiry, argument tampering, cross-user/school confirmation, double-confirm idempotency, SMS credit re-check, policy denial, audit coverage, proposal created from untrusted tool output cannot bypass validation.
5. Do not implement exam-period/session drafting in this phase unless separately approved; if added later, reuse `ResultsService` validation (`assertNoSessionClash`).

**Exit criteria:** AI can draft and, only after explicit user confirmation, create an announcement/send a previewed guardian message through existing services with correct credits/audit; no tool can bypass confirmation.

### Phase 3 — Super Admin AI control centre completion
1. Full admin pages (overview, providers, models/routes, schools, usage, audit, settings) and plan features UI validation.
2. Usage/cost analytics, export, budget alerts, kill switch UI, provider test/circuit status.
3. Tests: admin permission matrix (read vs super-only key management), secret never returned, quota overrides, feature flag/plan defaults.

**Exit criteria:** platform super admin can operate providers/models/quotas end-to-end with audited changes and no secret exposure; operations/support read access restricted.

### Phase 4 — Timetable intelligence
1. Schema additions (`TimetableRequirement`, `TimetableGenerationJob`, etc.) + requirement/availability/policy CRUD endpoints and UI; extend `TimetableService.checkConflicts` (availability, breaks, room type/status/capacity, workload); define how existing `versionId = null` published entries are migrated/treated (e.g., baseline published set vs version 1) without silent overwrite.
2. `TimetableVersion` lifecycle endpoints (create/list/get/edit/publish/archive) with transaction, validation, null-term uniqueness fix, audit; ensure only authorized roles publish. Retire/replace existing immediate-publish behavior carefully or keep compatibility with explicit version assignment; add update/edit paths for draft entries since none exist today.
3. Python OR-Tools CP-SAT endpoint, NestJS `TimetableOptimizerService` + validator, BullMQ job/queue, deterministic seeding, timeout/diagnostics, input snapshot/hash and independent hard-constraint validation before draft apply.
4. Timetable studio UI: configure requirements, run solve, review diagnostics/draft, edit with checks, save draft, explicit publish diff; version history; portal visibility intact.
5. Tests: Python solver cases (feasible/optimal, infeasible + diagnostics, availability, capacity/type, double periods, locked entries, determinism, timeout); validator rejects tampered solver output; apply-draft idempotent; publish role-gated/audited/archives prior; AI cannot invoke publish; legacy published entries handled; tenant isolation; notifications unchanged.

**Exit criteria:** authorized timetable officer can generate a conflict-free draft timetable from configured requirements with CP-SAT or receive actionable infeasibility diagnostics; only a human can publish; published timetable matches validated draft; no silent overwrite.

### Phase 5 — Optional expansions (separate approval)
- Permission-scoped knowledge/document Q&A (R2 ingestion, chunking, pgvector/lexical retrieval with pre-filtered tenant/permission queries), report narration, finance collections assistant, admissions funnel assistant, student/guardian own-scope assistant, school BYOK keys, AI add-on credits billing, prompt/version evaluation harness, more models/providers.

---

## 10. Testing & Acceptance Criteria

### 10.1 Automated tests (Jest + Python pytest + Playwright/React as applicable)

- **Unit:** credential seal/open/rotation/domain separation (no default fallback), adapter normalization/tool-call parsing/streaming/error mapping/cost integer math, policy/entitlement default-deny, quota reserve/reconcile/rollover, schema validation rejecting extra fields/invalid UUIDs, redaction of audit/log metadata, prompt-injection input handling.
- **Integration (real Postgres + Redis local/mock provider):**
  - Authz matrix per endpoint/tool for each role; teacher assignment scope enforced (teacher cannot query unassigned section/student/results/finance).
  - Cross-tenant isolation for every AI resource type and every tool (attempt injected `schoolId`/IDs); support-access restrictions.
  - Conversation lifecycle, message persistence, streaming events, cancellation, max tool rounds/timeouts.
  - Proposal flow: tamper args/tool, cross-user confirm, expired, replay/idempotency, re-authz after permission/feature change, underlying service failure handling, audit rows.
  - Quotas/limits/feature flags: plan without AI key → 403 before provider call; feature override on/off; monthly limit exceeded mid-request; concurrent requests cannot overspend; lapsed subscription blocked by `SubscriptionAccessGuard`; kill switch.
  - Provider failover/fallback/circuit breaker; mock provider used in CI.
  - Secret handling: create/update/test provider never returns plaintext/ciphertext; logs/audit do not contain key; key rotation keeps old data readable? (only encrypted keys need rotation; re-encrypt on rotation or store keyVersion and decrypt accordingly).
  - Retention cleanup deletes conversations/messages/proposals/traces per policy while keeping required audit metadata.
- **Timetable:** pytest CP-SAT solver cases; NestJS validator tests; job lifecycle/timeout/cancel; apply-draft idempotency; publish workflow (role, transaction, archive previous, audit, portal visibility); ensure no AI/publish path; conflict checks include availability/break/capacity/room type.
- **Frontend:** assistant launcher visibility by status, streaming render, proposal confirm/reject UX, error/plan-restricted states; admin provider form never displays key; timetable studio flow and publish confirmation; accessibility/keyboard.
- **Security checks:** OWASP LLM checklist review, dependency/secret scanning, rate-limit load test, cross-tenant pen-test on AI routes.

### 10.2 Acceptance criteria for Phase 8 overall

1. All AI provider traffic passes through one gateway service; provider SDKs/HTTP exist only in adapters; a static check confirms no direct provider calls elsewhere.
2. Every AI route requires auth + tenant + role/permission + default-deny feature + quota; cross-tenant tests pass for all AI resources/tools.
3. No AI tool executes raw SQL/arbitrary queries or mutates business data without an explicit confirmed proposal executed server-side with fresh authorization and idempotency.
4. Secrets are encrypted at rest, write-only over API, never logged/sent to clients/prompts; admin test/rotation works.
5. Usage/tokens/cost are recorded per run/school/provider/model; quotas and kill switch function; super admin can see usage and manage provider/model/plan limits with audit.
6. Timetable generation uses OR-Tools CP-SAT, validates hard constraints independently, stores drafts, returns infeasibility diagnostics, never auto-publishes or overwrites; publishing is human-only, validated, transactional, and audited.
7. Tests/typechecks/builds pass for API, web, and Python solver; documentation/env examples updated.
8. **Live verification note:** real provider model calls and cost verification require real API credentials and a selected provider, which are not present in the repository; this must be completed as a staging smoke test after approval and credential provisioning.

---

## 11. Environment and Documentation Additions (proposed, not yet added)

- `.env.example`: optional bootstrap provider config if used; `AI_CREDENTIALS_KEY` (or reuse `SETTINGS_ENCRYPTION_KEY` with distinct derivation; document rotation), `AI_REQUEST_TIMEOUT_MS`, `AI_MAX_TOOL_ROUNDS`, `AI_RETENTION_DAYS`, `AI_STREAMING_ENABLED`, `TIMETABLE_SOLVER_URL`, `TIMETABLE_SOLVER_API_KEY` (same/shared with Python service or separate key), `TIMETABLE_SOLVER_TIMEOUT_MS`.
- `python-services/requirements.txt`: `ortools>=9.10` (pin tested version); `python-services/Dockerfile`/compose docs and resource limits; solver endpoint in `python-services/README` or architecture doc.
- Docs: this plan, plus implementation-time updates to `docs/security-architecture.md`, `docs/threat-model.md`, `docs/timetable.md`, `docs/platform-permissions.md`, README for AI configuration/runbook (provider setup, key rotation, kill switch, quota adjustment, incident response).
- Docker Compose: ensure sidecar reachable on internal network, no public port exposure for solver if not needed, API key shared.
- Do not commit real keys/secrets; use placeholder values only.

---

## 12. Decisions Needed Before Implementation

1. **Initial provider/model(s)**: e.g., OpenAI-compatible endpoint + specific models, Google Gemini, Anthropic, or self-hosted; primary and fallback per task; expected monthly budget.
2. **Credential ownership**: platform-managed keys only (recommended MVP) vs school BYOK later; whether to reuse `SETTINGS_ENCRYPTION_KEY` via dedicated derivation or require separate `AI_CREDENTIALS_KEY`.
3. **MVP roles**: confirm the proposed list (`SCHOOL_ADMIN`, `PRINCIPAL`, `ACADEMIC_COORDINATOR`, `TEACHER`, `ACCOUNTANT`, `HR_OFFICER`, `TIMETABLE_OFFICER`, `ADMISSIONS_OFFICER`, `LIBRARIAN`, `TRANSPORT_MANAGER`); explicitly defer student/guardian/nurse assistants.
4. **Plan packaging and limits**: which plans include `AI_ASSISTANT` / `AI_MESSAGE_DRAFTS` / `AI_TIMETABLE_OPTIMIZER`; monthly request/token/cost limits per plan; hard cap vs overage/add-on credits; billing currency/rounding (GHS vs provider USD pricing).
5. **Data retention/privacy**: default retention days for conversations/messages/tool traces; whether prompts/completions may be stored; provider zero-retention/no-training requirements; data-processing notice text; whether AI is available during support access (proposed: disabled).
6. **Write tools scope for Phase 2**: announcements, guardian messages, teacher tasks, others? thresholds requiring step-up MFA/double approval.
7. **Timetable requirement source**: dedicated `TimetableRequirement` table (recommended) vs `periodsPerWeek` field on `ClassSubject`; default policy values; who can edit requirements/availability; solver hosting (extend existing `python-services` sidecar vs new service/container) and OR-Tools version; max solve time/concurrency.
8. **Streaming transport**: SSE via `fetch` stream (recommended, works with header auth) vs Socket.IO; whether streaming is MVP or Phase 1.1.
9. **Knowledge/RAG**: deferred until Phase 5? If wanted earlier, specify document sources, permissions, vector extension approval (`pgvector`) and provider embeddings.
10. **Permission guard adoption**: keep `@Roles` + `PermissionsGuard` on AI routes only, or expand `PermissionsGuard` to existing modules as part of Phase 0/1? Proposed: apply both on all AI routes; new AI permissions seeded; domain tools additionally check resource scope.

---

## 13. Explicit Non-Goals for Initial Implementation

- No LLM-generated SQL, Prisma queries, dynamic table access, or arbitrary HTTP calls.
- No AI-triggered payments, refunds, fee changes, role/permission changes, credential changes, result approvals/publishing, or timetable publishing/overwriting.
- No cross-school assistant or platform assistant reading school data without approved tenant-scoped context; Super Admin AI control centre manages configuration/usage, not private school content.
- No silent data sharing with providers beyond the minimal prompt/tool context required for the requested task.
- No vector/embedding store or document ingestion in MVP without separate approval.
- No changes to storage migration scope; any future AI document feature uses the R2 `StorageModule` and its authorization rules.

## 14. Independent Audit Validation (2026-12-21)

This plan was re-audited against the live codebase (backend module/route/permission inventory, frontend portal inventory, infrastructure patterns) before approval. Findings confirmed as accurate, including:

- No AI/LLM/provider code exists anywhere (`apps/api/src` has no `ai/` module, no AI Prisma models, no AI SDK dependency, no assistant UI components; `openai|anthropic|llm|embedding` matches only inside the substring "enro**llm**ent").
- `SubscriptionsService.checkFeature` returns `true` when the plan `features` key is absent (`apps/api/src/subscriptions/subscriptions.service.ts:723,732`) — the default-deny `AiEntitlementService` requirement stands.
- `StepUpGuard` (`apps/api/src/security/guards/step-up.guard.ts`) is referenced nowhere else — Phase 2 confirmation flows must fix or replace it first.
- Timetable reality matches §1.7(16): `timetable.controller.ts` exposes only dashboard/rooms/bell-schedules/entries/substitutions/calendar; entries insert as `PUBLISHED`; no version/generate/optimize/conflict routes; `TimetableVersion`, `TeacherAvailability`, `TemporaryScheduleChange`, `RoomBooking` are schema-only. The frontend mirrors server conflict rules client-side (`apps/web/src/app/(dashboard)/dashboard/academics/timetable/page.tsx`) with no solver or availability UI.
- Python sidecar has no OR-Tools/scipy/sklearn; auth is a shared `x-api-key`; `PythonClientService` returns nulls on failure — the solver plan extends this exact pattern.
- Reusable building blocks verified: AES-256-GCM `credential-vault.ts` (SMS gateway precedent + spec), `IntegrationStatusService`, `NotificationDelivery`-style idempotent charging markers, `AiUsageRecord`-compatible integer money precedent (`money.ts` pesewas convention), guard order Throttler → Jwt → SubscriptionAccess in `app.module.ts`, 5 BullMQ queues + `upsertJobScheduler` pattern, `RedisService` best-effort cache (no rate-limit counters in Redis yet).

Corrections / addenda to this plan:

1. **Migration convention (§4):** schema changes here must follow the established manual path: hand-authored idempotent SQL folder under `apps/api/prisma/migrations/<timestamp>_<name>/migration.sql` (`ADD COLUMN IF NOT EXISTS`, guarded `CREATE TYPE`/`CREATE TABLE`, `CREATE INDEX IF NOT EXISTS`), applied statement-by-statement with `$executeRawUnsafe`, then recorded in the live-DB bookkeeping table `_schoolma_manual_migrations` (created during the R2 file-asset migration; exists in `school_db`, not in repo files), followed by `npx prisma generate` from the repo root. `prisma migrate dev` remains unusable (P3006: no baseline tables in history, `ALTER TYPE ... ADD VALUE` in replayed folders, 7 non-timestamped folder names, no `migration_lock.toml`).
2. **§1.1 storage row:** the Phase 2 central-storage suite (`apps/api/scripts/verify-storage.cjs`, 28 checks incl. serverStore, transport/admission document binding, and R2/S3 config-boundary child-process cases) is the verification gate referenced for future RAG work; live R2/CDN behavior still requires real credentials in staging.
3. **Rate limiting (§3.2 step 4):** Redis-backed counters are a new pattern here — `ThrottlerGuard` is in-memory and `otp-sms-throttle.service.ts` documents the single-process caveat; AI limits must live in Redis/Postgres, not process memory.
4. **Frontend mount points confirmed:** shared `AppShell` exposes an `overlays` slot already used by `CommandPalette`/`GlobalFeedback` (`apps/web/src/components/layout/app-shell.tsx`); there is no Drawer/Sheet UI primitive yet (mobile-nav pattern is the closest). `use-feature-status.ts` `IntegrationService` union needs an `AI` member.

Status: **planning only — awaiting approval; no implementation started.**
