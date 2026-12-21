import { Injectable, NotFoundException, BadRequestException, ConflictException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  CreateCampaignDto,
  UpdateCampaignDto,
  CreateStaffApplicationDto,
  SubmitApplicationDto,
  UpdateApplicationStatusDto,
  CreateDecisionDto,
  CreateOfferDto,
  ScheduleInterviewDto,
  AddApplicationDocumentDto
} from './dto/admissions.dto';
import { ApplicationStatus, DecisionType, OfferStatus, CampaignStatus, Prisma } from '@prisma/client';
import { OutboxService } from '../workflow/events/outbox.service';
import { DomainEvent } from '../workflow/events/domain-event';
import { SettingsService } from '../settings/settings.service';
import { sortClasses } from '../academics/class-order';
import { isValidPhone, normalizePhone } from '../common/utils/phone';
import { isUniqueViolation } from '../common/utils/prisma-errors';
import { PdfService } from '../common/pdf/pdf.service';
import { StorageService } from '../storage/storage.service';

@Injectable()
export class AdmissionsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private outbox: OutboxService,
    private settings: SettingsService,
    private pdf: PdfService,
    private storage: StorageService,
  ) {}

  async getDashboardMetrics(schoolId: string) {
    const [
      totalApplications,
      newApplications,
      underReview,
      offersIssued,
      offersAccepted,
      admitted,
      enrolled,
      campaigns
    ] = await Promise.all([
      this.prisma.admissionApplication.count({ where: { schoolId } }),
      this.prisma.admissionApplication.count({ where: { schoolId, status: ApplicationStatus.SUBMITTED } }),
      this.prisma.admissionApplication.count({ where: { schoolId, status: ApplicationStatus.UNDER_REVIEW } }),
      this.prisma.admissionOffer.count({ where: { schoolId, status: OfferStatus.ISSUED } }),
      this.prisma.admissionOffer.count({ where: { schoolId, status: OfferStatus.ACCEPTED } }),
      this.prisma.admissionApplication.count({ where: { schoolId, status: ApplicationStatus.ADMITTED } }),
      this.prisma.admissionApplication.count({ where: { schoolId, status: ApplicationStatus.ENROLLED } }),
      this.prisma.admissionCampaign.findMany({
        where: { schoolId, status: CampaignStatus.OPEN },
        include: { _count: { select: { applications: true } } }
      })
    ]);

    return {
      metrics: {
        totalApplications,
        newApplications,
        underReview,
        offersIssued,
        offersAccepted,
        admitted,
        enrolled
      },
      activeCampaigns: campaigns
    };
  }

  // Campaigns
  private validateCampaignDates(input: {
    startDate: Date;
    endDate: Date;
    applicationOpenDate: Date;
    applicationCloseDate: Date;
  }) {
    const start = new Date(input.startDate).getTime();
    const end = new Date(input.endDate).getTime();
    const open = new Date(input.applicationOpenDate).getTime();
    const close = new Date(input.applicationCloseDate).getTime();
    if ([start, end, open, close].some((value) => Number.isNaN(value))) {
      throw new BadRequestException('Enter valid campaign dates.');
    }
    if (end < start) throw new BadRequestException('The campaign end date cannot be before its start date.');
    if (close < open) throw new BadRequestException('The application closing date cannot be before the opening date.');
    if (end < close) throw new BadRequestException('The campaign end date cannot be before applications close.');
  }

  async createCampaign(schoolId: string, dto: CreateCampaignDto, actorId?: string) {
    const academicYear = await this.prisma.academicYear.findFirst({
      where: { id: dto.academicYearId, schoolId },
      select: { id: true },
    });
    if (!academicYear) throw new BadRequestException('Select a valid academic year for this school.');

    this.validateCampaignDates(dto);
    const slug = String(dto.slug || '').trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
    if (slug.length < 3) throw new BadRequestException('Provide a URL slug with at least 3 characters.');
    const name = String(dto.name || '').trim();
    if (!name) throw new BadRequestException('Campaign name is required.');

    try {
      return await this.prisma.$transaction(async (tx) => {
        const campaign = await tx.admissionCampaign.create({
          data: {
            ...dto,
            name,
            slug,
            description: dto.description?.trim() || null,
            instructions: dto.instructions?.trim() || null,
            schoolId,
          },
          include: { academicYear: true, _count: { select: { applications: true } } },
        });
        await this.audit.log(
          {
            userId: actorId,
            schoolId,
            action: 'ADMISSION_CAMPAIGN_CREATED',
            module: 'ADMISSIONS',
            resourceId: campaign.id,
            metadata: { name, slug },
          },
          tx,
        );
        return campaign;
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('A campaign with this URL slug already exists in your school.');
      }
      throw error;
    }
  }

  async updateCampaign(schoolId: string, id: string, dto: UpdateCampaignDto, actorId: string) {
    const existing = await this.prisma.admissionCampaign.findFirst({ where: { id, schoolId } });
    if (!existing) throw new NotFoundException('Admission campaign not found.');

    const mergedDates = {
      startDate: dto.startDate ?? existing.startDate,
      endDate: dto.endDate ?? existing.endDate,
      applicationOpenDate: dto.applicationOpenDate ?? existing.applicationOpenDate,
      applicationCloseDate: dto.applicationCloseDate ?? existing.applicationCloseDate,
    };
    this.validateCampaignDates(mergedDates);

    if (dto.status === CampaignStatus.OPEN) {
      if (new Date(mergedDates.applicationCloseDate).getTime() < Date.now()) {
        throw new BadRequestException('Cannot open a campaign whose application closing date has already passed.');
      }
      if (new Date(mergedDates.startDate).getTime() > new Date(mergedDates.endDate).getTime()) {
        throw new BadRequestException('Fix the campaign dates before opening it.');
      }
    }

    const data = {
      ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
      ...(dto.description !== undefined ? { description: dto.description.trim() || null } : {}),
      ...(dto.instructions !== undefined ? { instructions: dto.instructions.trim() || null } : {}),
      ...(dto.startDate !== undefined ? { startDate: dto.startDate } : {}),
      ...(dto.endDate !== undefined ? { endDate: dto.endDate } : {}),
      ...(dto.applicationOpenDate !== undefined ? { applicationOpenDate: dto.applicationOpenDate } : {}),
      ...(dto.applicationCloseDate !== undefined ? { applicationCloseDate: dto.applicationCloseDate } : {}),
      ...(dto.applicationFee !== undefined ? { applicationFee: dto.applicationFee } : {}),
      ...(dto.status !== undefined ? { status: dto.status } : {}),
    };

    const campaign = await this.prisma.admissionCampaign.update({
      where: { id },
      data,
      include: { academicYear: true, _count: { select: { applications: true } } },
    });
    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'ADMISSION_CAMPAIGN_UPDATED',
      module: 'ADMISSIONS',
      resourceId: id,
      metadata: { changedFields: Object.keys(data), status: campaign.status },
    });
    return campaign;
  }

  async findAllCampaigns(schoolId: string) {
    return this.prisma.admissionCampaign.findMany({
      where: { schoolId },
      include: { academicYear: true, _count: { select: { applications: true } } },
      orderBy: { createdAt: 'desc' }
    });
  }

  async getPublicCampaign(slug: string) {
    const now = new Date();
    const campaign = await this.prisma.admissionCampaign.findFirst({
      where: {
        slug,
        status: CampaignStatus.OPEN,
        applicationOpenDate: { lte: now },
        applicationCloseDate: { gte: now },
        school: { status: 'ACTIVE' },
      },
      include: {
        academicYear: true,
        school: { select: { name: true, slug: true, logo: true, logoAssetId: true, currency: true } },
      },
    });

    if (!campaign) {
      throw new NotFoundException('This admissions campaign is not open for applications.');
    }

    const classes = await this.prisma.class.findMany({
      where: { schoolId: campaign.schoolId, isActive: true },
      select: { id: true, name: true, code: true, level: true },
      orderBy: [{ level: 'asc' }, { name: 'asc' }],
    });

    const logo = await this.storage.resolvePublicUrlForCapability(
      campaign.schoolId,
      campaign.school.logoAssetId,
      'SCHOOL_LOGO',
    );

    return {
      ...campaign,
      school: { ...campaign.school, logo: logo ?? campaign.school.logo },
      classes: sortClasses(classes),
    };
  }

  async submitPublicApplication(slug: string, dto: SubmitApplicationDto) {
    const now = new Date();
    const campaign = await this.prisma.admissionCampaign.findFirst({
      where: {
        slug,
        status: CampaignStatus.OPEN,
        applicationOpenDate: { lte: now },
        applicationCloseDate: { gte: now },
        school: { status: 'ACTIVE' },
      },
    });

    if (!campaign) {
      throw new NotFoundException('This admissions campaign is not open for applications.');
    }

    if (dto.campaignId !== campaign.id) {
      throw new BadRequestException('The application campaign does not match this form.');
    }
    if (dto.academicYearId !== campaign.academicYearId) {
      throw new BadRequestException('The selected academic year is not valid for this campaign.');
    }

    const applicantClass = await this.prisma.class.findFirst({
      where: { id: dto.classId, schoolId: campaign.schoolId, isActive: true },
    });
    if (!applicantClass) {
      throw new BadRequestException('The selected class is not available for this school.');
    }

    return this.submitApplication(campaign.schoolId, dto);
  }

  // Applications
  async createStaffApplication(schoolId: string, dto: CreateStaffApplicationDto, actorId: string) {
    const academicYear = await this.prisma.academicYear.findFirst({
      where: { id: dto.academicYearId, schoolId },
      select: { id: true },
    });
    if (!academicYear) throw new BadRequestException('Select a valid academic year for this school.');

    const applicantClass = await this.prisma.class.findFirst({
      where: { id: dto.classId, schoolId, isActive: true },
      select: { id: true },
    });
    if (!applicantClass) throw new BadRequestException('Select a valid class for this school.');

    let campaignId = dto.campaignId;
    if (campaignId) {
      const campaign = await this.prisma.admissionCampaign.findFirst({
        where: { id: campaignId, schoolId },
        select: { id: true, academicYearId: true },
      });
      if (!campaign) throw new BadRequestException('Select a valid admission campaign.');
      if (campaign.academicYearId !== dto.academicYearId) {
        throw new BadRequestException('The selected campaign belongs to a different academic year.');
      }
    } else {
      const existing = await this.prisma.admissionCampaign.findFirst({
        where: { schoolId, academicYearId: dto.academicYearId, slug: `walk-in-${dto.academicYearId.slice(0, 8)}` },
        select: { id: true },
      });
      if (existing) {
        campaignId = existing.id;
      } else {
        const now = new Date();
        const end = new Date(now);
        end.setMonth(end.getMonth() + 6);
        const created = await this.prisma.admissionCampaign.create({
          data: {
            schoolId,
            academicYearId: dto.academicYearId,
            name: 'Front Desk / Walk-in Applications',
            slug: `walk-in-${dto.academicYearId.slice(0, 8)}-${Date.now().toString(36)}`,
            description: 'Internal campaign for applications recorded at the school front desk.',
            startDate: now,
            endDate: end,
            applicationOpenDate: now,
            applicationCloseDate: end,
            status: CampaignStatus.OPEN,
          },
          select: { id: true },
        });
        campaignId = created.id;
      }
    }

    if (!dto.dateOfBirth || Number.isNaN(new Date(dto.dateOfBirth).getTime())) {
      throw new BadRequestException('Enter a valid date of birth.');
    }
    if (new Date(dto.dateOfBirth).getTime() > Date.now()) {
      throw new BadRequestException('Date of birth cannot be in the future.');
    }
    const phone = normalizePhone(dto.guardianPhone);
    if (!phone || !isValidPhone(phone)) {
      throw new BadRequestException('Enter a valid guardian phone number.');
    }

    const application = await this.submitApplication(schoolId, {
      campaignId: campaignId!,
      academicYearId: dto.academicYearId,
      classId: dto.classId,
      firstName: dto.firstName.trim(),
      middleName: dto.middleName?.trim() || undefined,
      lastName: dto.lastName.trim(),
      dateOfBirth: dto.dateOfBirth,
      gender: dto.gender,
      guardians: [
        {
          firstName: dto.guardianFirstName.trim(),
          lastName: dto.guardianLastName.trim(),
          relationship: dto.guardianRelationship.trim(),
          email: dto.guardianEmail?.trim().toLowerCase() || '',
          phone,
          isPrimary: true,
        },
      ],
    } as any, actorId);

    return this.findOneApplication(schoolId, application.id);
  }

  async submitApplication(schoolId: string, dto: SubmitApplicationDto, actorId?: string) {
    const { guardians, ...appData } = dto;
    if (!guardians?.length) {
      throw new BadRequestException('At least one parent or guardian is required.');
    }
    if (!dto.dateOfBirth || Number.isNaN(new Date(dto.dateOfBirth).getTime())) {
      throw new BadRequestException('Enter a valid date of birth.');
    }
    if (new Date(dto.dateOfBirth).getTime() > Date.now()) {
      throw new BadRequestException('Date of birth cannot be in the future.');
    }

    const reference = await this.settings.generateNextNumber(schoolId, 'ADMISSION_APPLICATION');

    return this.prisma.$transaction(async (tx) => {
      const application = await tx.admissionApplication.create({
        data: {
          ...appData,
          schoolId,
          reference,
          status: ApplicationStatus.SUBMITTED,
          guardians: {
            create: guardians
          }
        }
      });

      await this.audit.log({
        userId: actorId,
        schoolId,
        action: 'APPLICATION_SUBMITTED',
        module: 'ADMISSIONS',
        resourceId: application.id,
        metadata: { reference }
      }, tx);

      return application;
    });
  }

  async findAllApplications(schoolId: string, filters: any = {}) {
    const search = typeof filters?.search === 'string' ? filters.search.trim() : '';
    const where: Prisma.AdmissionApplicationWhereInput = { schoolId };

    for (const key of ['campaignId', 'academicYearId', 'classId'] as const) {
      const value = filters?.[key];
      if (typeof value === 'string' && value.trim()) {
        (where as any)[key] = value.trim();
      }
    }
    const status = typeof filters?.status === 'string' ? filters.status.trim() : '';
    if (status && Object.values(ApplicationStatus).includes(status as ApplicationStatus)) {
      where.status = status as ApplicationStatus;
    }

    if (search) {
      where.OR = [
        { firstName: { contains: search, mode: 'insensitive' } },
        { lastName: { contains: search, mode: 'insensitive' } },
        { reference: { contains: search, mode: 'insensitive' } },
        {
          guardians: {
            some: {
              OR: [
                { firstName: { contains: search, mode: 'insensitive' } },
                { lastName: { contains: search, mode: 'insensitive' } },
                { email: { contains: search, mode: 'insensitive' } },
                { phone: { contains: search, mode: 'insensitive' } },
              ],
            },
          },
        },
      ];
    }

    return this.prisma.admissionApplication.findMany({
      where,
      include: {
        campaign: true,
        academicYear: true,
        class: true,
        guardians: true
      },
      orderBy: { createdAt: 'desc' }
    });
  }

  async findOneApplication(schoolId: string, id: string) {
    const application = await this.prisma.admissionApplication.findFirst({
      where: { id, schoolId },
      include: {
        campaign: true,
        academicYear: true,
        class: true,
        guardians: true,
        documents: true,
        interviews: { include: { interviewer: true } },
        assessments: true,
        decisions: { include: { decisionMaker: true } },
        offers: true
      }
    });
    if (!application) throw new NotFoundException('Application not found');
    return application;
  }

  private static readonly MANUAL_TRANSITIONS: Record<string, ApplicationStatus[]> = {
    DRAFT: [ApplicationStatus.SUBMITTED, ApplicationStatus.WITHDRAWN],
    SUBMITTED: [ApplicationStatus.UNDER_REVIEW, ApplicationStatus.DOCUMENTS_REQUIRED, ApplicationStatus.WITHDRAWN],
    UNDER_REVIEW: [
      ApplicationStatus.DOCUMENTS_REQUIRED,
      ApplicationStatus.SCREENING,
      ApplicationStatus.INTERVIEW_SCHEDULED,
      ApplicationStatus.ASSESSMENT_PENDING,
      ApplicationStatus.DECISION_PENDING,
      ApplicationStatus.WITHDRAWN,
    ],
    DOCUMENTS_REQUIRED: [ApplicationStatus.UNDER_REVIEW, ApplicationStatus.WITHDRAWN],
    SCREENING: [ApplicationStatus.INTERVIEW_SCHEDULED, ApplicationStatus.ASSESSMENT_PENDING, ApplicationStatus.DECISION_PENDING, ApplicationStatus.WITHDRAWN],
    INTERVIEW_SCHEDULED: [ApplicationStatus.SCREENING, ApplicationStatus.ASSESSMENT_PENDING, ApplicationStatus.DECISION_PENDING, ApplicationStatus.WITHDRAWN],
    ASSESSMENT_PENDING: [ApplicationStatus.ASSESSMENT_COMPLETED, ApplicationStatus.DECISION_PENDING, ApplicationStatus.WITHDRAWN],
    ASSESSMENT_COMPLETED: [ApplicationStatus.DECISION_PENDING, ApplicationStatus.WITHDRAWN],
    DECISION_PENDING: [ApplicationStatus.UNDER_REVIEW, ApplicationStatus.WITHDRAWN],
    OFFERED: [ApplicationStatus.WITHDRAWN, ApplicationStatus.EXPIRED],
    ACCEPTED: [ApplicationStatus.WITHDRAWN],
    WAITLISTED: [ApplicationStatus.UNDER_REVIEW, ApplicationStatus.DECISION_PENDING, ApplicationStatus.WITHDRAWN, ApplicationStatus.EXPIRED],
    REJECTED: [ApplicationStatus.UNDER_REVIEW],
    WITHDRAWN: [],
    EXPIRED: [],
    ADMITTED: [ApplicationStatus.ENROLLED],
    ENROLLED: [],
  };

  async updateApplicationStatus(schoolId: string, id: string, dto: UpdateApplicationStatusDto, actorId: string) {
    const application = await this.prisma.admissionApplication.findFirst({ where: { id, schoolId } });
    if (!application) throw new NotFoundException('Application not found');
    if (application.status === dto.status) return application;

    const allowed = AdmissionsService.MANUAL_TRANSITIONS[String(application.status)] || [];
    if (!allowed.includes(dto.status)) {
      throw new BadRequestException(
        `Application cannot move from ${application.status} to ${dto.status}. Offers, acceptance and enrollment have their own dedicated steps.`,
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.admissionApplication.update({
        where: { id },
        data: { status: dto.status }
      });

      await this.audit.log({
        userId: actorId,
        schoolId,
        action: 'APPLICATION_STATUS_UPDATED',
        module: 'ADMISSIONS',
        resourceId: id,
        metadata: { from: application.status, to: dto.status, notes: dto.notes }
      }, tx);

      return updated;
    });
  }

  // Decisions & Offers
  async makeDecision(schoolId: string, applicationId: string, dto: CreateDecisionDto, actorId: string) {
    const application = await this.prisma.admissionApplication.findFirst({
      where: { id: applicationId, schoolId },
      select: { id: true, status: true },
    });
    if (!application) {
      throw new NotFoundException('Application not found.');
    }
    if (['ENROLLED', 'WITHDRAWN', 'EXPIRED', 'OFFERED', 'ACCEPTED'].includes(String(application.status))) {
      throw new BadRequestException('This application can no longer receive a decision.');
    }

    return this.prisma.$transaction(async (tx) => {
      const decision = await tx.admissionDecision.create({
        data: {
          ...dto,
          applicationId,
          decisionMakerId: actorId
        }
      });

      let newStatus: ApplicationStatus = ApplicationStatus.DECISION_PENDING;
      if (dto.decision === DecisionType.ADMIT) newStatus = ApplicationStatus.DECISION_PENDING;
      else if (dto.decision === DecisionType.REJECT) newStatus = ApplicationStatus.REJECTED;
      else if (dto.decision === DecisionType.WAITLIST) newStatus = ApplicationStatus.WAITLISTED;

      await tx.admissionApplication.update({
        where: { id: applicationId },
        data: { status: newStatus }
      });

      await this.audit.log(
        {
          userId: actorId,
          schoolId,
          action: 'ADMISSION_DECISION_RECORDED',
          module: 'ADMISSIONS',
          resourceId: applicationId,
          metadata: { decision: dto.decision, from: application.status, to: newStatus },
        },
        tx,
      );

      return decision;
    });
  }

  async issueOffer(schoolId: string, applicationId: string, dto: CreateOfferDto, actorId: string) {
    const application = await this.prisma.admissionApplication.findFirst({
      where: { id: applicationId, schoolId },
      include: { class: true, academicYear: true, offers: true }
    });
    if (!application) throw new NotFoundException('Application not found');
    if (application.studentId || ['ENROLLED', 'REJECTED', 'WITHDRAWN', 'EXPIRED', 'ACCEPTED'].includes(String(application.status))) {
      throw new BadRequestException('This application is not eligible for a new admission offer.');
    }
    const hasActiveOffer = application.offers.some(
      (offer) =>
        offer.status === OfferStatus.ACCEPTED ||
        (offer.status === OfferStatus.ISSUED && new Date(offer.expiryDate).getTime() >= Date.now()),
    );
    if (hasActiveOffer) {
      throw new ConflictException('An active offer already exists for this application.');
    }
    if (!dto.expiryDate || Number.isNaN(new Date(dto.expiryDate).getTime())) {
      throw new BadRequestException('Enter a valid offer expiry date.');
    }
    if (new Date(dto.expiryDate).getTime() <= Date.now()) {
      throw new BadRequestException('Offer expiry date must be in the future.');
    }

    const school = await this.prisma.school.findUnique({ where: { id: schoolId }, select: { code: true } });
    const baseReference = await this.settings.generateNextNumber(schoolId, 'ADMISSION_OFFER');
    let reference = `${school?.code || 'SCH'}-${baseReference}`;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const clash = await this.prisma.admissionOffer.findUnique({ where: { reference }, select: { id: true } });
      if (!clash) break;
      reference = `${school?.code || 'SCH'}-${baseReference}-${attempt + 1}`;
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.admissionOffer.updateMany({
        where: {
          applicationId,
          status: OfferStatus.ISSUED,
          expiryDate: { lt: new Date() },
        },
        data: { status: OfferStatus.EXPIRED },
      });
      const offer = await tx.admissionOffer.create({
        data: {
          ...dto,
          applicationId,
          schoolId,
          reference,
          classId: application.classId,
          academicYearId: application.academicYearId,
          status: OfferStatus.ISSUED
        }
      });

      await tx.admissionApplication.update({
        where: { id: applicationId },
        data: { status: ApplicationStatus.OFFERED }
      });

      await this.audit.log(
        {
          userId: actorId,
          schoolId,
          action: 'ADMISSION_OFFER_ISSUED',
          module: 'ADMISSIONS',
          resourceId: offer.id,
          metadata: { applicationId, reference, expiryDate: dto.expiryDate },
        },
        tx,
      );

      return offer;
    });
  }

  async acceptOffer(offerId: string) {
    const offer = await this.prisma.admissionOffer.findUnique({
      where: { id: offerId },
      include: { application: true }
    });
    if (!offer) throw new NotFoundException('Offer not found');
    if (offer.status === OfferStatus.ACCEPTED) return offer;
    if (offer.status !== OfferStatus.ISSUED) throw new BadRequestException('Offer is not in ISSUED status');
    if (new Date(offer.expiryDate).getTime() < Date.now()) {
      await this.prisma.admissionOffer.update({
        where: { id: offerId },
        data: { status: OfferStatus.EXPIRED },
      });
      throw new BadRequestException('This offer has expired. Ask the school to issue a new offer.');
    }

    return this.prisma.$transaction(async (tx) => {
      const updatedOffer = await tx.admissionOffer.update({
        where: { id: offerId },
        data: {
          status: OfferStatus.ACCEPTED,
          acceptanceDate: new Date()
        }
      });

      await tx.admissionApplication.update({
        where: { id: offer.applicationId },
        data: { status: ApplicationStatus.ACCEPTED }
      });

      await this.audit.log(
        {
          schoolId: offer.schoolId,
          action: 'ADMISSION_OFFER_ACCEPTED',
          module: 'ADMISSIONS',
          resourceId: offer.id,
          metadata: { applicationId: offer.applicationId },
        },
        tx,
      );

      return updatedOffer;
    });
  }

  // Finalization: Create Student & Enrollment
  async confirmAdmission(schoolId: string, applicationId: string, actorId: string) {
    const application = await this.prisma.admissionApplication.findFirst({
      where: { id: applicationId, schoolId, status: ApplicationStatus.ACCEPTED },
      include: { guardians: true, class: true, offers: true }
    });
    if (!application) throw new BadRequestException('Application must be in ACCEPTED status to confirm admission');
    if (application.studentId) {
      throw new ConflictException('This application has already been enrolled as a student.');
    }
    if (!application.offers.some((offer) => offer.status === OfferStatus.ACCEPTED)) {
      throw new BadRequestException('A guardian-accepted offer is required before enrollment.');
    }

    const activeAcademicYear = await this.prisma.enrollment.findFirst({
      where: {
        schoolId,
        studentId: { not: '' },
        academicYearId: application.academicYearId,
        classId: application.classId,
        status: 'ACTIVE',
        student: {
          firstName: { equals: application.firstName, mode: 'insensitive' },
          lastName: { equals: application.lastName, mode: 'insensitive' },
          dateOfBirth: application.dateOfBirth,
        },
      },
      select: { id: true, studentId: true },
    });
    if (activeAcademicYear) {
      throw new ConflictException('A matching student is already actively enrolled in this class for the academic year.');
    }

    return this.prisma.$transaction(async (tx) => {
      // 1. Create Student
      const studentNumber = await this.settings.generateNextNumber(schoolId, 'STUDENT');
      const admissionNumber = await this.settings.generateNextNumber(schoolId, 'ADMISSION');

      const student = await tx.student.create({
        data: {
          schoolId,
          firstName: application.firstName,
          middleName: application.middleName,
          lastName: application.lastName,
          studentNumber,
          admissionNumber,
          admissionDate: new Date(),
          dateOfBirth: application.dateOfBirth,
          gender: application.gender,
          status: 'ACTIVE'
        }
      });

      // 2. Link Guardians
      for (const appGuardian of application.guardians) {
        // Find or create guardian; every guardian needs a valid unique phone.
        const guardianPhone = normalizePhone(appGuardian.phone);
        if (!guardianPhone || !isValidPhone(guardianPhone)) {
          throw new BadRequestException(
            `A valid phone number is required for guardian ${appGuardian.firstName || ''} ${appGuardian.lastName || ''}.`.replace(/\s+/g, ' ').trim(),
          );
        }
        const appGuardianEmail = appGuardian.email?.trim().toLowerCase() || undefined;
        const orConditions: Prisma.GuardianWhereInput[] = [];
        if (appGuardianEmail) orConditions.push({ email: appGuardianEmail });
        orConditions.push({ phone: guardianPhone });
        let guardian = await tx.guardian.findFirst({ where: { OR: orConditions } });

        if (!guardian) {
          try {
            guardian = await tx.guardian.create({
              data: {
                firstName: appGuardian.firstName,
                lastName: appGuardian.lastName,
                email: appGuardianEmail,
                phone: guardianPhone,
                address: appGuardian.address
              }
            });
          } catch (error) {
            if (isUniqueViolation(error)) {
              guardian = await tx.guardian.findFirst({ where: { OR: orConditions } });
              if (!guardian) {
                throw new ConflictException('This guardian phone number is already registered to another guardian.');
              }
            } else {
              throw error;
            }
          }
        }

        await tx.studentGuardian.create({
          data: {
            studentId: student.id,
            guardianId: guardian.id,
            relation: appGuardian.relationship,
            isPrimary: appGuardian.isPrimary
          }
        });
      }

      // 3. Create Enrollment
      await tx.enrollment.create({
        data: {
          schoolId,
          studentId: student.id,
          academicYearId: application.academicYearId,
          classId: application.classId,
          status: 'ACTIVE'
        }
      });

      // 4. Update Application
      await tx.admissionApplication.update({
        where: { id: applicationId },
        data: {
          status: ApplicationStatus.ENROLLED,
          studentId: student.id
        }
      });

      await this.audit.log({
        userId: actorId,
        schoolId,
        action: 'ADMISSION_CONFIRMED',
        module: 'ADMISSIONS',
        resourceId: student.id,
        metadata: { applicationId, studentNumber, admissionNumber }
      });

      // Dispatch integration event
      await this.outbox.dispatch(
        new DomainEvent(
          'ADMISSION_CONFIRMED',
          'STUDENT',
          student.id,
          {
            applicationId,
            studentId: student.id,
            academicYearId: application.academicYearId,
            classId: application.classId,
          },
          schoolId,
          actorId,
          { applicationId },
          applicationId, // Use applicationId as correlationId
        ),
        tx,
      );

      return student;
    });
  }

  async generateAdmissionLetter(schoolId: string, applicationId: string, actorId: string) {
    const application = await this.prisma.admissionApplication.findFirst({
      where: { id: applicationId, schoolId },
      include: {
        class: true,
        academicYear: true,
        guardians: true,
        offers: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!application) throw new NotFoundException('Application not found');

    const offer =
      application.offers.find((item) => item.status === OfferStatus.ACCEPTED) ||
      application.offers.find((item) => item.status === OfferStatus.ISSUED) ||
      application.offers[0];
    if (!offer) {
      throw new BadRequestException('An admission offer must be issued before a letter can be generated.');
    }

    const school = await this.prisma.school.findUnique({ where: { id: schoolId } });
    if (!school) throw new NotFoundException('School not found');

    const guardian =
      application.guardians.find((item) => item.isPrimary) || application.guardians[0] || null;

    const buffer = await this.pdf.renderAdmissionLetterPdf({
      school: {
        id: school.id,
        name: school.name,
        address: school.address,
        phone: school.phone,
        email: school.email,
        logo: school.logo,
        logoAssetId: school.logoAssetId,
        motto: school.motto,
        principalName: school.principalName,
        signatureUrl: school.signatureUrl,
        signatureAssetId: school.signatureAssetId,
        stampAssetId: school.stampAssetId,
        primaryColor: (school as any).primaryColor,
      },
      application: {
        reference: application.reference,
        firstName: application.firstName,
        middleName: application.middleName,
        lastName: application.lastName,
        dateOfBirth: application.dateOfBirth,
        gender: application.gender,
        status: application.status,
      },
      class: { name: application.class?.name },
      academicYear: { name: application.academicYear?.name },
      offer: {
        reference: offer.reference,
        offerDate: offer.offerDate,
        expiryDate: offer.expiryDate,
        conditions: offer.conditions,
        status: offer.status,
        acceptanceDate: offer.acceptanceDate,
      },
      guardian: guardian
        ? {
            firstName: guardian.firstName,
            lastName: guardian.lastName,
            relationship: guardian.relationship,
            address: guardian.address,
          }
        : null,
      generatedAt: new Date(),
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'ADMISSION_LETTER_GENERATED',
      module: 'ADMISSIONS',
      resourceId: applicationId,
      metadata: { offerId: offer.id, offerReference: offer.reference },
    });

    const safeName = [application.firstName, application.lastName]
      .filter(Boolean)
      .join('-')
      .replace(/[^a-zA-Z0-9_-]/g, '');
    const filename = `admission-letter-${safeName || application.reference}.pdf`;
    return { buffer, filename };
  }

  async addApplicationDocument(
    schoolId: string,
    applicationId: string,
    dto: AddApplicationDocumentDto,
    actorId: string,
  ) {
    const application = await this.prisma.admissionApplication.findFirst({
      where: { id: applicationId, schoolId },
      select: { id: true },
    });
    if (!application) throw new NotFoundException('Application not found.');
    const asset = await this.storage.bindAsset(schoolId, dto.fileAssetId, 'ADMISSION_DOCUMENT', { id: actorId });
    const existing = await this.prisma.admissionApplicationDocument.findFirst({
      where: { applicationId, fileAssetId: dto.fileAssetId },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException('This file is already attached to the application.');
    }
    const document = await this.prisma.admissionApplicationDocument.create({
      data: {
        applicationId,
        documentType: dto.documentType.trim(),
        title: dto.title.trim(),
        isRequired: dto.isRequired ?? true,
        fileUrl: asset?.storageKey ?? dto.fileAssetId,
        storageKey: asset?.storageKey ?? dto.fileAssetId,
        fileAssetId: dto.fileAssetId,
      },
    });
    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'ADMISSION_DOCUMENT_ADDED',
      module: 'ADMISSIONS',
      resourceId: document.id,
      metadata: { applicationId, fileAssetId: dto.fileAssetId },
    });
    return document;
  }

  async deleteApplicationDocument(schoolId: string, documentId: string, actorId: string) {
    const document = await this.prisma.admissionApplicationDocument.findFirst({
      where: { id: documentId, application: { schoolId } },
    });
    if (!document) throw new NotFoundException('Document not found.');
    await this.prisma.admissionApplicationDocument.delete({ where: { id: document.id } });
    if (document.fileAssetId) {
      await this.storage.retireIfUnreferenced(schoolId, document.fileAssetId);
    }
    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'ADMISSION_DOCUMENT_DELETED',
      module: 'ADMISSIONS',
      resourceId: document.id,
      metadata: { fileAssetId: document.fileAssetId },
    });
    return { success: true };
  }
}
