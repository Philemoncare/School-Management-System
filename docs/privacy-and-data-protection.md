# Privacy & Data Protection

## Principles
- **Data Minimization**: Collect only what is necessary.
- **Purpose Limitation**: Use data only for educational and school management purposes.
- **Transparency**: Clear communication with users about data usage.

## User Rights
- **Right to Access**: Users can request a copy of their personal data via the Security Settings.
- **Right to Rectification**: Users can request corrections to their data.
- **Right to Deletion**: Subject to legal retention requirements for academic and financial records.

## Data Classification
See `security-architecture.md`.

## Retention Policies
Standard retention periods:
- **Audit Logs**: 365 days
- **Security Events**: 90 days
- **Sessions**: 30 days
- **Student Records**: Indefinite / Until 7 years post-graduation
- **Financial Records**: 7 years

## Biometric Attendance Data (Ghana Data Protection Act, 2012 — Act 843)

Fingerprint attendance is optional and supplementary to manual attendance. Where a school enables it:

- **Data minimisation:** fingerprint templates never leave the physical device. SchooMA stores only a mapping between the device's numeric user ID and the student, punch timestamps/status, consent confirmation and audit metadata. Raw fingerprint images/templates must never be uploaded or stored in SchooMA.
- **Lawful basis and consent:** before mapping a device user ID to a student, the school must obtain and record guardian/student consent (the system requires an explicit `consentConfirmed` confirmation and stores who confirmed it, when, an optional reference, and an expiry/retention date). Students who do not consent continue to use manual attendance.
- **Retention and deletion:** each mapping carries a `retentionUntil` date; each school configures `biometricDataRetentionDays` in Attendance Settings. Schools can purge expired mappings, punches and sync logs from the Fingerprint Devices dashboard; purges are written to the audit trail. Platform defaults are configurable by the Platform Super Admin.
- **Security:** device endpoints require a per-device token (serial-only ADMS fallback is disabled by default and must only be enabled behind a network allowlist); traffic must use HTTPS; records are tenant-isolated by `schoolId`; access is role-scoped and every enrollment, device change, correction, retry and purge is audited.
- **Transparency:** the school's privacy notice should describe the purpose (attendance recording), the device used, the retention period, the manual alternative and how to exercise access/rectification/deletion rights with the school and the Data Protection Commission (DPC).
