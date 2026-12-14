import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

/**
 * Resolves the guardians a school can address with a message.
 *
 * A guardian exists independently of a portal account: most guardians a school
 * imports only have a name and a phone/email stored on the `Guardian` record
 * and no `userId`. The standard Communication pipeline is keyed on `User`, so
 * it silently drops those people. This resolver therefore returns the contact
 * details themselves and only uses the linked account for the in-app channel.
 */

export type GuardianAudienceType = 'ALL' | 'CLASS' | 'STUDENT';

export interface GuardianAudienceFilter {
  type?: GuardianAudienceType | string;
  classId?: string;
  classIds?: string[];
  sectionId?: string;
  studentId?: string;
}

export interface GuardianContact {
  guardianId: string;
  userId: string | null;
  name: string;
  phone: string | null;
  email: string | null;
  studentCount: number;
}

export interface GuardianAudienceSummary {
  guardians: GuardianContact[];
  total: number;
  withPhone: number;
  withEmail: number;
  withPortalAccount: number;
}

const AUDIENCE_TYPES: GuardianAudienceType[] = ['ALL', 'CLASS', 'STUDENT'];

/**
 * Imported guardian rows sometimes contain placeholder values such as "17"
 * instead of a real phone number. Only treat values with enough digits to be
 * dialable as phones so recipient counts match what the SMS provider can send.
 */
function validPhone(value: unknown): string | null {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  const digits = raw.replace(/[^\d]/g, '');
  return digits.length >= 9 ? raw : null;
}

export async function resolveGuardianAudience(
  prisma: PrismaService | any,
  schoolId: string,
  filter: GuardianAudienceFilter = {},
): Promise<GuardianAudienceSummary> {
  const type = String(filter.type ?? 'ALL').toUpperCase() as GuardianAudienceType;
  if (!AUDIENCE_TYPES.includes(type)) {
    throw new BadRequestException('Select a valid guardian audience.');
  }

  const studentWhere: Record<string, any> = { schoolId };

  if (type === 'STUDENT') {
    if (!filter.studentId) {
      throw new BadRequestException('Select the student whose guardians should receive this message.');
    }
    const student = await prisma.student.findFirst({
      where: { id: filter.studentId, schoolId },
      select: { id: true },
    });
    if (!student) throw new BadRequestException('Select a student from this school.');
    studentWhere.id = filter.studentId;
  }

  if (type === 'CLASS') {
    const classIds = Array.from(
      new Set(
        [...(filter.classIds ?? []), filter.classId].filter(
          (value): value is string => Boolean(value),
        ),
      ),
    );
    if (classIds.length === 0) {
      throw new BadRequestException(
        'Select at least one class whose guardians should receive this message.',
      );
    }
    const classes = await prisma.class.findMany({
      where: { id: { in: classIds }, schoolId },
      select: { id: true },
    });
    if (classes.length !== classIds.length) {
      throw new BadRequestException('Select classes from this school.');
    }
    if (filter.sectionId) {
      if (classIds.length !== 1) {
        throw new BadRequestException('Choose one class before selecting a section.');
      }
      const section = await prisma.section.findFirst({
        where: { id: filter.sectionId, classId: classIds[0] },
        select: { id: true },
      });
      if (!section) throw new BadRequestException('Select a section that belongs to the class.');
    }
    studentWhere.enrollments = {
      some: {
        schoolId,
        classId: { in: classIds },
        status: 'ACTIVE',
        ...(filter.sectionId ? { sectionId: filter.sectionId } : {}),
      },
    };
  }

  const rowFilter: Record<string, any> = {
    students: { some: { student: studentWhere } },
  };
  if (type === 'STUDENT') {
    rowFilter.students = { some: { studentId: filter.studentId } };
  }

  const guardians = await prisma.guardian.findMany({
    where: rowFilter,
    select: {
      id: true,
      firstName: true,
      lastName: true,
      phone: true,
      email: true,
      userId: true,
      user: { select: { id: true, phone: true, email: true, firstName: true, lastName: true } },
      _count: { select: { students: true } },
    },
    orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
  });

  const contacts: GuardianContact[] = guardians.map((guardian: any) => ({
    guardianId: guardian.id,
    userId: guardian.user?.id ?? guardian.userId ?? null,
    name: `${guardian.firstName || ''} ${guardian.lastName || ''}`.trim() || 'Guardian',
    // The guardian's own record is authoritative; a linked account is only a
    // fallback because the school may have updated one and not the other.
    phone: validPhone(guardian.phone || guardian.user?.phone),
    email: (guardian.email || guardian.user?.email || '').trim().toLowerCase() || null,
    studentCount: guardian._count?.students ?? 0,
  }));

  return {
    guardians: contacts,
    total: contacts.length,
    withPhone: contacts.filter((contact) => contact.phone).length,
    withEmail: contacts.filter((contact) => contact.email).length,
    withPortalAccount: contacts.filter((contact) => contact.userId).length,
  };
}
