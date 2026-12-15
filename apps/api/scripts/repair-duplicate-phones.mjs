#!/usr/bin/env node
/**
 * Repair duplicate teacher/guardian phone numbers before the unique indexes
 * are created.
 *
 * Teachers and guardians must each own a distinct phone number. Older records
 * can contain the same number twice (for example the same teacher registered
 * twice under different emails). This script merges those duplicates when it
 * is safe to do so and refuses otherwise:
 *
 *   - the records must share the same normalised phone number;
 *   - they must share the same first + last name (case-insensitive);
 *   - the duplicate must have no linked user account;
 *   - the duplicate must own no related HR/academic records.
 *
 * On a safe duplicate the script re-points the shared employment record (if
 * any) to the surviving teacher, then deletes the duplicate. Anything else is
 * reported and left untouched.
 *
 * Usage (from apps/api):
 *   node scripts/repair-duplicate-phones.mjs --dry-run
 *   node scripts/repair-duplicate-phones.mjs
 */
import { config as loadEnv } from 'dotenv';
import { PrismaClient } from '@prisma/client';

loadEnv({ path: new URL('../.env', import.meta.url).pathname.replace(/^\/(\w:)/, '$1') });

const prisma = new PrismaClient();
const dryRun = process.argv.includes('--dry-run');

/** Digits plus an optional leading +, so "053 698 4752" == "0536984752". */
function normalizePhone(value) {
  if (!value) return null;
  const raw = String(value).trim();
  if (!raw) return null;
  const hadPlus = raw.startsWith('+');
  const digits = raw.replace(/[^\d]/g, '');
  if (!digits) return null;
  return `${hadPlus ? '+' : ''}${digits}`;
}

const TEACHER_RELATIONS = [
  'attendanceSessions',
  'classAssignments',
  'headOfDepartments',
  'disciplinaryRecords',
  'leaveBalances',
  'leaveRequests',
  'performanceReviews',
  'staffAttendance',
  'certifications',
  'documents',
  'employmentRecords',
  'qualifications',
  'schedules',
  'assignments',
  'availability',
  'originalSubstitutions',
  'substituteAssignments',
  'duties',
];

async function teacherRelationCounts(teacherId) {
  const counts = {};
  for (const key of TEACHER_RELATIONS) {
    const delegate = prisma[key];
    if (!delegate || typeof delegate.count !== 'function') continue;
    try {
      counts[key] = await delegate.count({ where: { teacherId } });
    } catch {
      /* relation uses a different foreign key; ignore */
    }
  }
  return counts;
}

const GUARDIAN_RELATIONS = ['students', 'messageRecipients'];

async function guardianRelationCounts(guardianId) {
  const counts = {};
  for (const key of GUARDIAN_RELATIONS) {
    const delegate = prisma[key];
    if (!delegate || typeof delegate.count !== 'function') continue;
    try {
      counts[key] = await delegate.count({ where: { guardianId } });
    } catch {
      /* ignore */
    }
  }
  return counts;
}

function groupByPhone(rows) {
  const map = new Map();
  for (const row of rows) {
    const key = normalizePhone(row.phone);
    if (!key) continue;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(row);
  }
  return [...map.entries()].filter(([, rows]) => rows.length > 1);
}

async function repairTeachers() {
  const teachers = await prisma.teacher.findMany({
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      schoolId: true,
      firstName: true,
      lastName: true,
      email: true,
      phone: true,
      userId: true,
      createdAt: true,
    },
  });

  const guardianEmails = new Set(
    (await prisma.guardian.findMany({ where: { email: { not: null } }, select: { email: true } }))
      .map((g) => (g.email ? g.email.trim().toLowerCase() : ''))
      .filter(Boolean),
  );

  const groups = groupByPhone(teachers);
  console.log(`teacher phone groups with duplicates: ${groups.length}`);

  for (const [phone, rows] of groups) {
    // Prefer the record whose email also appears on a guardian record: that is
    // usually the genuine person (the same human is a parent and a teacher).
    // Fall back to the oldest record.
    const ordered = [...rows].sort((a, b) => {
      const aMatch = a.email && guardianEmails.has(a.email.trim().toLowerCase()) ? 1 : 0;
      const bMatch = b.email && guardianEmails.has(b.email.trim().toLowerCase()) ? 1 : 0;
      if (aMatch !== bMatch) return bMatch - aMatch;
      return a.createdAt - b.createdAt;
    });
    const [survivor, ...duplicates] = ordered;
    console.log(
      `\n${phone}: keep ${survivor.firstName} ${survivor.lastName} <${survivor.email ?? 'no email'}> (${survivor.id})`,
    );

    for (const duplicate of duplicates) {
      const sameName =
        duplicate.firstName.trim().toLowerCase() === survivor.firstName.trim().toLowerCase() &&
        duplicate.lastName.trim().toLowerCase() === survivor.lastName.trim().toLowerCase();
      const counts = await teacherRelationCounts(duplicate.id);
      const owned = Object.entries(counts).filter(([, count]) => count > 0);

      const blockers = [];
      if (!sameName) blockers.push('different name');
      if (duplicate.userId) blockers.push(`linked user ${duplicate.userId}`);
      if (owned.length) blockers.push(owned.map(([k, v]) => `${k}:${v}`).join(', '));

      if (blockers.length) {
        console.log(`  SKIP ${duplicate.id} <${duplicate.email ?? 'no email'}> -> ${blockers.join('; ')}`);
        continue;
      }

      console.log(`  ${dryRun ? 'WOULD MERGE' : 'MERGE'} ${duplicate.id} <${duplicate.email ?? 'no email'}>`);

      if (dryRun) continue;

      await prisma.$transaction(async (tx) => {
        await tx.staffEmployment.updateMany({
          where: { teacherId: duplicate.id },
          data: { teacherId: survivor.id },
        });
        await tx.teacher.delete({ where: { id: duplicate.id } });
      });
    }
  }
}

async function repairGuardians() {
  const guardians = await prisma.guardian.findMany({
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      email: true,
      phone: true,
      userId: true,
      createdAt: true,
    },
  });

  const groups = groupByPhone(guardians);
  console.log(`\nguardian phone groups with duplicates: ${groups.length}`);

  for (const [phone, rows] of groups) {
    const [survivor, ...duplicates] = rows;
    console.log(
      `\n${phone}: keep ${survivor.firstName} ${survivor.lastName} (${survivor.id})`,
    );
    for (const duplicate of duplicates) {
      const sameName =
        duplicate.firstName.trim().toLowerCase() === survivor.firstName.trim().toLowerCase() &&
        duplicate.lastName.trim().toLowerCase() === survivor.lastName.trim().toLowerCase();
      const counts = await guardianRelationCounts(duplicate.id);
      const owned = Object.entries(counts).filter(([, count]) => count > 0);
      const blockers = [];
      if (!sameName) blockers.push('different name');
      if (duplicate.userId) blockers.push(`linked user ${duplicate.userId}`);
      if (owned.length) blockers.push(owned.map(([k, v]) => `${k}:${v}`).join(', '));
      if (blockers.length) {
        console.log(`  SKIP ${duplicate.id} -> ${blockers.join('; ')}`);
        continue;
      }
      console.log(`  ${dryRun ? 'WOULD MERGE' : 'MERGE'} ${duplicate.id}`);
      if (!dryRun) {
        await prisma.guardian.delete({ where: { id: duplicate.id } });
      }
    }
  }
}

async function normalizePhones() {
  console.log(`\n${dryRun ? '[dry run] ' : ''}normalising stored phone numbers`);
  for (const model of ['teacher', 'guardian']) {
    const rows = await prisma[model].findMany({ select: { id: true, phone: true } });
    let changed = 0;
    for (const row of rows) {
      if (!row.phone) continue;
      const normalized = normalizePhone(row.phone);
      if (normalized === row.phone) continue;
      changed += 1;
      if (!dryRun) {
        await prisma[model].update({ where: { id: row.id }, data: { phone: normalized } });
      }
    }
    console.log(`  ${model}: ${changed} number(s) ${dryRun ? 'would be normalised' : 'normalised'}`);
  }
}

async function main() {
  await repairTeachers();
  await repairGuardians();
  // Normalise after merging so the unique indexes compare canonical values.
  await normalizePhones();
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
