import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { OutboxService } from '../workflow/events/outbox.service';
import { DomainEvent } from '../workflow/events/domain-event';
import {
  AcademicYearStatus,
  EnrollmentStatus,
  PromotionOutcome,
  PromotionRecordStatus,
  StudentStatus,
} from '@prisma/client';
import { sortClasses } from './class-order';

const CLOSED_YEAR_STATUSES: AcademicYearStatus[] = [
  AcademicYearStatus.COMPLETED,
  AcademicYearStatus.ARCHIVED,
];

const REASON_REQUIRED_OUTCOMES: PromotionOutcome[] = [
  PromotionOutcome.REPEATED,
  PromotionOutcome.WITHDRAWN,
  PromotionOutcome.TRANSFERRED,
  PromotionOutcome.PENDING_REVIEW,
];

const ENROLLMENT_OUTCOMES: PromotionOutcome[] = [
  PromotionOutcome.PROMOTED,
  PromotionOutcome.REPEATED,
];

const ALL_OUTCOMES = Object.values(PromotionOutcome);

interface PolicyConfig {
  id: string | null;
  name: string;
  description: string | null;
  minimumAverage: number | null;
  requirePublishedReportCard: boolean;
  allowIncompleteRecords: boolean;
  allowNotPromotedOverride: boolean;
}

interface EvaluationFailure {
  code:
    | 'INVALID'
    | 'ALREADY_PROCESSED'
    | 'DUPLICATE_ENROLLMENT'
    | 'MISSING_RECORDS'
    | 'INCOMPLETE_RECORDS'
    | 'UNPUBLISHED_RECORDS'
    | 'BELOW_MINIMUM'
    | 'NOT_PROMOTED'
    | 'REASON_REQUIRED';
  message: string;
}

export interface PromotionEvaluation {
  ok: boolean;
  outcome: PromotionOutcome;
  errors: string[];
  failures: EvaluationFailure[];
  warnings: string[];
  toClassId: string | null;
  toSectionId: string | null;
  reason: string | null;
}

@Injectable()
export class PromotionService {
  private readonly logger = new Logger(PromotionService.name);

  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private outbox: OutboxService,
  ) {}

  private normaliseOutcome(value?: string | PromotionOutcome | null): PromotionOutcome {
    if (!value) return PromotionOutcome.PROMOTED;
    const outcome = String(value).trim().toUpperCase() as PromotionOutcome;
    if (!ALL_OUTCOMES.includes(outcome)) {
      throw new BadRequestException(
        `Unsupported promotion outcome "${value}". Use one of: ${ALL_OUTCOMES.join(', ')}.`,
      );
    }
    return outcome;
  }

  private boolRule(rules: Map<string, string>, aliases: string[], fallback: boolean): boolean {
    for (const alias of aliases) {
      if (!rules.has(alias)) continue;
      const value = rules.get(alias)!.toLowerCase();
      if (['true', '1', 'yes', 'on'].includes(value)) return true;
      if (['false', '0', 'no', 'off'].includes(value)) return false;
    }
    return fallback;
  }

  private numberRule(rules: Map<string, string>, aliases: string[]): number | null {
    for (const alias of aliases) {
      if (!rules.has(alias)) continue;
      const raw = rules.get(alias)!.trim();
      if (!raw) return null;
      const parsed = Number(raw);
      if (Number.isFinite(parsed)) return parsed;
    }
    return null;
  }

  private async loadPolicyConfig(client: any, schoolId: string): Promise<PolicyConfig> {
    const policy = await client.promotionPolicy.findFirst({
      where: { schoolId, isActive: true },
      include: { rules: true },
      orderBy: { createdAt: 'desc' },
    });
    const rules = new Map<string, string>();
    for (const rule of policy?.rules ?? []) {
      rules.set(String(rule.criterion).trim().toLowerCase(), String(rule.value ?? '').trim());
    }
    return {
      id: policy?.id ?? null,
      name: policy?.name ?? 'Default promotion policy',
      description: policy?.description ?? null,
      minimumAverage: this.numberRule(rules, [
        'minimum_average',
        'minimumaverage',
        'minimum_average_percentage',
      ]),
      requirePublishedReportCard: this.boolRule(
        rules,
        ['require_published_report_card', 'requirepublishedreportcard'],
        true,
      ),
      allowIncompleteRecords: this.boolRule(
        rules,
        ['allow_incomplete_records', 'allowincompleterecords', 'allow_missing_records'],
        false,
      ),
      allowNotPromotedOverride: this.boolRule(
        rules,
        ['allow_not_promoted_override', 'allow_not_promoted', 'allowpromotionoverride'],
        false,
      ),
    };
  }

  async getPromotionPolicy(schoolId: string) {
    const config = await this.loadPolicyConfig(this.prisma, schoolId);
    const policy = config.id
      ? await this.prisma.promotionPolicy.findUnique({
          where: { id: config.id },
          include: { rules: { orderBy: { criterion: 'asc' } } },
        })
      : null;
    return {
      policy: policy
        ? {
            id: policy.id,
            name: policy.name,
            description: policy.description,
            isActive: policy.isActive,
            createdAt: policy.createdAt,
            updatedAt: policy.updatedAt,
          }
        : null,
      config: {
        minimumAverage: config.minimumAverage,
        requirePublishedReportCard: config.requirePublishedReportCard,
        allowIncompleteRecords: config.allowIncompleteRecords,
        allowNotPromotedOverride: config.allowNotPromotedOverride,
      },
      rules: policy?.rules ?? [],
    };
  }

  async updatePromotionPolicy(
    schoolId: string,
    dto: {
      name?: string;
      description?: string;
      minimumAverage?: number | null;
      requirePublishedReportCard?: boolean;
      allowIncompleteRecords?: boolean;
      allowNotPromotedOverride?: boolean;
    },
    actorId: string,
  ) {
    const current = await this.loadPolicyConfig(this.prisma, schoolId);
    const next = {
      minimumAverage:
        dto.minimumAverage !== undefined ? dto.minimumAverage : current.minimumAverage,
      requirePublishedReportCard:
        dto.requirePublishedReportCard !== undefined
          ? dto.requirePublishedReportCard
          : current.requirePublishedReportCard,
      allowIncompleteRecords:
        dto.allowIncompleteRecords !== undefined
          ? dto.allowIncompleteRecords
          : current.allowIncompleteRecords,
      allowNotPromotedOverride:
        dto.allowNotPromotedOverride !== undefined
          ? dto.allowNotPromotedOverride
          : current.allowNotPromotedOverride,
    };
    if (next.minimumAverage !== null && (next.minimumAverage < 0 || next.minimumAverage > 100)) {
      throw new BadRequestException('Minimum average must be between 0 and 100.');
    }

    await this.prisma.$transaction(async (tx) => {
      const client = tx as any;
      let policy = current.id
        ? await client.promotionPolicy.findUnique({ where: { id: current.id } })
        : null;
      if (!policy) {
        policy = await client.promotionPolicy.create({
          data: {
            schoolId,
            name: dto.name?.trim() || current.name || 'Default promotion policy',
            description:
              dto.description !== undefined ? dto.description?.trim() || null : current.description,
            isActive: true,
          },
        });
      } else if (dto.name !== undefined || dto.description !== undefined) {
        policy = await client.promotionPolicy.update({
          where: { id: policy.id },
          data: {
            ...(dto.name !== undefined ? { name: dto.name.trim() || 'Default promotion policy' } : {}),
            ...(dto.description !== undefined
              ? { description: dto.description?.trim() || null }
              : {}),
          },
        });
      }

      await client.promotionRule.deleteMany({ where: { policyId: policy.id } });
      const ruleRows: Array<{ policyId: string; criterion: string; value: string }> = [];
      if (next.minimumAverage !== null) {
        ruleRows.push({
          policyId: policy.id,
          criterion: 'minimum_average',
          value: String(next.minimumAverage),
        });
      }
      ruleRows.push(
        {
          policyId: policy.id,
          criterion: 'require_published_report_card',
          value: String(next.requirePublishedReportCard),
        },
        {
          policyId: policy.id,
          criterion: 'allow_incomplete_records',
          value: String(next.allowIncompleteRecords),
        },
        {
          policyId: policy.id,
          criterion: 'allow_not_promoted_override',
          value: String(next.allowNotPromotedOverride),
        },
      );
      await client.promotionRule.createMany({ data: ruleRows });

      await this.audit.log(
        {
          userId: actorId,
          schoolId,
          action: 'PROMOTION_POLICY_UPDATED',
          module: 'ACADEMICS',
          resourceId: policy.id,
          metadata: { name: policy.name, ...next },
        },
        tx,
      );
    });

    return this.getPromotionPolicy(schoolId);
  }

  private isLaterClass(classes: any[], fromClassId: string, toClassId: string): boolean {
    const ordered = sortClasses(classes);
    const fromIndex = ordered.findIndex((item) => item.id === fromClassId);
    const toIndex = ordered.findIndex((item) => item.id === toClassId);
    return fromIndex >= 0 && toIndex >= 0 && toIndex > fromIndex;
  }

  private isFinalClass(classes: any[], classId: string): boolean {
    const ordered = sortClasses(classes);
    return ordered.length > 0 && ordered[ordered.length - 1].id === classId;
  }

  private nextClassFor(classes: any[], classId: string): any | null {
    const ordered = sortClasses(classes);
    const fromIndex = ordered.findIndex((item) => item.id === classId);
    if (fromIndex < 0) return null;
    for (let index = fromIndex + 1; index < ordered.length; index += 1) {
      if (ordered[index].isActive !== false) return ordered[index];
    }
    return null;
  }

  private pickReportCard(cards: any[]): any | null {
    if (!cards.length) return null;
    return (
      cards.find(
        (card) =>
          ['PUBLISHED', 'LOCKED'].includes(card.status) &&
          card.averagePercentage != null &&
          !card.isIncomplete,
      ) ||
      cards.find((card) => ['PUBLISHED', 'LOCKED'].includes(card.status)) ||
      cards.find((card) => card.averagePercentage != null && !card.isIncomplete) ||
      cards[0] ||
      null
    );
  }

  private evaluateOutcome(params: {
    outcome: PromotionOutcome;
    toClassId?: string | null;
    toSectionId?: string | null;
    reason?: string | null;
    fromYear: any;
    toYear: any;
    enrollment: any;
    student: any;
    reportCard: any | null;
    existingPromotion: any | null;
    destinationEnrollment: any | null;
    classes: any[];
    sections: any[];
    policy: PolicyConfig;
    skipReasonCheck?: boolean;
  }): PromotionEvaluation {
    const {
      outcome,
      fromYear,
      toYear,
      enrollment,
      reportCard,
      existingPromotion,
      destinationEnrollment,
      classes,
      sections,
      policy,
    } = params;
    const errors: string[] = [];
    const failures: EvaluationFailure[] = [];
    const warnings: string[] = [];
    const addFailure = (code: EvaluationFailure['code'], message: string) => {
      failures.push({ code, message });
      errors.push(message);
    };

    if (!fromYear) addFailure('INVALID', 'Current academic year not found.');
    if (!toYear) addFailure('INVALID', 'Destination academic year not found.');
    if (fromYear && toYear && fromYear.id === toYear.id) {
      addFailure('INVALID', 'The destination academic year must be different from the current year.');
    }
    if (toYear && CLOSED_YEAR_STATUSES.includes(toYear.status)) {
      addFailure(
        'INVALID',
        `"${toYear.name}" is ${String(toYear.status).toLowerCase()} and its records are closed. Students cannot be promoted into it.`,
      );
    }
    if (existingPromotion?.status === PromotionRecordStatus.COMPLETED) {
      addFailure(
        'ALREADY_PROCESSED',
        `A completed promotion decision (${String(existingPromotion.outcome).toLowerCase().replace(/_/g, ' ')}) already exists for this student and academic transition.`,
      );
    } else if (
      existingPromotion?.status === PromotionRecordStatus.PENDING &&
      outcome === PromotionOutcome.PENDING_REVIEW
    ) {
      addFailure('INVALID', 'A pending review decision already exists for this student.');
    }
    if (destinationEnrollment) {
      addFailure(
        'DUPLICATE_ENROLLMENT',
        `This student already has a ${String(destinationEnrollment.status).toLowerCase()} enrollment in "${toYear?.name ?? 'the destination year'}".`,
      );
    }

    const reason = typeof params.reason === 'string' ? params.reason.trim() : '';
    if (reason.length > 500) {
      addFailure('INVALID', 'Reason must be 500 characters or fewer.');
    }
    if (REASON_REQUIRED_OUTCOMES.includes(outcome) && !reason && !params.skipReasonCheck) {
      addFailure(
        'REASON_REQUIRED',
        `A reason is required when recording "${outcome.toLowerCase().replace(/_/g, ' ')}".`,
      );
    }

    let resolvedClassId: string | null = null;
    let resolvedSectionId: string | null = null;
    let targetClass: any = null;

    if (ENROLLMENT_OUTCOMES.includes(outcome)) {
      resolvedClassId = params.toClassId ? String(params.toClassId) : null;
      resolvedSectionId = params.toSectionId ? String(params.toSectionId) : null;
      if (!resolvedClassId) {
        addFailure(
          'INVALID',
          outcome === PromotionOutcome.PROMOTED
            ? 'A destination class is required to promote this student.'
            : 'A class is required to record repetition.',
        );
      } else {
        targetClass = classes.find((item) => item.id === resolvedClassId) || null;
        if (!targetClass) {
          addFailure('INVALID', 'Destination class not found in this school.');
        } else if (targetClass.isActive === false) {
          addFailure('INVALID', `Class "${targetClass.name}" is inactive and cannot receive students.`);
        }
      }
      if (resolvedSectionId) {
        const section = sections.find((item) => item.id === resolvedSectionId);
        if (!section) {
          addFailure('INVALID', 'Destination section not found in this school.');
        } else if (resolvedClassId && section.classId !== resolvedClassId) {
          addFailure('INVALID', 'Destination section does not belong to the selected class.');
        } else if (section.isActive === false) {
          addFailure('INVALID', `Section "${section.name}" is inactive and cannot receive students.`);
        }
      }
      if (targetClass && enrollment) {
        if (outcome === PromotionOutcome.PROMOTED) {
          if (targetClass.id === enrollment.classId) {
            addFailure('INVALID', 'Promoted students must move to a different class.');
          } else if (!this.isLaterClass(classes, enrollment.classId, targetClass.id)) {
            addFailure(
              'INVALID',
              `"${targetClass.name}" does not come after the student's current class in this school's class progression.`,
            );
          }
        } else if (targetClass.id !== enrollment.classId) {
          addFailure('INVALID', 'Repeating students must remain in their current class.');
        }
      }
    }

    if (outcome === PromotionOutcome.GRADUATED && enrollment) {
      if (!this.isFinalClass(classes, enrollment.classId)) {
        addFailure(
          'INVALID',
          'Only students in the final class of the configured school structure can be marked graduated.',
        );
      }
    }

    if (outcome === PromotionOutcome.PROMOTED || outcome === PromotionOutcome.GRADUATED) {
      if (!policy.allowIncompleteRecords) {
        if (!reportCard) {
          addFailure(
            'MISSING_RECORDS',
            'No academic report card is available for the current academic year. Enable incomplete records in the promotion policy or record a pending/review outcome instead.',
          );
        } else if (reportCard.isIncomplete || reportCard.averagePercentage == null) {
          addFailure(
            'INCOMPLETE_RECORDS',
            'The academic record for this student is incomplete. Complete the results/report card or update the promotion policy before promoting.',
          );
        } else if (
          policy.requirePublishedReportCard &&
          !['PUBLISHED', 'LOCKED'].includes(reportCard.status)
        ) {
          addFailure(
            'UNPUBLISHED_RECORDS',
            'The report card for the current academic year has not been published yet.',
          );
        }
      }
      if (
        reportCard &&
        policy.minimumAverage !== null &&
        reportCard.averagePercentage != null &&
        reportCard.averagePercentage < policy.minimumAverage
      ) {
        addFailure(
          'BELOW_MINIMUM',
          `Average ${Number(reportCard.averagePercentage).toFixed(1)}% is below the promotion policy minimum of ${policy.minimumAverage}%.`,
        );
      }
      if (
        reportCard &&
        ['NOT PROMOTED', 'NOT_PROMOTED'].includes(
          String(reportCard.promotionStatus || '').trim().toUpperCase(),
        ) &&
        !policy.allowNotPromotedOverride
      ) {
        addFailure(
          'NOT_PROMOTED',
          'The student report card outcome is NOT PROMOTED. Choose repetition or update the promotion policy override if this is intentional.',
        );
      }
    } else if (outcome === PromotionOutcome.REPEATED) {
      if (!reportCard || reportCard.isIncomplete || reportCard.averagePercentage == null) {
        warnings.push(
          'No complete report card is on file for the current year; repetition will be recorded with the reason provided.',
        );
      } else if (
        ['NOT PROMOTED', 'NOT_PROMOTED'].includes(
          String(reportCard.promotionStatus || '').trim().toUpperCase(),
        )
      ) {
        // Repeating is the expected outcome for a NOT PROMOTED report card.
      }
    }

    return {
      ok: errors.length === 0,
      outcome,
      errors,
      failures,
      warnings,
      toClassId: ENROLLMENT_OUTCOMES.includes(outcome) ? resolvedClassId : null,
      toSectionId: ENROLLMENT_OUTCOMES.includes(outcome) ? resolvedSectionId : null,
      reason: reason || null,
    };
  }

  private async applyTransition(
    tx: any,
    context: {
      schoolId: string;
      actorId: string;
      student: any;
      enrollment: any;
      fromYear: any;
      toYear: any;
      reportCard: any | null;
      existingPromotion: any | null;
      policy: PolicyConfig;
      suggestedClassId: string | null;
      isFinalClass: boolean;
    },
    evaluation: PromotionEvaluation,
  ) {
    const { schoolId, actorId, student, enrollment, fromYear, toYear, reportCard, policy } =
      context;
    const outcome = evaluation.outcome;
    const now = new Date();

    let previousEnrollmentStatus: EnrollmentStatus | null = null;
    let nextStudentStatus: StudentStatus | null = null;
    let newEnrollment: any = null;

    switch (outcome) {
      case PromotionOutcome.PROMOTED:
        previousEnrollmentStatus = EnrollmentStatus.PROMOTED;
        nextStudentStatus = StudentStatus.ACTIVE;
        break;
      case PromotionOutcome.REPEATED:
        previousEnrollmentStatus = EnrollmentStatus.COMPLETED;
        nextStudentStatus = StudentStatus.ACTIVE;
        break;
      case PromotionOutcome.GRADUATED:
        previousEnrollmentStatus = EnrollmentStatus.COMPLETED;
        nextStudentStatus = StudentStatus.GRADUATED;
        break;
      case PromotionOutcome.WITHDRAWN:
        previousEnrollmentStatus = EnrollmentStatus.WITHDRAWN;
        nextStudentStatus = StudentStatus.WITHDRAWN;
        break;
      case PromotionOutcome.TRANSFERRED:
        previousEnrollmentStatus = EnrollmentStatus.TRANSFERRED;
        nextStudentStatus = StudentStatus.TRANSFERRED;
        break;
      case PromotionOutcome.PENDING_REVIEW:
      default:
        break;
    }

    if (previousEnrollmentStatus) {
      await tx.enrollment.update({
        where: { id: enrollment.id },
        data: { status: previousEnrollmentStatus },
      });
    }

    if (
      previousEnrollmentStatus &&
      (outcome === PromotionOutcome.PROMOTED || outcome === PromotionOutcome.REPEATED) &&
      evaluation.toClassId
    ) {
      newEnrollment = await tx.enrollment.create({
        data: {
          schoolId,
          studentId: student.id,
          academicYearId: toYear.id,
          classId: evaluation.toClassId,
          sectionId: evaluation.toSectionId ?? null,
          status: EnrollmentStatus.ACTIVE,
        },
      });
    }

    if (nextStudentStatus && student.status !== nextStudentStatus) {
      await tx.student.update({
        where: { id: student.id },
        data: { status: nextStudentStatus },
      });
    }

    const recordStatus =
      outcome === PromotionOutcome.PENDING_REVIEW
        ? PromotionRecordStatus.PENDING
        : PromotionRecordStatus.COMPLETED;

    const recordData = {
      schoolId,
      studentId: student.id,
      fromAcademicYearId: fromYear.id,
      toAcademicYearId: toYear.id,
      fromEnrollmentId: enrollment.id,
      fromClassId: enrollment.classId,
      fromSectionId: enrollment.sectionId ?? null,
      toEnrollmentId: newEnrollment?.id ?? null,
      toClassId: evaluation.toClassId,
      toSectionId: evaluation.toSectionId,
      outcome,
      status: recordStatus,
      reason: evaluation.reason,
      averagePercentage: reportCard?.averagePercentage ?? null,
      reportCardId: reportCard?.id ?? null,
      policyId: policy.id,
      processedById: actorId,
      processedAt: now,
      metadata: {
        recommendedClassId: context.suggestedClassId,
        finalClass: context.isFinalClass,
        outcome,
      },
    };

    const record = context.existingPromotion
      ? await tx.studentPromotion.update({
          where: { id: context.existingPromotion.id },
          data: recordData,
        })
      : await tx.studentPromotion.create({ data: recordData });

    await this.audit.log(
      {
        userId: actorId,
        schoolId,
        action:
          outcome === PromotionOutcome.PROMOTED
            ? 'STUDENT_PROMOTED'
            : `STUDENT_PROMOTION_${outcome}`,
        module: 'ACADEMICS',
        resourceId: student.id,
        metadata: {
          promotionRecordId: record.id,
          outcome,
          reason: evaluation.reason,
          fromYear: fromYear.id,
          toYear: toYear.id,
          fromClassId: enrollment.classId,
          fromSectionId: enrollment.sectionId ?? null,
          toClassId: evaluation.toClassId,
          toSectionId: evaluation.toSectionId,
          oldEnrollmentId: enrollment.id,
          newEnrollmentId: newEnrollment?.id ?? null,
          reportCardId: reportCard?.id ?? null,
          averagePercentage: reportCard?.averagePercentage ?? null,
          policyId: policy.id,
        },
      },
      tx,
    );

    if (newEnrollment) {
      await this.outbox.dispatch(
        new DomainEvent(
          'STUDENT_PROMOTED',
          'STUDENT',
          student.id,
          {
            studentId: student.id,
            oldEnrollmentId: enrollment.id,
            newEnrollmentId: newEnrollment.id,
            academicYearId: toYear.id,
            classId: evaluation.toClassId,
            outcome,
          },
          schoolId,
          actorId,
        ),
        tx,
      );
    }

    return { outcome, record, newEnrollment };
  }

  private async persistUnfinishedRecord(
    client: any,
    params: {
      schoolId: string;
      actorId: string;
      student: any;
      enrollment: any;
      fromYear: any;
      toYear: any;
      reportCard: any | null;
      existingPromotion: any | null;
      policy: PolicyConfig;
      outcome: PromotionOutcome;
      status: PromotionRecordStatus;
      reason: string | null;
      toClassId?: string | null;
      toSectionId?: string | null;
      metadata?: Record<string, any>;
    },
  ) {
    const existing = params.existingPromotion;
    if (
      existing &&
      [PromotionRecordStatus.COMPLETED, PromotionRecordStatus.PENDING].includes(existing.status)
    ) {
      return null;
    }
    const data = {
      schoolId: params.schoolId,
      studentId: params.student.id,
      fromAcademicYearId: params.fromYear.id,
      toAcademicYearId: params.toYear.id,
      fromEnrollmentId: params.enrollment.id,
      fromClassId: params.enrollment.classId,
      fromSectionId: params.enrollment.sectionId ?? null,
      toEnrollmentId: null,
      toClassId: params.toClassId ?? null,
      toSectionId: params.toSectionId ?? null,
      outcome: params.outcome,
      status: params.status,
      reason: params.reason,
      averagePercentage: params.reportCard?.averagePercentage ?? null,
      reportCardId: params.reportCard?.id ?? null,
      policyId: params.policy.id,
      processedById: params.actorId,
      processedAt: new Date(),
      metadata: {
        ...(params.metadata ?? {}),
        attemptStatus: params.status,
      },
    };
    return existing
      ? client.studentPromotion.update({ where: { id: existing.id }, data })
      : client.studentPromotion.create({ data });
  }

  private async recordFailedBulkEntries(params: {
    schoolId: string;
    actorId: string;
    entries: Array<{
      studentId: string;
      fromAcademicYearId: string;
      toAcademicYearId: string;
      toClassId?: string;
      toSectionId?: string;
      outcome: PromotionOutcome;
      reason?: string;
    }>;
    yearMap: Map<string, any>;
    classes: any[];
    sections: any[];
    error: unknown;
  }) {
    const { schoolId, actorId, entries, yearMap, classes, sections, error } = params;
    const failureMessage = error instanceof Error ? error.message : String(error);
    try {
      const policy = await this.loadPolicyConfig(this.prisma as any, schoolId);
      for (const entry of entries) {
        try {
          const fromYear = yearMap.get(entry.fromAcademicYearId);
          const toYear = yearMap.get(entry.toAcademicYearId);
          if (!fromYear || !toYear) continue;
          const student = await this.prisma.student.findFirst({
            where: { id: entry.studentId, schoolId },
            select: {
              id: true,
              firstName: true,
              lastName: true,
              studentNumber: true,
              status: true,
            },
          });
          if (!student) continue;
          const enrollment = await this.prisma.enrollment.findFirst({
            where: {
              schoolId,
              studentId: student.id,
              academicYearId: fromYear.id,
              status: EnrollmentStatus.ACTIVE,
            },
            include: {
              class: { select: { id: true, name: true, code: true, level: true, isActive: true } },
              section: { select: { id: true, name: true, code: true, isActive: true } },
            },
          });
          if (!enrollment) continue;

          const [cards, existingPromotion, destinationEnrollment] = await Promise.all([
            this.prisma.reportCard.findMany({
              where: { schoolId, studentId: student.id, academicYearId: fromYear.id },
              orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
            }),
            this.prisma.studentPromotion.findFirst({
              where: {
                schoolId,
                studentId: student.id,
                fromAcademicYearId: fromYear.id,
                toAcademicYearId: toYear.id,
              },
            }),
            this.prisma.enrollment.findFirst({
              where: { schoolId, studentId: student.id, academicYearId: toYear.id },
            }),
          ]);

          const reportCard = this.pickReportCard(cards);
          const evaluation = this.evaluateOutcome({
            outcome: entry.outcome,
            toClassId: entry.toClassId ?? null,
            toSectionId: entry.toSectionId ?? null,
            reason: entry.reason ?? null,
            fromYear,
            toYear,
            enrollment,
            student,
            reportCard,
            existingPromotion,
            destinationEnrollment,
            classes,
            sections,
            policy,
          });

          await this.persistUnfinishedRecord(this.prisma as any, {
            schoolId,
            actorId,
            student,
            enrollment,
            fromYear,
            toYear,
            reportCard,
            existingPromotion,
            policy,
            outcome: entry.outcome,
            status: evaluation.ok
              ? PromotionRecordStatus.FAILED
              : PromotionRecordStatus.EXCLUDED,
            reason: evaluation.ok
              ? `Bulk promotion batch failed and was rolled back: ${failureMessage}`.slice(0, 500)
              : evaluation.errors.join(' '),
            toClassId: evaluation.toClassId,
            toSectionId: evaluation.toSectionId,
            metadata: evaluation.ok
              ? { failed: true, batchError: failureMessage }
              : {
                  excluded: true,
                  errors: evaluation.errors,
                  codes: evaluation.failures.map((failure) => failure.code),
                  batchError: failureMessage,
                },
          });
        } catch {
          // A failure record must never hide the original transaction error.
        }
      }
    } catch {
      // Best-effort reporting only; the original transaction error is rethrown.
    }
  }

  async promoteStudent(
    schoolId: string,
    params: {
      studentId: string;
      fromAcademicYearId: string;
      toAcademicYearId: string;
      toClassId?: string;
      toSectionId?: string;
      outcome?: PromotionOutcome | string;
      reason?: string;
    },
    actorId: string,
  ) {
    const outcome = this.normaliseOutcome(params.outcome);
    if (!params.studentId) throw new BadRequestException('A student is required.');
    if (!params.fromAcademicYearId || !params.toAcademicYearId) {
      throw new BadRequestException('Both the current and destination academic years are required.');
    }
    if (params.fromAcademicYearId === params.toAcademicYearId) {
      throw new BadRequestException('The destination academic year must be different from the current year.');
    }

    return this.prisma.$transaction(async (tx) => {
      const client = tx as any;
      const [student, fromYear, toYear, enrollment, classes, sections, policy] = await Promise.all([
        client.student.findFirst({
          where: { id: params.studentId, schoolId },
          select: {
            id: true,
            firstName: true,
            lastName: true,
            studentNumber: true,
            status: true,
          },
        }),
        client.academicYear.findFirst({ where: { id: params.fromAcademicYearId, schoolId } }),
        client.academicYear.findFirst({ where: { id: params.toAcademicYearId, schoolId } }),
        client.enrollment.findFirst({
          where: {
            schoolId,
            studentId: params.studentId,
            academicYearId: params.fromAcademicYearId,
            status: EnrollmentStatus.ACTIVE,
          },
          include: {
            class: { select: { id: true, name: true, code: true, level: true, isActive: true } },
            section: { select: { id: true, name: true, code: true, isActive: true } },
          },
        }),
        client.class.findMany({
          where: { schoolId },
          select: { id: true, name: true, code: true, level: true, isActive: true },
        }),
        client.section.findMany({
          where: { class: { schoolId } },
          select: { id: true, classId: true, name: true, code: true, isActive: true },
        }),
        this.loadPolicyConfig(client, schoolId),
      ]);

      if (!student) throw new NotFoundException('Student not found in this school');
      if (!fromYear) throw new NotFoundException('Current academic year not found');
      if (!toYear) throw new NotFoundException('Destination academic year not found');
      if (!enrollment) {
        const completedPromotion = await client.studentPromotion.findFirst({
          where: {
            schoolId,
            studentId: student.id,
            fromAcademicYearId: fromYear.id,
            toAcademicYearId: toYear.id,
          },
        });
        if (completedPromotion?.status === PromotionRecordStatus.COMPLETED) {
          throw new ConflictException(
            `A completed promotion decision (${String(completedPromotion.outcome).toLowerCase().replace(/_/g, ' ')}) already exists for this student and academic transition.`,
          );
        }
        const existingDestination = await client.enrollment.findFirst({
          where: { schoolId, studentId: student.id, academicYearId: toYear.id },
        });
        if (existingDestination) {
          throw new ConflictException(
            `This student already has a ${String(existingDestination.status).toLowerCase()} enrollment in "${toYear.name}".`,
          );
        }
        throw new NotFoundException('Active enrollment for current year not found');
      }

      if (ENROLLMENT_OUTCOMES.includes(outcome)) {
        if (!params.toClassId) {
          throw new BadRequestException(
            outcome === PromotionOutcome.PROMOTED
              ? 'A destination class is required to promote this student.'
              : 'A class is required to record repetition.',
          );
        }
        const targetClass = classes.find((item: any) => item.id === params.toClassId);
        if (!targetClass) throw new NotFoundException('Destination class not found');
        if (params.toSectionId) {
          const section = sections.find((item: any) => item.id === params.toSectionId);
          if (!section) {
            throw new BadRequestException('Destination section not found');
          }
          if (section.classId !== params.toClassId) {
            throw new BadRequestException('Destination section does not belong to the class');
          }
        }
      }

      const [cards, existingPromotion, destinationEnrollment] = await Promise.all([
        client.reportCard.findMany({
          where: { schoolId, studentId: student.id, academicYearId: fromYear.id },
          orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
        }),
        client.studentPromotion.findFirst({
          where: {
            schoolId,
            studentId: student.id,
            fromAcademicYearId: fromYear.id,
            toAcademicYearId: toYear.id,
          },
        }),
        client.enrollment.findFirst({
          where: { schoolId, studentId: student.id, academicYearId: toYear.id },
          include: { class: { select: { id: true, name: true } } },
        }),
      ]);

      const reportCard = this.pickReportCard(cards);
      const nextClass = this.nextClassFor(classes, enrollment.classId);
      const evaluation = this.evaluateOutcome({
        outcome,
        toClassId: params.toClassId ?? null,
        toSectionId: params.toSectionId ?? null,
        reason: params.reason ?? null,
        fromYear,
        toYear,
        enrollment,
        student,
        reportCard,
        existingPromotion,
        destinationEnrollment,
        classes,
        sections,
        policy,
      });

      if (!evaluation.ok) {
        const conflict = evaluation.failures.find(
          (failure) =>
            failure.code === 'ALREADY_PROCESSED' || failure.code === 'DUPLICATE_ENROLLMENT',
        );
        if (conflict) throw new ConflictException(evaluation.errors.join(' '));
        throw new BadRequestException(evaluation.errors.join(' '));
      }

      const applied = await this.applyTransition(
        tx,
        {
          schoolId,
          actorId,
          student,
          enrollment,
          fromYear,
          toYear,
          reportCard,
          existingPromotion,
          policy,
          suggestedClassId: nextClass?.id ?? null,
          isFinalClass: this.isFinalClass(classes, enrollment.classId),
        },
        evaluation,
      );

      return {
        ...(applied.newEnrollment || {}),
        id: applied.newEnrollment?.id ?? applied.record.id,
        outcome: applied.outcome,
        promotion: applied.record,
        enrollment: applied.newEnrollment,
      };
    });
  }

  async promoteBulk(
    schoolId: string,
    params: {
      students: Array<{
        studentId: string;
        fromAcademicYearId: string;
        toAcademicYearId: string;
        toClassId?: string;
        toSectionId?: string;
        outcome?: PromotionOutcome | string;
        reason?: string;
      }>;
    },
    actorId: string,
  ) {
    const entries = (params.students || []).map((student) => ({
      ...student,
      outcome: this.normaliseOutcome(student.outcome),
    }));
    if (!entries.length) {
      throw new BadRequestException('No students provided for bulk promotion.');
    }
    const seenStudents = new Set<string>();
    for (const entry of entries) {
      if (!entry.studentId) throw new BadRequestException('Every promotion entry needs a student.');
      if (seenStudents.has(entry.studentId)) {
        throw new BadRequestException('The same student was included more than once in this promotion batch.');
      }
      seenStudents.add(entry.studentId);
      if (!entry.fromAcademicYearId || !entry.toAcademicYearId) {
        throw new BadRequestException('Every promotion entry needs both academic years.');
      }
      if (entry.fromAcademicYearId === entry.toAcademicYearId) {
        throw new BadRequestException('Destination academic year must be different from source.');
      }
    }

    const yearIds = Array.from(
      new Set(entries.flatMap((entry) => [entry.fromAcademicYearId, entry.toAcademicYearId])),
    );
    const [years, classes, sections] = await Promise.all([
      this.prisma.academicYear.findMany({
        where: { id: { in: yearIds }, schoolId },
        select: { id: true, name: true, status: true },
      }),
      this.prisma.class.findMany({
        where: { schoolId },
        select: { id: true, name: true, code: true, level: true, isActive: true },
      }),
      this.prisma.section.findMany({
        where: { class: { schoolId } },
        select: { id: true, classId: true, name: true, code: true, isActive: true },
      }),
    ]);
    const yearMap = new Map<string, any>(years.map((year: any) => [year.id, year]));
    const classMap = new Map<string, any>(classes.map((item: any) => [item.id, item]));

    for (const entry of entries) {
      const fromYear = yearMap.get(entry.fromAcademicYearId);
      const toYear = yearMap.get(entry.toAcademicYearId);
      if (!fromYear) {
        throw new NotFoundException(`Current academic year ${entry.fromAcademicYearId} not found`);
      }
      if (!toYear) {
        throw new NotFoundException(`Destination academic year ${entry.toAcademicYearId} not found`);
      }
      if (CLOSED_YEAR_STATUSES.includes(toYear.status)) {
        throw new BadRequestException(
          `"${toYear.name}" is ${String(toYear.status).toLowerCase()} and cannot receive promotions.`,
        );
      }
      if (ENROLLMENT_OUTCOMES.includes(entry.outcome)) {
        if (!entry.toClassId) {
          throw new BadRequestException('A destination class is required for promotion or repetition.');
        }
        const destinationClass = classMap.get(entry.toClassId);
        if (!destinationClass) {
          throw new NotFoundException(`Destination class ${entry.toClassId} not found`);
        }
        if (entry.toSectionId) {
          const section = sections.find((item: any) => item.id === entry.toSectionId);
          if (!section) {
            throw new BadRequestException(`Section ${entry.toSectionId} not found`);
          }
          if (section.classId !== entry.toClassId) {
            throw new BadRequestException(
              `Section ${entry.toSectionId} does not belong to class ${entry.toClassId}`,
            );
          }
        }
      }
    }

    const summary: {
      total: number;
      promoted: number;
      repeated: number;
      graduated: number;
      withdrawn: number;
      transferred: number;
      pending: number;
      excluded: Array<{
        studentId: string;
        studentName: string | null;
        outcome: PromotionOutcome;
        reasons: string[];
        codes: string[];
        recordId?: string;
      }>;
      enrollments: Array<{ studentId: string; enrollmentId: string; outcome: PromotionOutcome }>;
      records: any[];
    } = {
      total: entries.length,
      promoted: 0,
      repeated: 0,
      graduated: 0,
      withdrawn: 0,
      transferred: 0,
      pending: 0,
      excluded: [],
      enrollments: [],
      records: [],
    };

    const countKey: Record<PromotionOutcome, 'promoted' | 'repeated' | 'graduated' | 'withdrawn' | 'transferred' | 'pending'> = {
      [PromotionOutcome.PROMOTED]: 'promoted',
      [PromotionOutcome.REPEATED]: 'repeated',
      [PromotionOutcome.GRADUATED]: 'graduated',
      [PromotionOutcome.WITHDRAWN]: 'withdrawn',
      [PromotionOutcome.TRANSFERRED]: 'transferred',
      [PromotionOutcome.PENDING_REVIEW]: 'pending',
    };

    try {
      await this.prisma.$transaction(async (tx) => {
        const client = tx as any;
        const policy = await this.loadPolicyConfig(client, schoolId);

        for (const entry of entries) {
          const fromYear = yearMap.get(entry.fromAcademicYearId);
          const toYear = yearMap.get(entry.toAcademicYearId);
          const outcome = entry.outcome as PromotionOutcome;

          const student = await client.student.findFirst({
            where: { id: entry.studentId, schoolId },
            select: {
              id: true,
              firstName: true,
              lastName: true,
              studentNumber: true,
              status: true,
            },
          });
          if (!student) {
            throw new NotFoundException(`Student ${entry.studentId} not found in this school`);
          }
          const studentName = [student.firstName, student.lastName].filter(Boolean).join(' ');

          const enrollment = await client.enrollment.findFirst({
            where: {
              schoolId,
              studentId: student.id,
              academicYearId: fromYear.id,
              status: EnrollmentStatus.ACTIVE,
            },
            include: {
              class: { select: { id: true, name: true, code: true, level: true, isActive: true } },
              section: { select: { id: true, name: true, code: true, isActive: true } },
            },
          });
          if (!enrollment) {
            summary.excluded.push({
              studentId: student.id,
              studentName,
              outcome,
              reasons: [
                `No active enrollment was found for ${studentName || 'this student'} in "${fromYear.name}"; the student may already have been processed.`,
              ],
              codes: ['NO_ACTIVE_ENROLLMENT'],
            });
            continue;
          }

          const [cards, existingPromotion, destinationEnrollment] = await Promise.all([
            client.reportCard.findMany({
              where: { schoolId, studentId: student.id, academicYearId: fromYear.id },
              orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
            }),
            client.studentPromotion.findFirst({
              where: {
                schoolId,
                studentId: student.id,
                fromAcademicYearId: fromYear.id,
                toAcademicYearId: toYear.id,
              },
            }),
            client.enrollment.findFirst({
              where: { schoolId, studentId: student.id, academicYearId: toYear.id },
              include: { class: { select: { id: true, name: true } } },
            }),
          ]);

          const reportCard = this.pickReportCard(cards);
          const nextClass = this.nextClassFor(classes, enrollment.classId);
          const evaluation = this.evaluateOutcome({
            outcome,
            toClassId: entry.toClassId ?? null,
            toSectionId: entry.toSectionId ?? null,
            reason: entry.reason ?? null,
            fromYear,
            toYear,
            enrollment,
            student,
            reportCard,
            existingPromotion,
            destinationEnrollment,
            classes,
            sections,
            policy,
          });

          if (!evaluation.ok) {
            const excludedRecord = await this.persistUnfinishedRecord(tx, {
              schoolId,
              actorId,
              student,
              enrollment,
              fromYear,
              toYear,
              reportCard,
              existingPromotion,
              policy,
              outcome,
              status: PromotionRecordStatus.EXCLUDED,
              reason: evaluation.errors.join(' '),
              toClassId: evaluation.toClassId,
              toSectionId: evaluation.toSectionId,
              metadata: {
                excluded: true,
                errors: evaluation.errors,
                codes: evaluation.failures.map((failure) => failure.code),
                requestedReason: entry.reason ?? null,
              },
            });
            summary.excluded.push({
              studentId: student.id,
              studentName,
              outcome,
              reasons: evaluation.errors,
              codes: evaluation.failures.map((failure) => failure.code),
              ...(excludedRecord ? { recordId: excludedRecord.id } : {}),
            });
            continue;
          }

          const applied = await this.applyTransition(
            tx,
            {
              schoolId,
              actorId,
              student,
              enrollment,
              fromYear,
              toYear,
              reportCard,
              existingPromotion,
              policy,
              suggestedClassId: nextClass?.id ?? null,
              isFinalClass: this.isFinalClass(classes, enrollment.classId),
            },
            evaluation,
          );
          summary[countKey[outcome]] += 1;
          summary.records.push(applied.record);
          if (applied.newEnrollment) {
            summary.enrollments.push({
              studentId: student.id,
              enrollmentId: applied.newEnrollment.id,
              outcome,
            });
          }
        }
      });
    } catch (error) {
      await this.audit
        .log({
          userId: actorId,
          schoolId,
          action: 'STUDENT_PROMOTION_BATCH_FAILED',
          module: 'ACADEMICS',
          metadata: {
            total: entries.length,
            studentIds: entries.map((entry) => entry.studentId),
            error: error instanceof Error ? error.message : String(error),
          },
        })
        .catch(() => undefined);
      await this.recordFailedBulkEntries({
        schoolId,
        actorId,
        entries,
        yearMap,
        classes,
        sections,
        error,
      });
      throw error;
    }

    return summary;
  }

  async previewPromotion(
    schoolId: string,
    filters: {
      fromAcademicYearId?: string;
      toAcademicYearId?: string;
      fromClassId?: string;
      toClassId?: string;
      toSectionId?: string;
    },
  ) {
    const { fromAcademicYearId, toAcademicYearId, fromClassId } = filters;
    if (!fromAcademicYearId || !toAcademicYearId || !fromClassId) {
      throw new BadRequestException(
        'fromAcademicYearId, toAcademicYearId and fromClassId are required.',
      );
    }
    if (fromAcademicYearId === toAcademicYearId) {
      throw new BadRequestException('The destination academic year must be different from the current year.');
    }

    const [fromYear, toYear, fromClass, targetClass] = await Promise.all([
      this.prisma.academicYear.findFirst({ where: { id: fromAcademicYearId, schoolId } }),
      this.prisma.academicYear.findFirst({ where: { id: toAcademicYearId, schoolId } }),
      this.prisma.class.findFirst({ where: { id: fromClassId, schoolId } }),
      filters.toClassId
        ? this.prisma.class.findFirst({ where: { id: filters.toClassId, schoolId } })
        : Promise.resolve(null),
    ]);
    if (!fromYear) throw new NotFoundException('Current academic year not found');
    if (!toYear) throw new NotFoundException('Destination academic year not found');
    if (!fromClass) throw new NotFoundException('Source class not found');
    if (filters.toClassId && !targetClass) throw new NotFoundException('Destination class not found');
    if (CLOSED_YEAR_STATUSES.includes(toYear.status)) {
      throw new BadRequestException(
        `"${toYear.name}" is ${String(toYear.status).toLowerCase()} and its records are closed.`,
      );
    }
    if (filters.toSectionId && filters.toClassId) {
      const section = await this.prisma.section.findFirst({
        where: { id: filters.toSectionId, classId: filters.toClassId },
      });
      if (!section) throw new BadRequestException('Destination section does not belong to the selected class.');
    }

    const [classes, sections, policy, enrollments] = await Promise.all([
      this.prisma.class.findMany({
        where: { schoolId },
        select: { id: true, name: true, code: true, level: true, isActive: true },
      }),
      this.prisma.section.findMany({
        where: { class: { schoolId } },
        select: { id: true, classId: true, name: true, code: true, isActive: true },
      }),
      this.loadPolicyConfig(this.prisma, schoolId),
      this.prisma.enrollment.findMany({
        where: {
          schoolId,
          academicYearId: fromYear.id,
          classId: fromClass.id,
          status: EnrollmentStatus.ACTIVE,
        },
        include: {
          student: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              studentNumber: true,
              status: true,
            },
          },
          class: { select: { id: true, name: true, code: true, level: true, isActive: true } },
          section: { select: { id: true, name: true, code: true, isActive: true } },
        },
      }),
    ]);

    enrollments.sort((a: any, b: any) => {
      const aName = `${a.student?.lastName ?? ''} ${a.student?.firstName ?? ''}`.toLowerCase();
      const bName = `${b.student?.lastName ?? ''} ${b.student?.firstName ?? ''}`.toLowerCase();
      return aName.localeCompare(bName);
    });

    const studentIds = enrollments.map((enrollment: any) => enrollment.studentId);
    const [cards, promotions, destinationEnrollments] = await Promise.all([
      studentIds.length
        ? this.prisma.reportCard.findMany({
            where: {
              schoolId,
              academicYearId: fromYear.id,
              studentId: { in: studentIds },
            },
            orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
          })
        : Promise.resolve([]),
      studentIds.length
        ? this.prisma.studentPromotion.findMany({
            where: {
              schoolId,
              fromAcademicYearId: fromYear.id,
              toAcademicYearId: toYear.id,
              studentId: { in: studentIds },
            },
          })
        : Promise.resolve([]),
      studentIds.length
        ? this.prisma.enrollment.findMany({
            where: {
              schoolId,
              academicYearId: toYear.id,
              studentId: { in: studentIds },
            },
            include: { class: { select: { id: true, name: true } } },
          })
        : Promise.resolve([]),
    ]);

    const cardsByStudent = new Map<string, any[]>();
    for (const card of cards as any[]) {
      const list = cardsByStudent.get(card.studentId) || [];
      list.push(card);
      cardsByStudent.set(card.studentId, list);
    }
    const promotionByStudent = new Map<string, any>(
      (promotions as any[]).map((record) => [record.studentId, record]),
    );
    const destinationByStudent = new Map<string, any>(
      (destinationEnrollments as any[]).map((record) => [record.studentId, record]),
    );

    const orderedClasses = sortClasses(classes);

    const students = enrollments.map((enrollment: any) => {
      const reportCard = this.pickReportCard(cardsByStudent.get(enrollment.studentId) || []);
      const existingPromotion = promotionByStudent.get(enrollment.studentId) || null;
      const destinationEnrollment = destinationByStudent.get(enrollment.studentId) || null;
      const nextClass = this.nextClassFor(classes, enrollment.classId);
      const finalClass = this.isFinalClass(classes, enrollment.classId);

      const promotedTargetId = filters.toClassId || nextClass?.id || null;
      let promotedSectionId: string | null = null;
      if (filters.toSectionId) {
        const section = sections.find(
          (item: any) => item.id === filters.toSectionId && item.classId === promotedTargetId,
        );
        if (section) promotedSectionId = filters.toSectionId;
      }
      let repeatSectionId: string | null = enrollment.sectionId ?? null;
      if (filters.toSectionId) {
        const section = sections.find(
          (item: any) =>
            item.id === filters.toSectionId && item.classId === enrollment.classId,
        );
        if (section) repeatSectionId = filters.toSectionId;
      }

      const base = {
        fromYear,
        toYear,
        enrollment,
        student: enrollment.student,
        reportCard,
        existingPromotion,
        destinationEnrollment,
        classes,
        sections,
        policy,
        skipReasonCheck: true,
      };

      const byOutcome: Record<
        string,
        { eligible: boolean; errors: string[]; warnings: string[]; toClassId: string | null; toSectionId: string | null }
      > = {};
      for (const outcome of ALL_OUTCOMES) {
        const targetId =
          outcome === PromotionOutcome.PROMOTED
            ? promotedTargetId
            : outcome === PromotionOutcome.REPEATED
              ? enrollment.classId
              : null;
        const sectionId =
          outcome === PromotionOutcome.PROMOTED
            ? promotedSectionId
            : outcome === PromotionOutcome.REPEATED
              ? repeatSectionId
              : null;
        const evaluation = this.evaluateOutcome({
          ...base,
          outcome,
          toClassId: targetId,
          toSectionId: sectionId,
          reason: null,
        });
        byOutcome[outcome] = {
          eligible: evaluation.ok,
          errors: evaluation.errors,
          warnings: evaluation.warnings,
          toClassId: evaluation.toClassId,
          toSectionId: evaluation.toSectionId,
        };
      }

      const recommendedOutcome = nextClass
        ? PromotionOutcome.PROMOTED
        : finalClass
          ? PromotionOutcome.GRADUATED
          : PromotionOutcome.PROMOTED;
      const recommended = byOutcome[recommendedOutcome];
      let status: 'ELIGIBLE' | 'BLOCKED' | 'PENDING' | 'ALREADY_PROCESSED';
      if (existingPromotion?.status === PromotionRecordStatus.COMPLETED) {
        status = 'ALREADY_PROCESSED';
      } else if (existingPromotion?.status === PromotionRecordStatus.PENDING) {
        status = 'PENDING';
      } else {
        status = recommended?.eligible ? 'ELIGIBLE' : 'BLOCKED';
      }

      const blockers =
        status === 'ALREADY_PROCESSED'
          ? [
              `Already recorded as ${String(existingPromotion.outcome).toLowerCase().replace(/_/g, ' ')} for this academic transition.`,
            ]
          : status === 'PENDING'
            ? []
            : recommended?.errors ?? [];
      const warnings =
        status === 'PENDING'
          ? ['A pending review decision is on record. Process it with a final outcome when ready.']
          : recommended?.warnings ?? [];

      return {
        enrollmentId: enrollment.id,
        studentId: enrollment.studentId,
        studentName: [enrollment.student?.firstName, enrollment.student?.lastName]
          .filter(Boolean)
          .join(' '),
        studentNumber: enrollment.student?.studentNumber ?? null,
        studentStatus: enrollment.student?.status ?? null,
        academicYearId: fromYear.id,
        classId: enrollment.classId,
        className: enrollment.class?.name ?? fromClass.name,
        sectionId: enrollment.sectionId ?? null,
        sectionName: enrollment.section?.name ?? null,
        reportCard: reportCard
          ? {
              id: reportCard.id,
              status: reportCard.status,
              averagePercentage: reportCard.averagePercentage,
              promotionStatus: reportCard.promotionStatus,
              isIncomplete: reportCard.isIncomplete,
              termId: reportCard.termId ?? null,
            }
          : null,
        suggestedClassId: nextClass?.id ?? null,
        suggestedClassName: nextClass?.name ?? null,
        isFinalClass: finalClass,
        destinationEnrollment: destinationEnrollment
          ? {
              id: destinationEnrollment.id,
              status: destinationEnrollment.status,
              classId: destinationEnrollment.classId,
              className: destinationEnrollment.class?.name ?? null,
            }
          : null,
        existingPromotion: existingPromotion
          ? {
              id: existingPromotion.id,
              outcome: existingPromotion.outcome,
              status: existingPromotion.status,
              reason: existingPromotion.reason,
              toAcademicYearId: existingPromotion.toAcademicYearId,
              processedAt: existingPromotion.processedAt,
            }
          : null,
        eligibility: {
          status,
          eligible: status === 'ELIGIBLE',
          recommendedOutcome,
          blockers,
          warnings,
          byOutcome,
        },
      };
    });

    return {
      fromYear: { id: fromYear.id, name: fromYear.name, status: fromYear.status },
      toYear: { id: toYear.id, name: toYear.name, status: toYear.status },
      fromClass: { id: fromClass.id, name: fromClass.name, level: fromClass.level },
      toClass: targetClass
        ? { id: targetClass.id, name: targetClass.name, level: targetClass.level }
        : null,
      policy: {
        id: policy.id,
        name: policy.name,
        description: policy.description,
        minimumAverage: policy.minimumAverage,
        requirePublishedReportCard: policy.requirePublishedReportCard,
        allowIncompleteRecords: policy.allowIncompleteRecords,
        allowNotPromotedOverride: policy.allowNotPromotedOverride,
      },
      classes: orderedClasses.map((item: any) => ({
        id: item.id,
        name: item.name,
        level: item.level,
        isActive: item.isActive !== false,
      })),
      students,
      summary: {
        total: students.length,
        eligible: students.filter((item: any) => item.eligibility.status === 'ELIGIBLE').length,
        blocked: students.filter((item: any) => item.eligibility.status === 'BLOCKED').length,
        pending: students.filter((item: any) => item.eligibility.status === 'PENDING').length,
        alreadyProcessed: students.filter(
          (item: any) => item.eligibility.status === 'ALREADY_PROCESSED',
        ).length,
      },
    };
  }

  async getPromotionHistory(
    schoolId: string,
    filters: {
      fromAcademicYearId?: string;
      toAcademicYearId?: string;
      studentId?: string;
      outcome?: string;
      status?: string;
    },
  ) {
    const where: any = { schoolId };
    if (filters.fromAcademicYearId) where.fromAcademicYearId = filters.fromAcademicYearId;
    if (filters.toAcademicYearId) where.toAcademicYearId = filters.toAcademicYearId;
    if (filters.studentId) where.studentId = filters.studentId;
    if (filters.outcome) {
      const outcome = String(filters.outcome).trim().toUpperCase();
      if (!ALL_OUTCOMES.includes(outcome as PromotionOutcome)) {
        throw new BadRequestException(`Unsupported promotion outcome filter "${filters.outcome}".`);
      }
      where.outcome = outcome;
    }
    if (filters.status) {
      const status = String(filters.status).trim().toUpperCase();
      if (!Object.values(PromotionRecordStatus).includes(status as PromotionRecordStatus)) {
        throw new BadRequestException(`Unsupported promotion status filter "${filters.status}".`);
      }
      where.status = status;
    }

    const records = await this.prisma.studentPromotion.findMany({
      where,
      include: {
        student: {
          select: { id: true, firstName: true, lastName: true, studentNumber: true },
        },
        fromAcademicYear: { select: { id: true, name: true } },
        toAcademicYear: { select: { id: true, name: true } },
        fromClass: { select: { id: true, name: true } },
        toClass: { select: { id: true, name: true } },
        fromSection: { select: { id: true, name: true } },
        toSection: { select: { id: true, name: true } },
        reportCard: { select: { id: true, status: true, averagePercentage: true } },
      },
      orderBy: [{ processedAt: 'desc' }, { createdAt: 'desc' }],
      take: 1000,
    });

    return records.map((record: any) => ({
      id: record.id,
      studentId: record.studentId,
      studentName: [record.student?.firstName, record.student?.lastName]
        .filter(Boolean)
        .join(' '),
      studentNumber: record.student?.studentNumber ?? null,
      fromAcademicYearId: record.fromAcademicYearId,
      fromAcademicYearName: record.fromAcademicYear?.name ?? null,
      toAcademicYearId: record.toAcademicYearId,
      toAcademicYearName: record.toAcademicYear?.name ?? null,
      fromClassId: record.fromClassId,
      fromClassName: record.fromClass?.name ?? null,
      fromSectionId: record.fromSectionId,
      fromSectionName: record.fromSection?.name ?? null,
      toClassId: record.toClassId,
      toClassName: record.toClass?.name ?? null,
      toSectionId: record.toSectionId,
      toSectionName: record.toSection?.name ?? null,
      fromEnrollmentId: record.fromEnrollmentId,
      toEnrollmentId: record.toEnrollmentId,
      outcome: record.outcome,
      status: record.status,
      reason: record.reason,
      averagePercentage: record.averagePercentage,
      reportCardId: record.reportCardId,
      reportCardStatus: record.reportCard?.status ?? null,
      processedById: record.processedById,
      processedAt: record.processedAt,
      createdAt: record.createdAt,
    }));
  }
}
