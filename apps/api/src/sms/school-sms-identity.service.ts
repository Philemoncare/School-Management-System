import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, SmsSenderStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

/**
 * Central SMS/email identity for the platform-owned Arkesel and email accounts.
 *
 * There is exactly one Arkesel credential (the platform's). A school never
 * stores or supplies one. What a school owns is a short sender ID that the
 * Super Admin has registered under that central account, plus the display name
 * used on email. This service is the single place that decides whether a school
 * is allowed to send, and which identity it may present.
 */

/** Arkesel accepts 3-11 alphanumeric characters for an alphanumeric sender ID. */
const SENDER_ID_PATTERN = /^[A-Za-z0-9]{3,11}$/;

export function normalizeSenderId(value: string | null | undefined): string {
  return (value || '').trim().toUpperCase();
}

export function isValidSenderId(value: string | null | undefined): boolean {
  return SENDER_ID_PATTERN.test(normalizeSenderId(value));
}

export interface SenderResolution {
  ok: boolean;
  senderId?: string;
  code?: string;
  error?: string;
  brandName?: string;
  schoolName?: string;
}

export interface SchoolIdentityView {
  schoolId: string;
  schoolName: string;
  brandName: string | null;
  requestedSenderId: string | null;
  approvedSenderId: string | null;
  status: SmsSenderStatus;
  requestedAt: Date | null;
  approvedAt: Date | null;
  rejectedReason: string | null;
  emailFromName: string | null;
  emailFromAddress: string | null;
  canSendSms: boolean;
  /** There is an unanswered request (possibly on an already-approved school). */
  hasPendingRequest: boolean;
}

@Injectable()
export class SchoolSmsIdentityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** The identity a school may present, or a reason it cannot send at all. */
  async resolveSender(schoolId: string): Promise<SenderResolution> {
    const school = await this.prisma.school.findUnique({
      where: { id: schoolId },
      select: {
        id: true,
        name: true,
        brandName: true,
        smsSenderId: true,
        smsSenderStatus: true,
      },
    });

    if (!school) {
      return {
        ok: false,
        code: 'SCHOOL_NOT_FOUND',
        error: 'The school for this message no longer exists. Nothing was sent.',
      };
    }

    if (school.smsSenderStatus === SmsSenderStatus.APPROVED && school.smsSenderId) {
      return {
        ok: true,
        senderId: school.smsSenderId,
        brandName: school.brandName || school.name,
        schoolName: school.name,
      };
    }

    const display = school.brandName || school.name;
    return {
      ok: false,
      code: 'SENDER_NOT_APPROVED',
      brandName: display,
      schoolName: school.name,
      error:
        school.smsSenderStatus === SmsSenderStatus.PENDING
          ? `The SMS sender ID requested for ${display} is still awaiting approval. No message was sent.`
          : school.smsSenderStatus === SmsSenderStatus.REJECTED
            ? `The SMS sender ID requested for ${display} was rejected. No message was sent.`
            : `${display} has no approved SMS sender ID yet. No message was sent. Ask the platform administrator to approve one under the central Arkesel account.`,
    };
  }

  /**
   * Email display identity. Uses the school's verified address when the Super
   * Admin configured one, otherwise the platform from-address with the school's
   * name as the display name. No school-specific mail credentials are involved.
   */
  async emailIdentity(schoolId: string): Promise<{
    fromName?: string;
    fromAddress?: string;
  }> {
    const school = await this.prisma.school.findUnique({
      where: { id: schoolId },
      select: {
        name: true,
        brandName: true,
        emailFromName: true,
        emailFromAddress: true,
      },
    });
    if (!school) return {};
    const brand = school.brandName || school.name;
    return {
      fromName: school.emailFromName || `${brand} Administration`,
      fromAddress: school.emailFromAddress || undefined,
    };
  }

  async getIdentity(schoolId: string): Promise<SchoolIdentityView> {
    const school = await this.prisma.school.findUnique({
      where: { id: schoolId },
      select: {
        id: true,
        name: true,
        brandName: true,
        smsSenderId: true,
        smsSenderIdRequested: true,
        smsSenderStatus: true,
        smsSenderRequestedAt: true,
        smsSenderApprovedAt: true,
        smsSenderRejectedReason: true,
        emailFromName: true,
        emailFromAddress: true,
      },
    });
    if (!school) throw new NotFoundException('School not found');
    return this.toIdentityView(school);
  }

  /**
   * A school asks for a sender ID. This never grants permission to send: the
   * request stays PENDING until the Super Admin has registered the ID with
   * Arkesel and approved it here.
   */
  async requestIdentity(
    schoolId: string,
    input: {
      brandName?: string;
      senderId?: string;
      emailFromName?: string;
      emailFromAddress?: string;
    },
    actorId: string,
  ): Promise<SchoolIdentityView> {
    const school = await this.prisma.school.findUnique({
      where: { id: schoolId },
      select: {
        id: true,
        name: true,
        brandName: true,
        smsSenderId: true,
        smsSenderIdRequested: true,
        smsSenderStatus: true,
      },
    });
    if (!school) throw new NotFoundException('School not found');

    const brandName = input.brandName?.trim() || school.brandName || school.name;
    if (brandName.length > 120) {
      throw new BadRequestException('The preferred brand name is too long.');
    }

    const requested = input.senderId ? normalizeSenderId(input.senderId) : null;
    if (requested && !isValidSenderId(requested)) {
      throw new BadRequestException(
        'A sender ID must be 3-11 letters or digits and contain no spaces or symbols. Example: GREENWOOD.',
      );
    }

    const emailFromAddress = input.emailFromAddress?.trim() || null;
    if (
      emailFromAddress &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailFromAddress)
    ) {
      throw new BadRequestException('Enter a valid email from-address.');
    }

    const sameAsApproved =
      requested &&
      school.smsSenderStatus === SmsSenderStatus.APPROVED &&
      normalizeSenderId(school.smsSenderId) === requested;

    // A school that already has an approved identity keeps sending under it
    // while a new request is being reviewed. Only schools with no approved
    // identity at all become PENDING (and therefore blocked).
    const keepApproved =
      school.smsSenderStatus === SmsSenderStatus.APPROVED && Boolean(school.smsSenderId);

    const updated = await this.prisma.school.update({
      where: { id: schoolId },
      data: {
        brandName,
        ...(requested && !sameAsApproved
          ? {
              smsSenderIdRequested: requested,
              smsSenderStatus: keepApproved
                ? SmsSenderStatus.APPROVED
                : SmsSenderStatus.PENDING,
              smsSenderRequestedAt: new Date(),
              smsSenderRejectedReason: null,
            }
          : {}),
        ...(input.emailFromName !== undefined
          ? { emailFromName: input.emailFromName.trim() || null }
          : {}),
        ...(input.emailFromAddress !== undefined
          ? { emailFromAddress }
          : {}),
      },
      select: {
        id: true,
        name: true,
        brandName: true,
        smsSenderId: true,
        smsSenderIdRequested: true,
        smsSenderStatus: true,
        smsSenderRequestedAt: true,
        smsSenderApprovedAt: true,
        smsSenderRejectedReason: true,
        emailFromName: true,
        emailFromAddress: true,
      },
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: requested && !sameAsApproved
        ? 'SMS_SENDER_ID_REQUESTED'
        : 'SCHOOL_COMMUNICATION_IDENTITY_UPDATED',
      module: 'SMS',
      resourceId: schoolId,
      metadata: {
        brandName,
        requestedSenderId: requested,
        emailFromName: updated.emailFromName,
        emailFromAddress: updated.emailFromAddress,
      },
    });

    return this.toIdentityView(updated);
  }

  async listSenderIdentities(params: {
    status?: string;
    search?: string;
    take?: number;
  }) {
    const take = Math.min(200, Math.max(1, params.take ?? 100));
    const status = params.status?.trim().toUpperCase();
    if (status && !(status in SmsSenderStatus)) {
      throw new BadRequestException(
        `Unknown sender status "${params.status}". Expected one of: ${Object.keys(SmsSenderStatus).join(', ')}`,
      );
    }

    // A pending request can exist on an otherwise APPROVED school (it keeps
    // sending under the old ID while a new one is reviewed), so "PENDING" as a
    // filter means "has an unanswered request", derived after loading.
    const where: Prisma.SchoolWhereInput = {
      ...(params.search
        ? {
            OR: [
              { name: { contains: params.search, mode: 'insensitive' } },
              { brandName: { contains: params.search, mode: 'insensitive' } },
              { code: { contains: params.search, mode: 'insensitive' } },
              { smsSenderId: { contains: params.search, mode: 'insensitive' } },
              { smsSenderIdRequested: { contains: params.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [rows, statusGroups, totalSchools] = await Promise.all([
      this.prisma.school.findMany({
        where,
        orderBy: [{ smsSenderStatus: 'asc' }, { name: 'asc' }],
        take: 500,
        select: {
          id: true,
          name: true,
          code: true,
          status: true,
          brandName: true,
          smsSenderId: true,
          smsSenderIdRequested: true,
          smsSenderStatus: true,
          smsSenderRequestedAt: true,
          smsSenderApprovedAt: true,
          smsSenderRejectedReason: true,
          emailFromName: true,
          emailFromAddress: true,
          _count: { select: { students: true } },
        },
      }),
      this.prisma.school.groupBy({ by: ['smsSenderStatus'], _count: { _all: true } }),
      this.prisma.school.count(),
    ]);

    const statusCounts: Record<string, number> = {};
    for (const group of statusGroups) {
      statusCounts[group.smsSenderStatus] = group._count._all;
    }

    const views = rows.map((school) => ({
      ...this.toIdentityView(school),
      schoolCode: school.code,
      schoolStatus: school.status,
      studentCount: school._count.students,
    }));

    const filtered = views.filter((view) => {
      if (!status) return true;
      if (status === SmsSenderStatus.PENDING) return view.hasPendingRequest;
      if (status === SmsSenderStatus.APPROVED) return view.status === SmsSenderStatus.APPROVED;
      return view.status === status;
    });

    return {
      items: filtered.slice(0, take),
      statusCounts,
      totalSchools,
      awaitingApproval: views.filter((view) => view.hasPendingRequest).length,
    };
  }

  /**
   * Super Admin approval. A school may only send after this succeeds, and two
   * schools may never share one approved identity.
   */
  async reviewSenderIdentity(
    schoolId: string,
    input: {
      action: 'APPROVE' | 'REJECT' | 'UPDATE';
      senderId?: string;
      brandName?: string;
      reason?: string;
      emailFromName?: string;
      emailFromAddress?: string;
    },
    actorId: string,
  ) {
    const school = await this.prisma.school.findUnique({
      where: { id: schoolId },
      select: {
        id: true,
        name: true,
        brandName: true,
        smsSenderId: true,
        smsSenderIdRequested: true,
        smsSenderStatus: true,
      },
    });
    if (!school) throw new NotFoundException('School not found');

    const action = input.action;
    if (action === 'REJECT') {
      const reason = input.reason?.trim();
      if (!reason) {
        throw new BadRequestException('Give a reason so the school knows what to change.');
      }
      const updated = await this.prisma.school.update({
        where: { id: schoolId },
        data: {
          // A school that already has an approved identity keeps it and its
          // sending rights; only schools with nothing approved become REJECTED.
          ...(school.smsSenderStatus === SmsSenderStatus.APPROVED && school.smsSenderId
            ? {
                smsSenderIdRequested: school.smsSenderId,
                smsSenderRequestedAt: null,
                smsSenderStatus: SmsSenderStatus.APPROVED,
              }
            : {
                smsSenderIdRequested: null,
                smsSenderRequestedAt: null,
                smsSenderStatus: SmsSenderStatus.REJECTED,
              }),
          smsSenderRejectedReason: reason,
        },
        select: this.identitySelect(),
      });
      await this.audit.log({
        userId: actorId,
        schoolId,
        action: 'SMS_SENDER_ID_REJECTED',
        module: 'SMS',
        resourceId: schoolId,
        metadata: {
          requestedSenderId: school.smsSenderIdRequested,
          reason,
        },
      });
      return this.toIdentityView(updated);
    }

    const senderId = normalizeSenderId(input.senderId || school.smsSenderIdRequested);
    if (!isValidSenderId(senderId)) {
      throw new BadRequestException(
        'Approve a sender ID of 3-11 letters or digits. Register it with Arkesel first.',
      );
    }

    const clash = await this.prisma.school.findFirst({
      where: {
        id: { not: schoolId },
        OR: [
          { smsSenderId: senderId, smsSenderStatus: SmsSenderStatus.APPROVED },
          { smsSenderIdRequested: senderId },
        ],
      },
      select: { id: true, name: true },
    });
    if (clash) {
      throw new ConflictException(
        `The sender ID ${senderId} is already approved for ${clash.name}. Each school must have its own identity.`,
      );
    }

    const updated = await this.prisma.school.update({
      where: { id: schoolId },
      data: {
        smsSenderId: senderId,
        smsSenderIdRequested: senderId,
        smsSenderStatus: SmsSenderStatus.APPROVED,
        smsSenderApprovedAt: new Date(),
        smsSenderRejectedReason: null,
        ...(input.brandName !== undefined
          ? { brandName: input.brandName.trim() || school.brandName }
          : {}),
        ...(input.emailFromName !== undefined
          ? { emailFromName: input.emailFromName.trim() || null }
          : {}),
        ...(input.emailFromAddress !== undefined
          ? { emailFromAddress: input.emailFromAddress.trim() || null }
          : {}),
      },
      select: this.identitySelect(),
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: action === 'UPDATE' ? 'SMS_SENDER_ID_UPDATED' : 'SMS_SENDER_ID_APPROVED',
      module: 'SMS',
      resourceId: schoolId,
      metadata: {
        senderId,
        previousSenderId: school.smsSenderId,
        brandName: updated.brandName,
      },
    });

    return this.toIdentityView(updated);
  }

  /** Platform-wide SMS counts, per-school breakdown and credit usage. */
  async platformSmsUsage(from?: string, to?: string) {
    const date = this.dateRange(from, to);
    const [
      deliveries,
      guardianRecipients,
      totalSchools,
      approvedSchools,
      senderRequests,
    ] =
      await Promise.all([
        this.prisma.notificationDelivery.findMany({
          where: {
            channel: 'SMS',
            ...(date ? { notification: { createdAt: date } } : {}),
          },
          select: {
            status: true,
            smsCreditsCost: true,
            smsSenderId: true,
            sentAt: true,
            deliveredAt: true,
            failedAt: true,
            notification: {
              select: {
                schoolId: true,
                school: { select: { name: true, code: true, brandName: true } },
              },
            },
          },
        }),
        this.prisma.guardianMessageRecipient.findMany({
          where: {
            channel: 'SMS',
            ...(date ? { message: { createdAt: date } } : {}),
          },
          select: {
            status: true,
            smsCreditsCost: true,
            smsSenderId: true,
            sentAt: true,
            deliveredAt: true,
            failedAt: true,
            message: {
              select: {
                schoolId: true,
                school: { select: { name: true, code: true, brandName: true } },
              },
            },
          },
        }),
        this.prisma.school.count(),
        this.prisma.school.count({
          where: {
            smsSenderStatus: SmsSenderStatus.APPROVED,
            smsSenderId: { not: null },
          },
        }),
        this.prisma.school.findMany({
          select: {
            smsSenderStatus: true,
            smsSenderId: true,
            smsSenderIdRequested: true,
            smsSenderRequestedAt: true,
          },
        }),
      ]);

    const summary = this.summarize([...deliveries, ...guardianRecipients]);

    const bySchool = new Map<
      string,
      {
        schoolId: string;
        schoolName: string;
        schoolCode: string | null;
        total: number;
        accepted: number;
        delivered: number;
        failed: number;
        pending: number;
        creditsUsed: number;
        senderIds: Set<string>;
      }
    >();

    const add = (
      schoolId: string | null | undefined,
      school: { name: string; code: string; brandName: string | null } | null | undefined,
      row: { status: string; smsCreditsCost: number | null; smsSenderId: string | null },
    ) => {
      if (!schoolId || !school) return;
      const entry =
        bySchool.get(schoolId) || {
          schoolId,
          schoolName: school.brandName || school.name,
          schoolCode: school.code,
          total: 0,
          accepted: 0,
          delivered: 0,
          failed: 0,
          pending: 0,
          creditsUsed: 0,
          senderIds: new Set<string>(),
        };
      entry.total += 1;
      entry.creditsUsed += row.smsCreditsCost || 0;
      if (row.status === 'DELIVERED') {
        entry.delivered += 1;
        entry.accepted += 1;
      } else if (row.status === 'SENT') {
        entry.accepted += 1;
      } else if (row.status === 'FAILED') {
        entry.failed += 1;
      } else {
        entry.pending += 1;
      }
      if (row.smsSenderId) entry.senderIds.add(row.smsSenderId);
      bySchool.set(schoolId, entry);
    };

    for (const row of deliveries) {
      add(row.notification?.schoolId, row.notification?.school, row);
    }
    for (const row of guardianRecipients) {
      add(row.message?.schoolId, row.message?.school, row);
    }

    return {
      ...summary,
      totalSchools,
      approvedSchools,
      awaitingSenderApproval: senderRequests.filter(
        (school) =>
          school.smsSenderStatus === SmsSenderStatus.PENDING ||
          (school.smsSenderStatus === SmsSenderStatus.APPROVED &&
            Boolean(school.smsSenderId) &&
            normalizeSenderId(school.smsSenderIdRequested) !==
              normalizeSenderId(school.smsSenderId)),
      ).length,
      schools: Array.from(bySchool.values())
        .map(({ senderIds, ...entry }) => ({
          ...entry,
          senderIds: Array.from(senderIds),
        }))
        .sort((a, b) => b.total - a.total),
    };
  }

  /**
   * One school's SMS usage and delivery breakdown. Tenant-scoped by construction:
   * both queries are filtered by the authenticated school ID.
   */
  async schoolSmsUsage(schoolId: string, from?: string, to?: string) {
    const date = this.dateRange(from, to);
    const [notificationDeliveries, guardianRecipients] = await Promise.all([
      this.prisma.notificationDelivery.findMany({
        where: {
          channel: 'SMS',
          notification: { schoolId, ...(date ? { createdAt: date } : {}) },
        },
        select: {
          status: true,
          smsCreditsCost: true,
          smsSenderId: true,
          sentAt: true,
          deliveredAt: true,
          failedAt: true,
        },
      }),
      this.prisma.guardianMessageRecipient.findMany({
        where: {
          channel: 'SMS',
          message: { schoolId, ...(date ? { createdAt: date } : {}) },
        },
        select: {
          status: true,
          smsCreditsCost: true,
          smsSenderId: true,
          sentAt: true,
          deliveredAt: true,
          failedAt: true,
        },
      }),
    ]);

    return this.summarize([...notificationDeliveries, ...guardianRecipients]);
  }

  /** Recent outbound SMS for one school or the whole platform. */
  async listSchoolMessages(
    schoolId: string | undefined,
    params: { status?: string; from?: string; to?: string; take?: number },
  ) {
    const take = Math.min(200, Math.max(1, params.take ?? 50));
    const date = this.dateRange(params.from, params.to);
    const status = params.status?.trim().toUpperCase();

    const [deliveries, guardianRecipients] = await Promise.all([
      this.prisma.notificationDelivery.findMany({
        where: {
          channel: 'SMS',
          ...(status ? { status: status as any } : {}),
          ...(schoolId ? { notification: { schoolId } } : {}),
          ...(date
            ? { OR: [{ sentAt: date }, { failedAt: date }, { notification: { createdAt: date } }] }
            : {}),
        },
        include: {
          notification: {
            select: {
              id: true,
              schoolId: true,
              notificationType: true,
              title: true,
              content: true,
              createdAt: true,
              school: { select: { name: true, code: true, brandName: true } },
            },
          },
        },
        orderBy: { notification: { createdAt: 'desc' } },
        take,
      }),
      this.prisma.guardianMessageRecipient.findMany({
        where: {
          channel: 'SMS',
          ...(status ? { status: status as any } : {}),
          ...(schoolId ? { message: { schoolId } } : {}),
          ...(date
            ? { OR: [{ sentAt: date }, { failedAt: date }, { message: { createdAt: date } }] }
            : {}),
        },
        include: {
          message: {
            select: {
              id: true,
              schoolId: true,
              subject: true,
              content: true,
              createdAt: true,
              school: { select: { name: true, code: true, brandName: true } },
            },
          },
        },
        orderBy: { message: { createdAt: 'desc' } },
        take,
      }),
    ]);

    const messages = [
      ...deliveries.map((delivery) => ({
        id: delivery.id,
        schoolId: delivery.notification?.schoolId ?? null,
        schoolName:
          delivery.notification?.school?.brandName ||
          delivery.notification?.school?.name ||
          null,
        schoolCode: delivery.notification?.school?.code ?? null,
        channel: 'SMS',
        source: delivery.notification?.notificationType || 'NOTIFICATION',
        title: delivery.notification?.title || 'SMS message',
        preview: (delivery.notification?.content || '').slice(0, 140),
        recipient: null as string | null,
        senderId: delivery.smsSenderId,
        provider: delivery.provider,
        providerRef: delivery.providerRef,
        status: delivery.status,
        errorCode: delivery.errorCode,
        errorMessage: delivery.errorMessage,
        providerStatus: delivery.providerStatus,
        providerResponse: delivery.providerResponse,
        credits: delivery.smsCreditsCost,
        createdAt: delivery.notification?.createdAt ?? null,
        sentAt: delivery.sentAt,
        deliveredAt: delivery.deliveredAt,
        failedAt: delivery.failedAt,
      })),
      ...guardianRecipients.map((recipient) => ({
        id: recipient.id,
        schoolId: recipient.message?.schoolId ?? null,
        schoolName:
          recipient.message?.school?.brandName ||
          recipient.message?.school?.name ||
          null,
        schoolCode: recipient.message?.school?.code ?? null,
        channel: 'SMS',
        source: 'GUARDIAN_MESSAGE',
        title: recipient.message?.subject || 'Guardian message',
        preview: (recipient.message?.content || '').slice(0, 140),
        recipient: this.maskPhone(recipient.phone),
        senderId: recipient.smsSenderId,
        provider: null as string | null,
        providerRef: recipient.providerRef,
        status: recipient.status,
        errorCode: recipient.errorCode,
        errorMessage: recipient.errorMessage,
        providerStatus: recipient.providerStatus,
        providerResponse: recipient.providerResponse,
        credits: recipient.smsCreditsCost,
        createdAt: recipient.message?.createdAt ?? null,
        sentAt: recipient.sentAt,
        deliveredAt: recipient.deliveredAt,
        failedAt: recipient.failedAt,
      })),
    ]
      .sort((a, b) => {
        const left = a.createdAt ? a.createdAt.getTime() : 0;
        const right = b.createdAt ? b.createdAt.getTime() : 0;
        return right - left;
      })
      .slice(0, take);

    return { items: messages, take };
  }

  private summarize(
    rows: Array<{
      status: string;
      smsCreditsCost: number | null;
      smsSenderId?: string | null;
      sentAt?: Date | null;
      deliveredAt?: Date | null;
      failedAt?: Date | null;
    }>,
  ) {
    const statusCounts: Record<string, number> = {
      PENDING: 0,
      QUEUED: 0,
      SENT: 0,
      DELIVERED: 0,
      FAILED: 0,
    };
    let credits = 0;
    const senders: Record<string, number> = {};

    for (const row of rows) {
      statusCounts[row.status] = (statusCounts[row.status] || 0) + 1;
      credits += row.smsCreditsCost || 0;
      if (row.smsSenderId) {
        senders[row.smsSenderId] = (senders[row.smsSenderId] || 0) + 1;
      }
    }

    const failed = statusCounts.FAILED || 0;
    const delivered = statusCounts.DELIVERED || 0;
    const accepted = statusCounts.SENT + delivered;

    return {
      total: rows.length,
      accepted,
      successful: accepted,
      delivered,
      failed,
      pending: (statusCounts.PENDING || 0) + (statusCounts.QUEUED || 0),
      statusCounts,
      creditsUsed: credits,
      senderCounts: senders,
    };
  }

  private maskPhone(value: string | null): string | null {
    if (!value) return null;
    const digits = value.replace(/\D/g, '');
    if (digits.length <= 4) return value;
    return `${digits.slice(0, 4)}…${digits.slice(-2)}`;
  }

  private dateRange(from?: string, to?: string): { gte?: Date; lte?: Date } | undefined {
    const range: { gte?: Date; lte?: Date } = {};
    if (from) {
      const value = new Date(from);
      if (!Number.isNaN(value.getTime())) range.gte = value;
    }
    if (to) {
      const value = new Date(to);
      if (!Number.isNaN(value.getTime())) {
        value.setHours(23, 59, 59, 999);
        range.lte = value;
      }
    }
    return Object.keys(range).length ? range : undefined;
  }

  private identitySelect() {
    return {
      id: true,
      name: true,
      brandName: true,
      smsSenderId: true,
      smsSenderIdRequested: true,
      smsSenderStatus: true,
      smsSenderRequestedAt: true,
      smsSenderApprovedAt: true,
      smsSenderRejectedReason: true,
      emailFromName: true,
      emailFromAddress: true,
    } as const;
  }

  private toIdentityView(school: {
    id: string;
    name: string;
    brandName: string | null;
    smsSenderId: string | null;
    smsSenderIdRequested?: string | null;
    smsSenderStatus: SmsSenderStatus;
    smsSenderRequestedAt: Date | null;
    smsSenderApprovedAt: Date | null;
    smsSenderRejectedReason: string | null;
    emailFromName: string | null;
    emailFromAddress: string | null;
  }): SchoolIdentityView {
    const requested = school.smsSenderIdRequested ?? null;
    const approved = school.smsSenderId;
    const hasPendingRequest =
      school.smsSenderStatus === SmsSenderStatus.PENDING ||
      (school.smsSenderStatus === SmsSenderStatus.APPROVED &&
        Boolean(approved) &&
        normalizeSenderId(requested) !== normalizeSenderId(approved));

    return {
      schoolId: school.id,
      schoolName: school.name,
      brandName: school.brandName,
      requestedSenderId: requested,
      approvedSenderId: approved,
      status: school.smsSenderStatus,
      requestedAt: school.smsSenderRequestedAt,
      approvedAt: school.smsSenderApprovedAt,
      rejectedReason: school.smsSenderRejectedReason,
      emailFromName: school.emailFromName,
      emailFromAddress: school.emailFromAddress,
      canSendSms:
        school.smsSenderStatus === SmsSenderStatus.APPROVED && Boolean(approved),
      hasPendingRequest,
    };
  }
}
