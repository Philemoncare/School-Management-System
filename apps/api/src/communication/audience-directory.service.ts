import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AudienceConfig } from './audience-resolver.service';
import { resolveGuardianAudience } from '../common/utils/guardian-audience';

/**
 * Resolves a broadcast audience into two delivery rails:
 *
 * - portal users, who can receive in-app/push notifications; and
 * - contact records (staff, teachers, guardians) that a school has registered
 *   even when the person has never been given a login account.
 *
 * Schools commonly import students, guardians and staff before creating portal
 * accounts. Counting only `User` rows made those people invisible: a class of
 * twenty students showed zero recipients and a staff list showed nobody. This
 * resolver keeps the real school records in the count and tells the composer
 * exactly which delivery channels can reach them.
 */

export type DirectoryAudienceType =
  | 'ALL'
  | 'STUDENTS'
  | 'PARENTS'
  | 'GUARDIANS'
  | 'TEACHERS'
  | 'STAFF'
  | 'CLASS'
  | 'DEPARTMENT'
  | 'ROLE';

export interface DirectoryContact {
  key: string;
  name: string;
  email: string | null;
  phone: string | null;
  kind: 'STAFF' | 'TEACHER' | 'GUARDIAN';
  userId: string | null;
  detail: string | null;
  guardianId?: string | null;
}

export interface AudienceDirectory {
  type: DirectoryAudienceType;
  /** Number of unique people in the audience. */
  count: number;
  /** People who can receive in-app/push because they have a portal account. */
  portalUsers: number;
  /** Contact records that must be reached by email/SMS. */
  contactOnly: number;
  userIds: string[];
  portalEmails: string[];
  portalPhones: string[];
  contacts: DirectoryContact[];
  byChannel: {
    IN_APP: number;
    WEBSOCKET: number;
    EMAIL: number;
    SMS: number;
  };
  deliverable: boolean;
  notes: string[];
  requestedChannels: string[];
}

export interface ContactCampaignRow {
  name: string;
  email: string | null;
  phone: string | null;
  channel: 'EMAIL' | 'SMS';
  guardianId?: string | null;
}

interface PersonBucket {
  userIds: Set<string>;
  people: Set<string>;
  contactOnlyKeys: Set<string>;
  contacts: Map<string, DirectoryContact>;
  /** Every reachable address/number in the audience (portal + contact). */
  userEmails: Set<string>;
  userPhones: Set<string>;
  /** Addresses/numbers owned by portal accounts, used to avoid double sends. */
  portalEmailSet: Set<string>;
  portalPhoneSet: Set<string>;
}

const VALID_TYPES: DirectoryAudienceType[] = [
  'ALL',
  'STUDENTS',
  'PARENTS',
  'GUARDIANS',
  'TEACHERS',
  'STAFF',
  'CLASS',
  'DEPARTMENT',
  'ROLE',
];

const normalizeEmail = (value: unknown): string | null => {
  const email = String(value ?? '').trim().toLowerCase();
  return email.includes('@') ? email : null;
};

const normalizePhone = (value: unknown): string | null => {
  const digits = String(value ?? '').replace(/[^\d]/g, '');
  return digits.length >= 9 ? digits : null;
};

const normalizeName = (value: unknown): string =>
  String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

const identityFor = (contact: {
  email?: unknown;
  phone?: unknown;
  name?: unknown;
}): string => {
  const phone = normalizePhone(contact.phone);
  if (phone) return `phone:${phone}`;
  const email = normalizeEmail(contact.email);
  if (email) return `email:${email}`;
  return `name:${normalizeName(contact.name)}`;
};

@Injectable()
export class AudienceDirectoryService {
  private readonly logger = new Logger(AudienceDirectoryService.name);

  constructor(private readonly prisma: PrismaService) {}

  async resolve(
    schoolId: string,
    config: AudienceConfig,
    options: { channels?: string[] } = {},
  ): Promise<AudienceDirectory> {
    const type = String(config?.type ?? '').toUpperCase() as DirectoryAudienceType;
    if (!VALID_TYPES.includes(type)) {
      throw new BadRequestException('Select a supported audience type.');
    }

    const classIds = Array.from(
      new Set(
        [...(config.classIds ?? []), config.classId].filter(
          (value): value is string => Boolean(value),
        ),
      ),
    );
    if (type === 'CLASS' && classIds.length === 0) {
      throw new BadRequestException('Select at least one class.');
    }
    if (type === 'DEPARTMENT' && !config.departmentId) {
      throw new BadRequestException('Select a department.');
    }
    if (type === 'ROLE' && !config.roleId) {
      throw new BadRequestException('Select a role.');
    }

    const bucket: PersonBucket = {
      userIds: new Set<string>(),
      people: new Set<string>(),
      contactOnlyKeys: new Set<string>(),
      contacts: new Map<string, DirectoryContact>(),
      userEmails: new Set<string>(),
      userPhones: new Set<string>(),
      portalEmailSet: new Set<string>(),
      portalPhoneSet: new Set<string>(),
    };

    const [memberships, schoolUsers] = await Promise.all([
      this.prisma.schoolMembership.findMany({
        where: { schoolId, status: 'ACTIVE' },
        select: { userId: true },
      }),
      this.prisma.user.findMany({
        where: {
          OR: [
            { memberships: { some: { schoolId, status: 'ACTIVE' } } },
            { studentProfile: { schoolId } },
            { teacherProfile: { schoolId } },
            { staffProfile: { schoolId } },
            {
              guardianProfile: {
                students: { some: { student: { schoolId } } },
              },
            },
          ],
        },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          phone: true,
        },
      }),
    ]);

    const memberByUserId = new Map<string, (typeof schoolUsers)[number]>();
    const memberByEmail = new Map<string, (typeof schoolUsers)[number]>();
    const memberByPhone = new Map<string, (typeof schoolUsers)[number]>();
    for (const user of schoolUsers) {
      memberByUserId.set(user.id, user);
      const email = normalizeEmail(user.email);
      if (email) memberByEmail.set(email, user);
      const phone = normalizePhone(user.phone);
      if (phone) memberByPhone.set(phone, user);
    }

    const addPortalUser = (userId: string | null | undefined) => {
      if (!userId) return false;
      bucket.userIds.add(userId);
      bucket.people.add(`user:${userId}`);
      const user = memberByUserId.get(userId);
      const email = normalizeEmail(user?.email);
      const phone = normalizePhone(user?.phone);
      if (email) {
        bucket.userEmails.add(email);
        bucket.portalEmailSet.add(email);
      }
      if (phone) {
        bucket.userPhones.add(phone);
        bucket.portalPhoneSet.add(phone);
      }
      return true;
    };

    const addContact = (
      contact: DirectoryContact,
      options: { countAsPerson?: boolean } = {},
    ) => {
      const key = contact.key || identityFor(contact);
      const existing = bucket.contacts.get(key);
      const merged: DirectoryContact = existing
        ? {
            ...existing,
            email: existing.email || contact.email,
            phone: existing.phone || contact.phone,
            userId: existing.userId || contact.userId,
            detail: existing.detail || contact.detail,
          }
        : { ...contact, key };
      bucket.contacts.set(key, merged);

      const isPortal = Boolean(
        merged.userId && bucket.userIds.has(merged.userId),
      );
      if (!isPortal) bucket.contactOnlyKeys.add(key);
      if (options.countAsPerson) {
        bucket.people.add(isPortal ? `user:${merged.userId}` : key);
      }

      const email = normalizeEmail(merged.email);
      if (email) bucket.userEmails.add(email);
      const phone = normalizePhone(merged.phone);
      if (phone) bucket.userPhones.add(phone);

      return key;
    };

    const personKeyFor = (record: any, matchedUser?: any): string => {
      if (matchedUser?.id) return `user:${matchedUser.id}`;
      const phone = normalizePhone(record.phone);
      if (phone) return `phone:${phone}`;
      const email = normalizeEmail(record.email);
      if (email) return `email:${email}`;
      return `name:${normalizeName(
        `${record.firstName ?? ''} ${record.lastName ?? ''}`,
      )}`;
    };

    const matchUser = (record: any) => {
      if (record.userId && memberByUserId.has(record.userId)) {
        return memberByUserId.get(record.userId);
      }
      const email = normalizeEmail(record.email ?? record.user?.email);
      if (email && memberByEmail.has(email)) return memberByEmail.get(email);
      const phone = normalizePhone(record.phone ?? record.user?.phone);
      if (phone && memberByPhone.has(phone)) return memberByPhone.get(phone);
      if (record.userId) return memberByUserId.get(record.userId) ?? record.user;
      return record.user ?? null;
    };

    const addStaffLike = (
      record: any,
      kind: 'STAFF' | 'TEACHER',
      detail?: string | null,
    ) => {
      const matched = matchUser(record);
      const name =
        `${record.firstName ?? ''} ${record.lastName ?? ''}`.trim() || kind;
      if (matched?.id) {
        addPortalUser(matched.id);
        return;
      }
      bucket.people.add(personKeyFor(record, null));
      addContact(
        {
          key: identityFor({ phone: record.phone, email: record.email, name }),
          name,
          email: normalizeEmail(record.email ?? record.user?.email),
          phone: normalizePhone(record.phone ?? record.user?.phone),
          kind,
          userId: null,
          detail:
            detail ?? record.designation ?? record.department?.name ?? null,
        },
        { countAsPerson: false },
      );
    };

    if (type === 'ROLE') {
      const rows = await this.prisma.userRole.findMany({
        where: { schoolId, roleId: config.roleId },
        select: {
          userId: true,
          user: { select: { id: true, email: true, phone: true } },
        },
      });
      for (const row of rows) {
        addPortalUser(row.user?.id ?? row.userId);
      }
      return this.finish(type, bucket, options, {
        notes:
          rows.length === 0
            ? ['No portal accounts currently hold this role. Assign the role to a person with an account first.']
            : [],
      });
    }

    if (type === 'DEPARTMENT' || type === 'STAFF' || type === 'TEACHERS') {
      const departmentId = config.departmentId;
      const includeTeachers =
        type === 'TEACHERS' || type === 'DEPARTMENT';
      const includeAllStaff = type === 'STAFF' || type === 'DEPARTMENT';

      const staffWhere: any = {
        schoolId,
        status: 'ACTIVE',
        ...(departmentId ? { departmentId } : {}),
      };

      if (type === 'TEACHERS') {
        staffWhere.OR = [
          { designation: { contains: 'teacher', mode: 'insensitive' } },
          {
            position: {
              is: { name: { contains: 'teacher', mode: 'insensitive' } },
            },
          },
        ];
      }

      const [staff, teachers] = await Promise.all([
        includeAllStaff || type === 'TEACHERS'
          ? this.prisma.staff.findMany({
              where: staffWhere,
              select: {
                id: true,
                userId: true,
                firstName: true,
                lastName: true,
                email: true,
                phone: true,
                designation: true,
                department: { select: { name: true } },
              },
            })
          : Promise.resolve([]),
        includeTeachers
          ? this.prisma.teacher.findMany({
              where: {
                schoolId,
                status: 'ACTIVE',
                ...(departmentId ? { departmentId } : {}),
              },
              select: {
                id: true,
                userId: true,
                firstName: true,
                lastName: true,
                email: true,
                phone: true,
                department: { select: { name: true } },
              },
            })
          : Promise.resolve([]),
      ]);

      for (const record of staff) addStaffLike(record, 'STAFF');
      for (const record of teachers) addStaffLike(record, 'TEACHER');

      return this.finish(type, bucket, options, {
        notes: this.staffNotes(type, bucket),
      });
    }

    if (type === 'PARENTS') {
      const guardians = await resolveGuardianAudience(this.prisma, schoolId, {
        type: classIds.length ? 'CLASS' : 'ALL',
        classIds,
        sectionId: config.sectionId,
      });
      for (const guardian of guardians.guardians) {
        if (guardian.userId) addPortalUser(guardian.userId);
        addContact(
          {
            key: identityFor({
              phone: guardian.phone,
              email: guardian.email,
              name: guardian.name,
            }),
            name: guardian.name,
            email: normalizeEmail(guardian.email),
            phone: normalizePhone(guardian.phone),
            kind: 'GUARDIAN',
            userId: guardian.userId,
            guardianId: guardian.guardianId,
            detail:
              guardian.studentCount === 1
                ? 'Guardian of 1 student'
                : `Guardian of ${guardian.studentCount} students`,
          },
          { countAsPerson: true },
        );
      }
      const notes: string[] = [];
      if (guardians.withPortalAccount === 0 && guardians.total > 0) {
        notes.push(
          `${guardians.total} guardian${guardians.total === 1 ? '' : 's'} have no portal account. Email and SMS use their saved contact details.`,
        );
      }
      return this.finish(type, bucket, options, {
        peopleCount: guardians.total,
        notes,
      });
    }

    // STUDENTS, CLASS and ALL all start from the same student population.
    const students = await this.prisma.student.findMany({
      where: {
        schoolId,
        status: 'ACTIVE',
        ...((type === 'CLASS' || (type === 'STUDENTS' && classIds.length > 0))
          ? {
              enrollments: {
                some: {
                  schoolId,
                  status: 'ACTIVE',
                  classId: { in: classIds },
                  ...(config.sectionId ? { sectionId: config.sectionId } : {}),
                },
              },
            }
          : {}),
      },
      select: {
        id: true,
        userId: true,
        firstName: true,
        lastName: true,
        user: { select: { id: true, email: true, phone: true } },
        guardians: {
          select: {
            guardian: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                email: true,
                phone: true,
                userId: true,
                user: { select: { id: true, email: true, phone: true } },
              },
            },
          },
        },
      },
    });

    let studentsWithoutAccount = 0;
    let guardianContacts = 0;
    for (const student of students) {
      const matchedUser = matchUser(student);
      const accountId = student.userId ?? matchedUser?.id ?? null;
      if (accountId) addPortalUser(accountId);
      bucket.people.add(
        accountId ? `user:${accountId}` : `student:${student.id}`,
      );
      if (!accountId) studentsWithoutAccount += 1;

      for (const link of student.guardians ?? []) {
        const guardian = link.guardian;
        if (!guardian) continue;
        guardianContacts += 1;
        const guardianUserId = guardian.userId ?? guardian.user?.id ?? null;
        if (type === 'ALL' && guardianUserId) addPortalUser(guardianUserId);
        addContact(
          {
            key: identityFor({
              phone: guardian.phone ?? guardian.user?.phone,
              email: guardian.email ?? guardian.user?.email,
              name: `${guardian.firstName ?? ''} ${guardian.lastName ?? ''}`,
            }),
            name:
              `${guardian.firstName ?? ''} ${guardian.lastName ?? ''}`.trim() ||
              'Guardian',
            email: normalizeEmail(guardian.email ?? guardian.user?.email),
            phone: normalizePhone(guardian.phone ?? guardian.user?.phone),
            kind: 'GUARDIAN',
            userId: guardianUserId,
            guardianId: guardian.id,
            detail: `Guardian of ${student.firstName} ${student.lastName}`.trim(),
          },
          { countAsPerson: type === 'ALL' },
        );
      }
    }

    if (type === 'ALL') {
      const [allStaff, allTeachers] = await Promise.all([
        this.prisma.staff.findMany({
          where: { schoolId, status: 'ACTIVE' },
          select: {
            id: true,
            userId: true,
            firstName: true,
            lastName: true,
            email: true,
            phone: true,
            designation: true,
            department: { select: { name: true } },
          },
        }),
        this.prisma.teacher.findMany({
          where: { schoolId, status: 'ACTIVE' },
          select: {
            id: true,
            userId: true,
            firstName: true,
            lastName: true,
            email: true,
            phone: true,
            department: { select: { name: true } },
          },
        }),
      ]);
      for (const record of allStaff) addStaffLike(record, 'STAFF');
      for (const record of allTeachers) addStaffLike(record, 'TEACHER');
      for (const membership of memberships) addPortalUser(membership.userId);
    }

    const notes: string[] = [];
    if (studentsWithoutAccount > 0) {
      notes.push(
        `${studentsWithoutAccount} of ${students.length} student${students.length === 1 ? '' : 's'} have no portal account. Email and SMS reach their guardians where contact details exist.`,
      );
    }
    if (
      studentsWithoutAccount > 0 &&
      students.length > 0 &&
      guardianContacts === 0
    ) {
      notes.push(
        'No guardian contact details are linked to these students, so only portal accounts can be reached.',
      );
    }

    return this.finish(type, bucket, options, {
      ...(type === 'ALL' ? {} : { peopleCount: students.length }),
      notes,
    });
  }

  private staffNotes(type: DirectoryAudienceType, bucket: PersonBucket): string[] {
    if (bucket.people.size === 0) {
      return [
        type === 'TEACHERS'
          ? 'No teaching staff records yet. Add a teacher or a staff record designated as a teacher.'
          : 'No staff records yet. Add staff from the staff directory.',
      ];
    }
    if (bucket.contactOnlyKeys.size === 0) return [];
    return [
      `${bucket.contactOnlyKeys.size} of ${bucket.people.size} ${type === 'TEACHERS' ? 'teaching staff' : 'staff'} have no portal account. Email and SMS use the contact details on their staff record.`,
    ];
  }

  private finish(
    type: DirectoryAudienceType,
    bucket: PersonBucket,
    options: { channels?: string[] },
    overrides: { peopleCount?: number; notes?: string[] } = {},
  ): AudienceDirectory {
    const requestedChannels = (
      Array.isArray(options.channels) && options.channels.length > 0
        ? options.channels
        : ['IN_APP']
    ).map((channel) => String(channel).toUpperCase());

    const count = overrides.peopleCount ?? bucket.people.size;
    const portalUsers = bucket.userIds.size;
    const byChannel = {
      IN_APP: bucket.userIds.size,
      WEBSOCKET: bucket.userIds.size,
      EMAIL: bucket.userEmails.size,
      SMS: bucket.userPhones.size,
    };

    const deliverable = requestedChannels.some((channel) => {
      if (channel === 'IN_APP' || channel === 'WEBSOCKET') return byChannel.IN_APP > 0;
      if (channel === 'EMAIL') return byChannel.EMAIL > 0;
      if (channel === 'SMS') return byChannel.SMS > 0;
      return false;
    });

    const notes = [...(overrides.notes ?? [])];
    if (bucket.contactOnlyKeys.size > 0 && byChannel.IN_APP === 0 && !deliverable) {
      notes.push(
        'No one in this audience has a portal account, so in-app and push notifications cannot be delivered. Choose Email or SMS to reach their saved contact details.',
      );
    }

    return {
      type,
      count,
      portalUsers,
      contactOnly: Math.max(0, count - portalUsers),
      userIds: Array.from(bucket.userIds),
      portalEmails: Array.from(bucket.portalEmailSet),
      portalPhones: Array.from(bucket.portalPhoneSet),
      contacts: Array.from(bucket.contacts.values()),
      byChannel,
      deliverable,
      notes,
      requestedChannels,
    };
  }

  /**
   * Builds the per-channel contact rows the delivery rail should create. A
   * contact is skipped when the same address is already covered by a portal
   * user, which prevents a person with an account from receiving the same
   * email twice.
   */
  contactRows(
    directory: AudienceDirectory,
    channels: string[],
  ): ContactCampaignRow[] {
    const allowed = new Set(
      channels
        .map((channel) => String(channel).toUpperCase())
        .filter((channel) => channel === 'EMAIL' || channel === 'SMS'),
    );
    if (allowed.size === 0) return [];

    const portalEmails = new Set(directory.portalEmails);
    const portalPhones = new Set(directory.portalPhones);

    const rows: ContactCampaignRow[] = [];
    const seen = new Set<string>();
    for (const contact of directory.contacts) {
      const email = normalizeEmail(contact.email);
      const phone = normalizePhone(contact.phone);
      for (const channel of allowed) {
        if (channel === 'EMAIL') {
          if (!email || portalEmails.has(email)) continue;
          const key = `EMAIL:${email}`;
          if (seen.has(key)) continue;
          seen.add(key);
          rows.push({
            name: contact.name,
            email,
            phone: null,
            channel: 'EMAIL',
            guardianId: contact.guardianId ?? null,
          });
        } else {
          if (!phone || portalPhones.has(phone)) continue;
          const key = `SMS:${phone}`;
          if (seen.has(key)) continue;
          seen.add(key);
          rows.push({
            name: contact.name,
            email: null,
            phone,
            channel: 'SMS',
            guardianId: contact.guardianId ?? null,
          });
        }
      }
    }
    return rows;
  }
}
