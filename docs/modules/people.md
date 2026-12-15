# People Management

## Overview
The People Management domain handles all individuals associated with a school: Students, Guardians, Teachers, and Staff.

## Core Concepts
- **Person Profile:** Specialized data for a specific role (e.g., `Student` profile).
- **User Account:** (Optional) The authentication identity linked to a profile.
- **Tenancy:** Profiles (except Guardians) are strictly scoped to a `school_id`.
- **Relationships:** Many-to-many relationship between Students and Guardians.

## Entity Relationships
- `Student` -> `User` (Optional 1:1)
- `Teacher` -> `User` (Optional 1:1)
- `Staff` -> `User` (Optional 1:1)
- `Guardian` -> `User` (Optional 1:1)
- `Student` <-> `Guardian` (Many-to-Many via `StudentGuardian`)

## Student Lifecycle
- `APPLICANT`: Initial stage for new applications.
- `ADMITTED`: Application approved but not yet active.
- `ACTIVE`: Currently enrolled and participating.
- `SUSPENDED`: Temporarily restricted.
- `TRANSFERRED`: Moved to another institution.
- `GRADUATED`: Completed their studies.
- `WITHDRAWN`: Left the institution before completion.

## Authorization Rules
- **School Admins:** Full management of all profiles in their school.
- **Teachers:** View student profiles (scoped to their assignments in future milestones).
- **Guardians:** Access only to their linked children's data.
- **Students:** Access to their own academic and personal profile.

## Employee Registration

Schools register both teaching and non-teaching employees from one form
(`/dashboard/hr/staff/new`). The `employeeType` field controls which directory
record is written:

- **`TEACHER`** writes to `teachers`. Timetables, class and subject
  assignments, duties and the teacher portal all resolve this table, and
  accepting a Users & Permissions invitation links a pending teacher by email.
  Contract details that the teacher table does not hold (employment type,
  commencement/contract end, supervisor, responsibilities) are stored in the
  shared `staff_employment_records` row.
- **`STAFF`** (the default) writes to `staff`.

The HR directory (`GET /hr/staff`) merges both tables and tags each row with
its type, so the split is invisible in the UI. Registering a teacher must never
create only a `staff` row; that record would be invisible to every teaching
workflow.

Records created before `employeeType` existed can be converted with:

```bash
cd apps/api
node scripts/backfill-teachers-from-staff.mjs --dry-run   # report first
node scripts/backfill-teachers-from-staff.mjs
```

The script moves staff rows whose designation mentions "teacher", preserves
the employee ID and department, links an existing active member with the same
email, and refuses rows that already own HR records or conflict with an
existing teacher.

## Departments and positions

School admins (and HR officers) create departments and positions from
**HR & Tasks → Departments / Positions** (`/dashboard/hr/departments`,
`/dashboard/hr/positions`). Department codes are unique per school, 2–12
uppercase letters/digits/hyphens, and a head may be any teacher or staff member
in the same school. Departments group staff, teachers, positions and reporting
counts on the HR dashboard.

## Audit Events
- `STUDENT_CREATED`, `STUDENT_UPDATED`, `STUDENT_STATUS_CHANGED`.
- `GUARDIAN_CREATED`, `GUARDIAN_LINKED`.
- `TEACHER_CREATED`, `STAFF_CREATED`.
- `INVITATION_ACCEPTED` (linking User to Profile).
