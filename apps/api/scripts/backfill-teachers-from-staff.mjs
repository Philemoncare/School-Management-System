#!/usr/bin/env node
/**
 * One-off backfill for teacher registrations created before the HR onboarding
 * form understood `employeeType`.
 *
 * Those records were written to `staff` with designation "Teacher", so they
 * never appeared in teacher lists, class assignments, timetables or the teacher
 * portal, and accepting a Users & Permissions invitation could not link them.
 *
 * The script moves each such row into `teachers`, keeps the employee ID and
 * department, links an existing user account when that email is already an
 * active member of the same school, and deletes the orphaned staff row. Rows
 * that already own HR records (documents, leave, attendance, ...) or conflict
 * with an existing teacher are reported and left untouched.
 *
 * Usage:
 *   node apps/api/scripts/backfill-teachers-from-staff.mjs --dry-run
 *   node apps/api/scripts/backfill-teachers-from-staff.mjs
 */
import { config as loadEnv } from 'dotenv';
import { PrismaClient } from '@prisma/client';

loadEnv({ path: new URL('../.env', import.meta.url).pathname.replace(/^\/(\w:)/, '$1') });

const prisma = new PrismaClient();
const dryRun = process.argv.includes('--dry-run');

const RELATED_MODELS = [
  'staffDocument',
  'staffQualification',
  'leaveRequest',
  'leaveBalance',
  'staffAttendance',
  'staffSchedule',
  'performanceReview',
  'disciplinaryRecord',
  'staffEmployment',
  'staffOnboarding',
  'staffOffboarding',
];

async function relatedCounts(staffId) {
  const counts = {};
  for (const model of RELATED_MODELS) {
    counts[model] = await prisma[model].count({ where: { staffId } });
  }
  return counts;
}

async function main() {
  const candidates = await prisma.staff.findMany({
    where: { designation: { contains: 'teacher', mode: 'insensitive' } },
    orderBy: { createdAt: 'asc' },
  });

  console.log(
    `${dryRun ? '[dry run] ' : ''}found ${candidates.length} staff record(s) designated as teachers`,
  );

  let moved = 0;
  let skipped = 0;

  for (const staff of candidates) {
    const label = `${staff.firstName} ${staff.lastName} (${staff.email ?? 'no email'}, ${staff.schoolId})`;

    const conflicts = [];
    if (staff.email) {
      const sameEmail = await prisma.teacher.findFirst({
        where: { schoolId: staff.schoolId, email: staff.email },
        select: { id: true },
      });
      if (sameEmail) conflicts.push(`teacher ${sameEmail.id} already uses this email`);
    }
    if (staff.employeeId) {
      const sameEmployeeId = await prisma.teacher.findFirst({
        where: { schoolId: staff.schoolId, employeeId: staff.employeeId },
        select: { id: true },
      });
      if (sameEmployeeId) conflicts.push(`teacher ${sameEmployeeId.id} already uses this employee ID`);
    }

    if (!staff.employeeId) {
      conflicts.push('staff record has no employee ID to carry over');
    }

    const counts = await relatedCounts(staff.id);
    const owned = Object.entries(counts).filter(([, count]) => count > 0);
    if (owned.length) {
      conflicts.push(
        `HR records exist (${owned.map(([model, count]) => `${model}:${count}`).join(', ')})`,
      );
    }

    if (conflicts.length) {
      skipped += 1;
      console.log(`SKIP  ${label} -> ${conflicts.join('; ')}`);
      continue;
    }

    let userId = staff.userId ?? null;
    if (!userId && staff.email) {
      const user = await prisma.user.findUnique({
        where: { email: staff.email },
        select: { id: true },
      });
      if (user) {
        const membership = await prisma.schoolMembership.findFirst({
          where: { schoolId: staff.schoolId, userId: user.id, status: 'ACTIVE' },
          select: { id: true },
        });
        if (membership) userId = user.id;
      }
    }

    console.log(
      `${dryRun ? 'WOULD MOVE' : 'MOVE '} ${label} -> teachers${userId ? ` (linked to user ${userId})` : ''}`,
    );
    if (dryRun) continue;

    await prisma.$transaction(async (tx) => {
      await tx.teacher.create({
        data: {
          schoolId: staff.schoolId,
          userId,
          firstName: staff.firstName,
          middleName: staff.middleName,
          lastName: staff.lastName,
          email: staff.email,
          phone: staff.phone,
          employeeId: staff.employeeId,
          specialization: staff.designation,
          status: staff.status,
          departmentId: staff.departmentId,
          positionId: staff.positionId,
          dateOfBirth: staff.dateOfBirth,
          gender: staff.gender,
          address: staff.address,
          photoUrl: staff.photoUrl,
          emergencyContactName: staff.emergencyContactName,
          emergencyContactPhone: staff.emergencyContactPhone,
          dateOfJoining: staff.commencementDate ?? staff.appointmentDate,
        },
      });
      await tx.staff.delete({ where: { id: staff.id } });
    });
    moved += 1;
  }

  console.log(
    `\n${dryRun ? '[dry run] ' : ''}moved ${moved}, skipped ${skipped}, checked ${candidates.length}`,
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
