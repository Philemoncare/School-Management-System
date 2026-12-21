import { BadRequestException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { networkInterfaces } from 'os';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { PdfService } from '../common/pdf/pdf.service';
import { PythonClientService } from '../common/python/python-client.service';
import { StorageService } from '../storage/storage.service';

const DEFAULT_TEMPLATE = {
  orientation: 'PORTRAIT',
  layout: 'CREST',
  theme: 'FOREST',
  primaryColor: null as string | null,
  secondaryColor: null as string | null,
  fontFamily: 'MODERN',
  showLogo: true,
  showPhoto: true,
  showQr: true,
  showBarcode: true,
  showSignature: true,
  showStamp: true,
  showMotto: true,
  showEmergencyContact: true,
  expiryEnabled: false,
  expiryMonths: 12,
  signatoryName: null as string | null,
  backNote: null as string | null,
};

const ID_LAYOUTS = ['CREST', 'LUMEN', 'HERITAGE', 'PULSE'];
const FONT_FAMILIES = ['MODERN', 'CLASSIC', 'TECH'];

const THEMES = ['FOREST', 'OCEAN', 'ROYAL', 'SUNSET', 'MONOCHROME'];
const CARD_INCLUDE = {
  student: true,
  academicYear: true,
} as const;

@Injectable()
export class IdCardsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private pdf: PdfService,
    private storage: StorageService,
    private python?: PythonClientService,
  ) {}

  private isLocalHostname(hostname: string) {
    const value = String(hostname || '').replace(/^\[|\]$/g, '').toLowerCase();
    return value === 'localhost' || value === '127.0.0.1' || value === '::1' || value === '0.0.0.0';
  }

  private detectLanIpv4() {
    const candidates: Array<{ address: string; score: number }> = [];
    for (const [name, entries] of Object.entries(networkInterfaces())) {
      const lower = String(name || '').toLowerCase();
      const virtual = /(docker|veth|vmware|virtualbox|hyper-v|vethernet|wsl|tailscale|zerotier|loopback|tun|tap|utun|bridge)/.test(lower);
      for (const entry of entries || []) {
        if (entry.family !== 'IPv4' || entry.internal) continue;
        const address = entry.address;
        if (!address || address.startsWith('127.') || address.startsWith('169.254.')) continue;
        let score = 0;
        if (/(wi-?fi|wireless|wlan)/.test(lower)) score += 5;
        else if (/(ethernet|^eth|^en\d)/.test(lower)) score += 4;
        if (address.startsWith('192.168.')) score += 2;
        else if (address.startsWith('10.')) score += 1;
        else if (/^172\.(1[6-9]|2\d|3[01])\./.test(address)) score += 1;
        if (virtual) score -= 12;
        candidates.push({ address, score });
      }
    }
    candidates.sort((a, b) => b.score - a.score);
    return candidates[0]?.score >= 0 ? candidates[0].address : null;
  }

  private verifyBaseUrl() {
    // Printed QR codes must resolve on the public web app, not only a developer
    // machine; PUBLIC_APP_URL/APP_URL is required for non-local deployments.
    const configured = (
      process.env.PUBLIC_APP_URL ||
      process.env.APP_URL ||
      process.env.FRONTEND_URL ||
      'http://localhost:3000'
    )
      .trim()
      .replace(/\/+$/, '');
    try {
      const parsed = new URL(configured);
      if (this.isLocalHostname(parsed.hostname)) {
        const lan = this.detectLanIpv4();
        if (lan) {
          // In local development a phone scanning the QR cannot reach localhost;
          // use this machine's LAN address so same-network devices can open it.
          parsed.hostname = lan;
          return parsed.toString().replace(/\/+$/, '');
        }
      }
    } catch {
      // Fall through to the configured value if it cannot be parsed.
    }
    return configured;
  }

  async generateQr(data: string, size = 420) {
    const value = String(data || '').trim();
    if (!value || value.length > 2048) throw new BadRequestException('Provide QR data between 1 and 2048 characters.');
    if (!this.python) throw new ServiceUnavailableException('Python QR service is not configured.');
    const png = await this.python.generateQrPng(value, { size, errorCorrection: 'M' });
    if (!png) {
      throw new ServiceUnavailableException(
        'The Python QR service is unavailable. Start python-services (uvicorn app:app --port 8001) and try again.',
      );
    }
    return png;
  }

  qrHealth() {
    if (!this.python) return { reachable: false, error: 'Python QR service is not configured.' };
    return this.python.health();
  }

  private templateSnapshot(template: any) {
    return {
      orientation: template.orientation,
      layout: template.layout || 'CREST',
      theme: template.theme,
      primaryColor: template.primaryColor || null,
      secondaryColor: template.secondaryColor || null,
      fontFamily: template.fontFamily || 'MODERN',
      showLogo: template.showLogo,
      showPhoto: template.showPhoto,
      showQr: template.showQr,
      showBarcode: template.showBarcode,
      showSignature: template.showSignature,
      showStamp: template.showStamp,
      showMotto: template.showMotto,
      showEmergencyContact: template.showEmergencyContact !== false,
      expiryEnabled: template.expiryEnabled,
      expiryMonths: template.expiryMonths,
      signatoryName: template.signatoryName,
      backNote: template.backNote,
    };
  }

  // ---------- Template ----------

  async getTemplate(schoolId: string) {
    const existing = await this.prisma.studentIdCardTemplate.findUnique({ where: { schoolId } });
    return { ...DEFAULT_TEMPLATE, ...(existing || {}) };
  }

  async updateTemplate(schoolId: string, dto: any, actorId: string) {
    const data: any = {};
    if (dto.orientation !== undefined) {
      const value = String(dto.orientation).toUpperCase();
      if (!['PORTRAIT', 'LANDSCAPE'].includes(value)) throw new BadRequestException('orientation must be PORTRAIT or LANDSCAPE');
      data.orientation = value;
    }
    if (dto.layout !== undefined) {
      const value = String(dto.layout).toUpperCase();
      if (!ID_LAYOUTS.includes(value)) throw new BadRequestException(`layout must be one of ${ID_LAYOUTS.join(', ')}`);
      data.layout = value;
    }
    if (dto.theme !== undefined) {
      const value = String(dto.theme).toUpperCase();
      if (!THEMES.includes(value)) throw new BadRequestException(`theme must be one of ${THEMES.join(', ')}`);
      data.theme = value;
    }
    for (const key of ['primaryColor', 'secondaryColor']) {
      if (dto[key] !== undefined) {
        const value = dto[key] ? String(dto[key]).trim() : '';
        if (value && !/^#[0-9a-fA-F]{6}$/.test(value)) throw new BadRequestException(`${key} must be a hex colour like #1F4D3A`);
        data[key] = value || null;
      }
    }
    if (dto.fontFamily !== undefined) {
      const value = String(dto.fontFamily).toUpperCase();
      if (!FONT_FAMILIES.includes(value)) throw new BadRequestException(`fontFamily must be one of ${FONT_FAMILIES.join(', ')}`);
      data.fontFamily = value;
    }
    for (const key of ['showLogo', 'showPhoto', 'showQr', 'showBarcode', 'showSignature', 'showStamp', 'showMotto', 'showEmergencyContact', 'expiryEnabled']) {
      if (dto[key] !== undefined) data[key] = Boolean(dto[key]);
    }
    if (dto.expiryMonths !== undefined) {
      const months = Number(dto.expiryMonths);
      if (!Number.isInteger(months) || months < 1 || months > 120) throw new BadRequestException('expiryMonths must be between 1 and 120');
      data.expiryMonths = months;
    }
    if (dto.signatoryName !== undefined) data.signatoryName = dto.signatoryName ? String(dto.signatoryName).slice(0, 120) : null;
    if (dto.backNote !== undefined) data.backNote = dto.backNote ? String(dto.backNote).slice(0, 800) : null;
    if (dto.config !== undefined) data.config = dto.config;

    const template = await this.prisma.studentIdCardTemplate.upsert({
      where: { schoolId },
      update: { ...data, updatedById: actorId },
      create: { schoolId, ...DEFAULT_TEMPLATE, ...data, updatedById: actorId },
    });
    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'ID_CARD_TEMPLATE_UPDATED',
      module: 'STUDENT_ID_CARDS',
      resourceId: template.id,
      metadata: { changedFields: Object.keys(data) },
    });
    return template;
  }

  // ---------- Year / numbering helpers ----------

  private async resolveAcademicYear(schoolId: string, academicYearId?: string) {
    if (academicYearId) {
      const year = await this.prisma.academicYear.findFirst({ where: { id: academicYearId, schoolId } });
      if (!year) throw new NotFoundException('Academic year not found');
      return year;
    }
    const current = await this.prisma.academicYear.findFirst({ where: { schoolId, isCurrent: true } });
    if (current) return current;
    return this.prisma.academicYear.findFirst({ where: { schoolId }, orderBy: { startDate: 'desc' } });
  }

  private async addMonths(date: Date, months: number) {
    const result = new Date(date.getTime());
    result.setMonth(result.getMonth() + months);
    return result;
  }

  private async nextCardNumber(schoolId: string, yearCode: string, offset = 0) {
    const prefix = `ID-${yearCode || new Date().getFullYear()}-`;
    const existing = await this.prisma.studentIdCard.findMany({
      where: { schoolId, cardNumber: { startsWith: prefix } },
      select: { cardNumber: true },
    });
    let max = 0;
    for (const row of existing) {
      const n = Number(row.cardNumber.slice(prefix.length));
      if (Number.isFinite(n) && n > max) max = n;
    }
    return `${prefix}${String(max + 1 + offset).padStart(4, '0')}`;
  }

  // ---------- Ensure / auto-generate ----------

  async ensureCards(
    schoolId: string,
    filters: { studentIds?: string[]; classId?: string; sectionId?: string; academicYearId?: string } = {},
    actorId?: string,
    options: { issueDate?: string; expiryDate?: string; scope?: string } = {},
  ) {
    const year = await this.resolveAcademicYear(schoolId, filters.academicYearId);
    const yearId = year?.id || null;
    const template = await this.getTemplate(schoolId);

    const studentIds = Array.isArray(filters.studentIds) ? filters.studentIds.filter(Boolean) : [];
    if (options.scope === 'STUDENT' && studentIds.length === 0) {
      throw new BadRequestException('Select at least one student to generate an ID card for.');
    }
    if (options.scope === 'CLASS' && !filters.classId) {
      throw new BadRequestException('classId is required to generate cards for a class.');
    }

    const enrollmentWhere: any = { schoolId };
    if (yearId) enrollmentWhere.academicYearId = yearId;
    if (filters.classId) enrollmentWhere.classId = filters.classId;
    if (filters.sectionId) enrollmentWhere.sectionId = filters.sectionId;

    const studentWhere: any = { schoolId, status: 'ACTIVE' };
    if (studentIds.length > 0) studentWhere.id = { in: studentIds };
    if (filters.classId || filters.sectionId) studentWhere.enrollments = { some: enrollmentWhere };

    const students = await this.prisma.student.findMany({
      where: studentWhere,
      include: {
        enrollments: {
          where: yearId ? { academicYearId: yearId } : { schoolId },
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
    });
    if (students.length === 0 && (studentIds.length > 0 || filters.classId)) {
      return { created: 0, cards: [] as any[] };
    }

    const existingCards = await this.prisma.studentIdCard.findMany({
      where: {
        schoolId,
        studentId: { in: students.map((s) => s.id) },
        ...(yearId ? { academicYearId: yearId } : { academicYearId: null }),
      },
    });
    const existingByStudent = new Map(existingCards.map((c) => [c.studentId, c]));

    const now = new Date();
    const issueDate = options.issueDate && !Number.isNaN(new Date(options.issueDate).getTime()) ? new Date(options.issueDate) : now;
    let expiryDate: Date | null = null;
    if (options.expiryDate && !Number.isNaN(new Date(options.expiryDate).getTime())) {
      expiryDate = new Date(options.expiryDate);
    } else if (template.expiryEnabled) {
      expiryDate = await this.addMonths(issueDate, template.expiryMonths || 12);
    }

    let created = 0;
    const cards: any[] = [];
    const yearCode = year?.code || String(new Date().getFullYear());
    for (const student of students) {
      const existing = existingByStudent.get(student.id);
      if (existing) {
        cards.push(existing);
        continue;
      }
      let card: any = null;
      for (let attempt = 0; attempt < 15 && !card; attempt += 1) {
        const cardNumber = await this.nextCardNumber(schoolId, yearCode, attempt);
        try {
          card = await this.prisma.studentIdCard.create({
            data: {
              schoolId,
              studentId: student.id,
              academicYearId: yearId,
              cardNumber,
              verificationToken: randomBytes(24).toString('hex'),
              issueDate,
              expiryDate,
              status: 'ACTIVE',
              issuedById: actorId || null,
              templateSnapshot: this.templateSnapshot(template),
            },
          });
          created += 1;
        } catch (error: any) {
          if (error?.code !== 'P2002') throw error;
          const raced = await this.prisma.studentIdCard.findFirst({
            where: { schoolId, studentId: student.id, ...(yearId ? { academicYearId: yearId } : { academicYearId: null }) },
          });
          if (raced) {
            card = raced;
            break;
          }
          const message = String(error?.meta?.target || '');
          if (message.includes('verification_token')) continue;
        }
      }
      if (!card) throw new BadRequestException('Could not allocate a unique ID card number. Please try again.');
      cards.push(card);
    }

    if (created > 0) {
      await this.audit.log({
        userId: actorId,
        schoolId,
        action: 'ID_CARDS_GENERATED',
        module: 'STUDENT_ID_CARDS',
        metadata: { created, academicYearId: yearId, scope: options.scope || 'AUTO', classId: filters.classId || null },
      });
    }
    return { created, cards };
  }

  async ensureCardForStudent(schoolId: string, studentId: string, academicYearId?: string | null, actorId?: string) {
    return this.ensureCards(schoolId, { studentIds: [studentId], academicYearId: academicYearId || undefined }, actorId, { scope: 'AUTO' });
  }

  // ---------- Presentation helpers ----------

  private async hydrateCards(schoolId: string, cards: any[]) {
    const yearIds = [...new Set(cards.map((c) => c.academicYearId).filter(Boolean))] as string[];
    const studentIds = [...new Set(cards.map((c) => c.studentId))];
    const enrollments = await this.prisma.enrollment.findMany({
      where: {
        schoolId,
        studentId: { in: studentIds },
        ...(yearIds.length > 0 ? { academicYearId: { in: yearIds } } : {}),
      },
      include: { class: true, section: true, academicYear: true },
      orderBy: { createdAt: 'desc' },
    });
    const enrollmentKey = (studentId: string, academicYearId?: string | null) =>
      enrollments.find((e) => e.studentId === studentId && (!academicYearId || e.academicYearId === academicYearId));

    return cards.map((card) => {
      const enrollment = enrollmentKey(card.studentId, card.academicYearId) || enrollments.find((e) => e.studentId === card.studentId);
      const student = card.student || {};
      const fullName = [student.firstName, student.middleName, student.lastName].filter(Boolean).join(' ');
      return {
        id: card.id,
        cardNumber: card.cardNumber,
        verificationToken: card.verificationToken,
        verifyUrl: `${this.verifyBaseUrl()}/verify/student-card/${card.verificationToken}`,
        status: card.status,
        issueDate: card.issueDate,
        expiryDate: card.expiryDate,
        reprintCount: card.reprintCount,
        lastReprintReason: card.lastReprintReason,
        lastReprintedAt: card.lastReprintedAt,
        academicYearId: card.academicYearId,
        academicYear: card.academicYear || enrollment?.academicYear || null,
        student: {
          id: card.studentId,
          firstName: student.firstName,
          middleName: student.middleName,
          lastName: student.lastName,
          fullName,
          studentNumber: student.studentNumber,
          admissionNumber: student.admissionNumber,
          photoUrl: student.photoUrl || null,
          photoAssetId: student.photoAssetId || null,
          gender: student.gender || null,
          status: student.status,
        },
        enrollment: enrollment
          ? {
              id: enrollment.id,
              classId: enrollment.classId,
              className: enrollment.class?.name,
              sectionId: enrollment.sectionId,
              sectionName: enrollment.section?.name,
            }
          : null,
      };
    });
  }

  private async attachEmergencyContacts(schoolId: string, hydrated: any[]) {
    const emergencyByStudent = await this.emergencyContacts(schoolId, hydrated.map((h) => h.student?.id));
    return hydrated.map((h) => ({
      ...h,
      emergencyContact: emergencyByStudent.get(h.student?.id) || null,
    }));
  }

  // ---------- Listing ----------

  async listCards(schoolId: string, query: any = {}, actorId?: string) {
    const year = await this.resolveAcademicYear(schoolId, query.academicYearId);
    const yearId = year?.id || null;

    // Auto-issue cards for any registered students that do not yet have one.
    await this.ensureCards(schoolId, { academicYearId: yearId || undefined, classId: query.classId, sectionId: query.sectionId }, actorId, { scope: 'AUTO' });

    // Lazily mark expired cards.
    await this.prisma.studentIdCard.updateMany({
      where: { schoolId, status: 'ACTIVE', expiryDate: { lt: new Date() } },
      data: { status: 'EXPIRED' },
    });

    const where: any = { schoolId };
    if (yearId) where.academicYearId = yearId;
    if (query.status) where.status = String(query.status).toUpperCase();
    if (query.cardId) where.id = query.cardId;
    if (query.search) {
      where.student = {
        OR: [
          { firstName: { contains: query.search, mode: 'insensitive' } },
          { lastName: { contains: query.search, mode: 'insensitive' } },
          { studentNumber: { contains: query.search, mode: 'insensitive' } },
          { admissionNumber: { contains: query.search, mode: 'insensitive' } },
        ],
      };
    }
    if (query.classId || query.sectionId) {
      const enrollmentFilter: any = { schoolId, ...(query.classId ? { classId: query.classId } : {}), ...(query.sectionId ? { sectionId: query.sectionId } : {}) };
      if (yearId) enrollmentFilter.academicYearId = yearId;
      where.student = { ...(where.student || {}), enrollments: { some: enrollmentFilter } };
    }

    const cards = await this.prisma.studentIdCard.findMany({
      where,
      include: CARD_INCLUDE,
      orderBy: [{ student: { lastName: 'asc' } }, { student: { firstName: 'asc' } }],
      take: 1000,
    });
    const hydrated = await this.attachEmergencyContacts(schoolId, await this.hydrateCards(schoolId, cards));
    const template = await this.getTemplate(schoolId);
    const academicYears = await this.prisma.academicYear.findMany({
      where: { schoolId },
      orderBy: { startDate: 'desc' },
      select: { id: true, name: true, code: true, isCurrent: true },
    });
    return {
      template,
      academicYear: year,
      academicYears,
      cards: hydrated,
      totals: {
        total: hydrated.length,
        active: hydrated.filter((c) => c.status === 'ACTIVE').length,
        expired: hydrated.filter((c) => c.status === 'EXPIRED').length,
        revoked: hydrated.filter((c) => c.status === 'REVOKED').length,
      },
    };
  }

  // ---------- Generate ----------

  async generate(schoolId: string, dto: any, actorId: string) {
    const scope = String(dto?.scope || '').toUpperCase();
    if (!['STUDENT', 'CLASS', 'SCHOOL'].includes(scope)) {
      throw new BadRequestException('scope must be STUDENT, CLASS or SCHOOL');
    }
    const filters: any = { academicYearId: dto.academicYearId };
    if (scope === 'STUDENT') filters.studentIds = Array.isArray(dto.studentIds) ? dto.studentIds : dto.studentId ? [dto.studentId] : [];
    if (scope === 'CLASS') {
      filters.classId = dto.classId;
      if (dto.sectionId) filters.sectionId = dto.sectionId;
    }
    const result = await this.ensureCards(schoolId, filters, actorId, {
      scope,
      issueDate: dto.issueDate,
      expiryDate: dto.expiryDate,
    });
    return {
      created: result.created,
      total: result.cards.length,
      message:
        result.created > 0
          ? `${result.created} ID card${result.created === 1 ? '' : 's'} generated${result.cards.length > result.created ? `, ${result.cards.length - result.created} already existed` : ''}`
          : `All ${result.cards.length} selected student${result.cards.length === 1 ? '' : 's'} already have ID cards for this academic year`,
    };
  }

  // ---------- Reprint / revoke ----------

  async reprintCard(schoolId: string, id: string, dto: any, actorId: string) {
    const reason = String(dto?.reason || '').trim();
    if (reason.length < 3) throw new BadRequestException('Please provide a reason for the reprint (minimum 3 characters).');
    const card = await this.prisma.studentIdCard.findFirst({ where: { id, schoolId }, include: CARD_INCLUDE });
    if (!card) throw new NotFoundException('Student ID card not found');

    const template = await this.getTemplate(schoolId);
    const now = new Date();
    const expiryDate = template.expiryEnabled ? await this.addMonths(now, template.expiryMonths || 12) : null;
    const updated = await this.prisma.$transaction(async (tx) => {
      const next = await tx.studentIdCard.update({
        where: { id: card.id },
        data: {
          verificationToken: randomBytes(24).toString('hex'),
          status: 'ACTIVE',
          issueDate: now,
          expiryDate,
          reprintCount: { increment: 1 },
          lastReprintReason: reason.slice(0, 500),
          lastReprintedAt: now,
          templateSnapshot: this.templateSnapshot(template),
          issuedById: actorId,
        },
        include: CARD_INCLUDE,
      });
      await tx.studentIdCardReprint.create({
        data: { cardId: card.id, schoolId, reason: reason.slice(0, 500), requestedById: actorId },
      });
      return next;
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'ID_CARD_REPRINTED',
      module: 'STUDENT_ID_CARDS',
      resourceId: card.id,
      metadata: { reason, reprintCount: updated.reprintCount, previousStatus: card.status },
    });

    const [hydrated] = await this.attachEmergencyContacts(schoolId, await this.hydrateCards(schoolId, [updated]));
    return hydrated;
  }

  async revokeCard(schoolId: string, id: string, dto: any, actorId: string) {
    const card = await this.prisma.studentIdCard.findFirst({ where: { id, schoolId } });
    if (!card) throw new NotFoundException('Student ID card not found');
    if (card.status === 'REVOKED') throw new BadRequestException('This card is already revoked');
    const updated = await this.prisma.studentIdCard.update({
      where: { id: card.id },
      data: { status: 'REVOKED' },
      include: CARD_INCLUDE,
    });
    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'ID_CARD_REVOKED',
      module: 'STUDENT_ID_CARDS',
      resourceId: card.id,
      metadata: { reason: dto?.reason ? String(dto.reason).slice(0, 500) : null },
    });
    const [hydrated] = await this.attachEmergencyContacts(schoolId, await this.hydrateCards(schoolId, [updated]));
    return hydrated;
  }

  // ---------- PDF ----------

  private async schoolProfile(schoolId: string) {
    const school = await this.prisma.school.findUnique({
      where: { id: schoolId },
      select: { id: true, name: true, code: true, logo: true, logoAssetId: true, address: true, phone: true, email: true, motto: true, principalName: true, signatureUrl: true, signatureAssetId: true, stampUrl: true, stampAssetId: true },
    });
    if (!school) throw new NotFoundException('School not found');
    return school;
  }

  private async emergencyContacts(schoolId: string, studentIds: string[]) {
    const ids = Array.from(new Set(studentIds.filter(Boolean)));
    const map = new Map<string, { name: string; relation: string | null; phone: string | null }>();
    if (ids.length === 0) return map;
    const links = await this.prisma.studentGuardian.findMany({
      where: { studentId: { in: ids }, student: { schoolId } },
      include: { guardian: { select: { firstName: true, lastName: true, phone: true } } },
      orderBy: [{ isPrimary: 'desc' }],
    });
    for (const link of links) {
      if (map.has(link.studentId)) continue;
      const guardian = link.guardian;
      if (!guardian || !guardian.phone) continue;
      map.set(link.studentId, {
        name: [guardian.firstName, guardian.lastName].filter(Boolean).join(' '),
        relation: link.relation || null,
        phone: guardian.phone,
      });
    }
    return map;
  }

  private cardForPdf(card: any, enrollment: any) {
    return {
      ...card,
      className: enrollment?.class?.name || null,
      sectionName: enrollment?.section?.name || null,
      academicYear: card.academicYear || enrollment?.academicYear || null,
    };
  }

  async renderCardsPdf(schoolId: string, query: any = {}, actorId?: string) {
    let cards: any[] = [];
    if (query.cardIds) {
      const ids = String(query.cardIds).split(',').map((v) => v.trim()).filter(Boolean);
      cards = await this.prisma.studentIdCard.findMany({
        where: { schoolId, id: { in: ids } },
        include: { student: true, academicYear: true },
        orderBy: { cardNumber: 'asc' },
      });
      if (cards.length === 0) throw new BadRequestException('No matching student ID cards found.');
    } else {
      const studentIds = query.studentIds ? String(query.studentIds).split(',').map((v) => v.trim()).filter(Boolean) : undefined;
      const filters: any = {
        academicYearId: query.academicYearId,
        classId: query.scope === 'CLASS' || query.classId ? query.classId : undefined,
        sectionId: query.sectionId,
        studentIds,
      };
      if (!filters.classId) delete filters.classId;
      if (!filters.sectionId) delete filters.sectionId;
      await this.ensureCards(schoolId, filters, actorId, { scope: filters.classId ? 'CLASS' : studentIds?.length ? 'STUDENT' : 'SCHOOL' });
      const where: any = { schoolId };
      if (query.academicYearId) where.academicYearId = query.academicYearId;
      if (filters.classId || filters.sectionId) {
        const enrollmentFilter: any = { schoolId, ...(filters.classId ? { classId: filters.classId } : {}), ...(filters.sectionId ? { sectionId: filters.sectionId } : {}) };
        if (query.academicYearId) enrollmentFilter.academicYearId = query.academicYearId;
        where.student = { enrollments: { some: enrollmentFilter } };
      }
      if (studentIds?.length) where.studentId = { in: studentIds };
      cards = await this.prisma.studentIdCard.findMany({
        where,
        include: { student: true, academicYear: true },
        orderBy: [{ student: { lastName: 'asc' } }, { student: { firstName: 'asc' } }],
        take: 1000,
      });
      if (cards.length === 0) throw new BadRequestException('No student ID cards found for this selection.');
    }

    const hydrated = await this.hydrateCards(schoolId, cards);
    const emergencyByStudent = await this.emergencyContacts(schoolId, hydrated.map((h) => h.student?.id));
    const printable = hydrated.map((h) =>
      this.cardForPdf(
        { ...h, student: { ...h.student }, emergencyContact: emergencyByStudent.get(h.student?.id) || null },
        h.enrollment ? { class: { name: h.enrollment.className }, section: { name: h.enrollment.sectionName } } : null,
      ),
    );
    const school = await this.schoolProfile(schoolId);
    const template = await this.getTemplate(schoolId);
    const options = {
      verifyBaseUrl: this.verifyBaseUrl(),
      side: ['front', 'back', 'both'].includes(String(query.side)) ? String(query.side) : 'both',
      layout: query.layout === 'single' ? 'single' : 'sheet',
    } as any;
    const buffer = await this.pdf.renderIdCardsPdf(printable, school, template, options);
    return {
      buffer,
      filename: `student-id-cards-${new Date().toISOString().slice(0, 10)}.pdf`,
      count: printable.length,
    };
  }

  async renderSingleCardPdf(schoolId: string, id: string, query: any = {}) {
    const card = await this.prisma.studentIdCard.findFirst({
      where: { id, schoolId },
      include: { student: true, academicYear: true },
    });
    if (!card) throw new NotFoundException('Student ID card not found');
    const [hydrated] = await this.hydrateCards(schoolId, [card]);
    const emergencyByStudent = await this.emergencyContacts(schoolId, [hydrated.student?.id]);
    const printable = this.cardForPdf(
      { ...hydrated, student: { ...hydrated.student }, emergencyContact: emergencyByStudent.get(hydrated.student?.id) || null },
      hydrated.enrollment ? { class: { name: hydrated.enrollment.className }, section: { name: hydrated.enrollment.sectionName } } : null,
    );
    const school = await this.schoolProfile(schoolId);
    const template = await this.getTemplate(schoolId);
    const buffer = await this.pdf.renderIdCardsPdf([printable], school, template, {
      verifyBaseUrl: this.verifyBaseUrl(),
      side: ['front', 'back', 'both'].includes(String(query.side)) ? String(query.side) : 'both',
      layout: query.layout === 'sheet' ? 'sheet' : 'single',
    } as any);
    return {
      buffer,
      filename: `id-card-${card.cardNumber}.pdf`,
    };
  }

  // ---------- Public verification ----------

  async verifyPublic(token: string) {
    if (!token || token.length < 16) throw new NotFoundException('Verification code is invalid');
    const card = await this.prisma.studentIdCard.findUnique({
      where: { verificationToken: token },
      include: {
        student: true,
        academicYear: true,
        school: { select: { id: true, name: true, logo: true, logoAssetId: true, address: true, phone: true, email: true, motto: true } },
      },
    });
    if (!card) throw new NotFoundException('No student ID card matches this verification code.');

    let status = card.status;
    if (status === 'ACTIVE' && card.expiryDate && card.expiryDate.getTime() < Date.now()) {
      status = 'EXPIRED' as any;
      await this.prisma.studentIdCard.update({ where: { id: card.id }, data: { status: 'EXPIRED' } });
    }

    const enrollment = await this.prisma.enrollment.findFirst({
      where: {
        schoolId: card.schoolId,
        studentId: card.studentId,
        ...(card.academicYearId ? { academicYearId: card.academicYearId } : {}),
      },
      include: { class: true, section: true },
      orderBy: { createdAt: 'desc' },
    });
    const student = card.student;
    const fullName = [student.firstName, student.middleName, student.lastName].filter(Boolean).join(' ');
    const verified = status === 'ACTIVE';
    const reason = verified ? null : status === 'EXPIRED' ? 'This card has expired.' : status === 'REVOKED' ? 'This card has been revoked.' : 'This card has been replaced.';
    const snapshot = (card.templateSnapshot || {}) as any;
    const academicYearName = card.academicYear?.name || null;
    const [logo, photoUrl] = await Promise.all([
      this.storage.resolvePublicUrlForCapability(
        card.schoolId,
        (card.school as any).logoAssetId,
        'SCHOOL_LOGO',
      ),
      this.storage.resolvePublicUrlForCapability(
        card.schoolId,
        student.photoAssetId,
        'STUDENT_PHOTO',
      ),
    ]);

    return {
      verified,
      reason,
      card: {
        cardNumber: card.cardNumber,
        status,
        issueDate: card.issueDate,
        expiryDate: card.expiryDate,
        academicYear: academicYearName,
        theme: snapshot.theme || 'FOREST',
        layout: snapshot.layout || 'CREST',
        primaryColor: snapshot.primaryColor || null,
        secondaryColor: snapshot.secondaryColor || null,
        signatoryName: snapshot.signatoryName || null,
        showPhoto: snapshot.showPhoto !== false,
      },
      student: {
        fullName,
        studentNumber: student.studentNumber,
        className: enrollment?.class?.name || null,
        sectionName: enrollment?.section?.name || null,
        photoUrl: photoUrl ?? (student.photoUrl || null),
        gender: student.gender || null,
        academicYear: academicYearName,
      },
      school: {
        ...card.school,
        logo: logo ?? card.school.logo,
      },
    };
  }
}
