import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AudienceType, SearchableEntityType, SearchIndex, SavedSearch, SearchHistory } from '@prisma/client';
import { GlobalSearchDto, AdvancedSearchDto, SaveSearchDto, SearchResult } from './dto/search.dto';
import { IndexingService } from './indexing.service';
import { TeacherAccessService } from '../common/access/teacher-access.service';

@Injectable()
export class SearchService {
  constructor(
    private prisma: PrismaService,
    private access: TeacherAccessService,
  ) {}

  async globalSearch(schoolId: string, userId: string, roles: string[], dto: GlobalSearchDto): Promise<SearchResult[]> {
    const { q, entities, module } = dto;

    // Save to history
    await this.saveHistory(schoolId, userId, q, module);

    const where: any = {
      schoolId,
      OR: [
        { title: { contains: q, mode: 'insensitive' } },
        { subtitle: { contains: q, mode: 'insensitive' } },
        { content: { contains: q, mode: 'insensitive' } },
        { entityId: q }, // Exact identifier match
      ],
    };

    if (entities && entities.length > 0) {
      where.entityType = { in: entities };
    }

    if (module) {
      where.module = module;
    }

    // In a real PostgreSQL FTS implementation, we would use:
    // SELECT *, ts_rank(to_tsvector(content), plainto_tsquery('query')) as rank ... ORDER BY rank DESC
    let results = await this.prisma.searchIndex.findMany({
      where,
      take: 100,
      orderBy: [
        { title: 'asc' },
        { updatedAt: 'desc' }
      ],
    });

    // Permission filtering
    results = await this.filterByPermissions(schoolId, userId, roles, results);

    // Manual Ranking Logic (Objective 18, 19)
    const rankedResults = results.map(item => {
      let score = 0;
      const lowerQ = q.toLowerCase();
      const lowerTitle = item.title.toLowerCase();
      const lowerSubtitle = item.subtitle?.toLowerCase() || '';

      if (item.entityId === q) score += 1000;
      if (lowerTitle === lowerQ) score += 500;
      if (lowerTitle.startsWith(lowerQ)) score += 200;
      if (lowerSubtitle.includes(lowerQ)) score += 50;
      if (item.content?.toLowerCase().includes(lowerQ)) score += 20;

      return { ...item, relevanceScore: score };
    }).sort((a, b) => (b.relevanceScore || 0) - (a.relevanceScore || 0));

    return rankedResults.map(item => this.mapToSearchResult(item, roles)).slice(0, 50);
  }

  async advancedSearch(schoolId: string, userId: string, roles: string[], dto: AdvancedSearchDto): Promise<SearchResult[]> {
    const { q, entity, filters, sortBy, sortOrder } = dto;

    const where: any = {
      schoolId,
      entityType: entity,
    };

    if (q) {
      where.OR = [
        { title: { contains: q, mode: 'insensitive' } },
        { content: { contains: q, mode: 'insensitive' } },
        { entityId: q },
      ];
    }

    // Server-side validation and application of filters (Objective 26)
    if (filters && typeof filters === 'object') {
      const metadataFilters: any[] = [];
      for (const [key, value] of Object.entries(filters)) {
        if (!key || value === undefined || value === null || value === '') continue;
        // `status` is indexed as a column; every other key lives in the metadata JSON.
        if (key === 'status') {
          where.status = value;
          continue;
        }
        metadataFilters.push({ metadata: { path: [key], equals: value } });
      }
      if (metadataFilters.length > 0) where.AND = metadataFilters;
    }

    const sortableFields = new Set(['title', 'entityType', 'updatedAt', 'createdAt']);
    const orderBy: any =
      sortBy && sortableFields.has(sortBy)
        ? { [sortBy]: sortOrder === 'desc' ? 'desc' : 'asc' }
        : { updatedAt: 'desc' };

    let results = await this.prisma.searchIndex.findMany({
      where,
      orderBy,
      take: 100,
    });

    results = await this.filterByPermissions(schoolId, userId, roles, results);

    return results.map(item => this.mapToSearchResult(item, roles));
  }

  async platformSearch(roles: string[], dto: GlobalSearchDto): Promise<SearchResult[]> {
    if (!roles.includes('SUPER_ADMIN')) return [];

    const { q, entities } = dto;

    const where: any = {
      schoolId: 'PLATFORM',
      OR: [
        { title: { contains: q, mode: 'insensitive' } },
        { content: { contains: q, mode: 'insensitive' } },
        { entityId: q },
      ],
    };

    if (entities && entities.length > 0) {
      where.entityType = { in: entities };
    }

    const results = await this.prisma.searchIndex.findMany({
      where,
      take: 100,
      orderBy: { updatedAt: 'desc' },
    });

    return results.map(item => this.mapToSearchResult(item, roles));
  }

  /**
   * Type-ahead titles. Suggestions are drawn from the same school-wide index
   * as global search, so they must go through the identical role filter —
   * otherwise a student could enumerate every student, invoice and staff title
   * in the school one prefix at a time.
   */
  async suggest(
    schoolId: string,
    q: string,
    userId?: string,
    roles: string[] = [],
  ): Promise<string[]> {
    const results = await this.prisma.searchIndex.findMany({
      where: {
        schoolId,
        title: { startsWith: q, mode: 'insensitive' },
      },
      select: { id: true, entityId: true, entityType: true, title: true },
      distinct: ['title'],
      take: 50,
    });

    const visible = userId
      ? await this.filterByPermissions(
          schoolId,
          userId,
          roles,
          results as unknown as SearchIndex[],
        )
      : results;

    return visible.slice(0, 10).map((r) => r.title);
  }

  async saveSearch(schoolId: string, userId: string, dto: SaveSearchDto) {
    return this.prisma.savedSearch.create({
      data: {
        ...dto,
        schoolId,
        userId,
      },
    });
  }

  async getSavedSearches(schoolId: string, userId: string) {
    return this.prisma.savedSearch.findMany({
      where: { schoolId, userId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getRecentSearches(schoolId: string, userId: string) {
    return this.prisma.searchHistory.findMany({
      where: { schoolId, userId },
      orderBy: { createdAt: 'desc' },
      take: 10,
    });
  }

  async getCommands(userId: string, roles: string[]) {
    // Comprehensive command list filtered by user roles (Objective 22, 24)
    const allCommands = [
      // Navigation
      { id: 'nav-dashboard', title: 'Dashboard', icon: 'Layout', route: '/dashboard', roles: [] },
      { id: 'nav-students', title: 'Students', icon: 'Users', route: '/dashboard/students', roles: ['SCHOOL_ADMIN', 'TEACHER', 'ADMISSIONS_OFFICER'] },
      { id: 'nav-teachers', title: 'Teachers', icon: 'BookOpen', route: '/dashboard/hr/staff', roles: ['SCHOOL_ADMIN', 'PRINCIPAL'] },
      { id: 'nav-admissions', title: 'Admissions', icon: 'UserPlus', route: '/dashboard/admissions', roles: ['SCHOOL_ADMIN', 'ADMISSIONS_OFFICER'] },
      { id: 'nav-finance', title: 'Finance', icon: 'DollarSign', route: '/dashboard/finance', roles: ['SCHOOL_ADMIN', 'ACCOUNTANT'] },
      { id: 'nav-academics', title: 'Academics', icon: 'Award', route: '/dashboard/academics', roles: ['SCHOOL_ADMIN', 'TEACHER'] },
      { id: 'nav-library', title: 'Library', icon: 'Book', route: '/dashboard/library', roles: ['SCHOOL_ADMIN', 'LIBRARIAN', 'STUDENT'] },
      { id: 'nav-transport', title: 'Transport', icon: 'Truck', route: '/dashboard/transport', roles: ['SCHOOL_ADMIN', 'TRANSPORT_MANAGER'] },
      { id: 'nav-hr', title: 'HR & Staff', icon: 'Briefcase', route: '/dashboard/hr', roles: ['SCHOOL_ADMIN'] },
      { id: 'nav-health', title: 'Health & Clinic', icon: 'Heart', route: '/health', roles: ['SCHOOL_ADMIN', 'NURSE', 'MEDICAL_OFFICER'] },
      { id: 'nav-settings', title: 'Settings', icon: 'Settings', route: '/dashboard/settings', roles: ['SCHOOL_ADMIN'] },

      // Platform Admin Navigation
      { id: 'nav-platform-schools', title: 'Schools Management', icon: 'Home', route: '/super-admin/schools', roles: ['SUPER_ADMIN'] },
      { id: 'nav-platform-subs', title: 'Subscriptions', icon: 'CreditCard', route: '/super-admin/plans', roles: ['SUPER_ADMIN'] },

      // Quick Actions
      { id: 'action-create-student', title: 'Register Student', icon: 'UserPlus', route: '/dashboard/students', roles: ['SCHOOL_ADMIN', 'ADMISSIONS_OFFICER'] },
      { id: 'action-record-payment', title: 'Record Payment', icon: 'DollarSign', route: '/dashboard/finance/payments', roles: ['SCHOOL_ADMIN', 'ACCOUNTANT'] },
      { id: 'action-mark-attendance', title: 'Mark Attendance', icon: 'CheckSquare', route: '/dashboard/attendance', roles: ['SCHOOL_ADMIN', 'TEACHER'] },
      { id: 'action-add-book', title: 'Add Library Book', icon: 'PlusCircle', route: '/dashboard/library', roles: ['SCHOOL_ADMIN', 'LIBRARIAN'] },
      { id: 'action-announcement', title: 'Create Announcement', icon: 'Bell', route: '/dashboard/announcements', roles: ['SCHOOL_ADMIN'] },
    ];

    return allCommands.filter(cmd => cmd.roles.length === 0 || cmd.roles.some(role => roles.includes(role)));
  }

  async getQuickActions(entityType: SearchableEntityType, entityId: string, roles: string[]) {
    // Context-aware quick actions (Objective 23)
    const actionsMap: Partial<Record<SearchableEntityType, any[]>> = {
      STUDENT: [
        { id: 'view-profile', title: 'View Profile', icon: 'User', route: `/dashboard/students/${entityId}`, roles: [] },
        { id: 'view-results', title: 'View Results', icon: 'Award', route: '/dashboard/results', roles: ['TEACHER', 'SCHOOL_ADMIN', 'PRINCIPAL'] },
        { id: 'view-attendance', title: 'View Attendance', icon: 'Calendar', route: '/dashboard/attendance/history', roles: ['TEACHER', 'SCHOOL_ADMIN'] },
        { id: 'view-fees', title: 'View Fees', icon: 'DollarSign', route: '/dashboard/finance/invoices', roles: ['ACCOUNTANT', 'SCHOOL_ADMIN'] },
      ],
      TEACHER: [
        { id: 'view-profile', title: 'View Profile', icon: 'User', route: `/dashboard/teachers/${entityId}`, roles: ['SCHOOL_ADMIN', 'PRINCIPAL'] },
        { id: 'view-timetable', title: 'Timetable', icon: 'Clock', route: '/dashboard/academics/timetable', roles: [] },
      ],
      INVOICE: [
        { id: 'view-invoice', title: 'View Invoices', icon: 'FileText', route: '/dashboard/finance/invoices', roles: [] },
        { id: 'record-payment', title: 'Record Payment', icon: 'DollarSign', route: '/dashboard/finance/payments', roles: ['ACCOUNTANT', 'SCHOOL_ADMIN'] },
      ],
      LIBRARY_BOOK: [
        { id: 'view-book', title: 'Book Details', icon: 'Book', route: '/dashboard/library', roles: [] },
      ],
      ADMISSION_APPLICATION: [
        { id: 'view-app', title: 'Review Application', icon: 'FileText', route: `/dashboard/admissions/applications/${entityId}`, roles: ['ADMISSIONS_OFFICER', 'SCHOOL_ADMIN'] },
      ]
    };

    const actions = actionsMap[entityType] || [{ id: 'view', title: 'View Details', icon: 'Eye', route: this.getRoute(entityType, entityId), roles: [] }];
    return actions.filter(action => action.roles.length === 0 || action.roles.some(role => roles.includes(role)));
  }

  private async filterByPermissions(schoolId: string, userId: string, roles: string[], results: SearchIndex[]): Promise<SearchIndex[]> {
    // Objective 2, 29, 31-35: Security & Role-based Scoping
    const roleSet = new Set<string>(roles);
    if (roleSet.has('ADMIN')) roleSet.add('SCHOOL_ADMIN');
    if (roleSet.has('PARENT')) roleSet.add('GUARDIAN');
    if (roleSet.has('SUPER_ADMIN')) roleSet.add('PLATFORM_SUPER_ADMIN');
    const names = [...roleSet];

    if (names.includes('SCHOOL_ADMIN') || names.includes('PRINCIPAL')) return results;
    if (names.includes('SUPER_ADMIN') || names.includes('PLATFORM_SUPER_ADMIN')) {
      return results.filter((r) => ['SCHOOL', 'SUBSCRIPTION', 'PLAN', 'USER'].includes(r.entityType));
    }

    const allowedTypes: SearchableEntityType[] = ['ANNOUNCEMENT', 'SUBJECT', 'CLASS'];

    if (names.includes('TEACHER')) {
      // Staff, vehicle and admission documents are indexed with their file
      // URL, so they stay out of a teacher's search results.
      allowedTypes.push('STUDENT', 'ASSESSMENT', 'RESULT', 'SECTION', 'ACADEMIC_YEAR', 'TERM', 'CONVERSATION');
    }
    if (names.includes('ACCOUNTANT')) {
      allowedTypes.push('INVOICE', 'PAYMENT', 'RECEIPT', 'STUDENT');
    }
    if (names.includes('LIBRARIAN')) {
      allowedTypes.push('LIBRARY_BOOK', 'LIBRARY_COPY', 'LIBRARY_LOAN', 'STUDENT');
    }
    if (names.includes('NURSE') || names.includes('MEDICAL_OFFICER')) {
      allowedTypes.push('STUDENT', 'CLINIC_VISIT', 'HEALTH_INCIDENT', 'HEALTH_PROFILE', 'CARE_PLAN', 'HEALTH_SCREENING');
    }
    if (names.includes('STUDENT')) {
      allowedTypes.push('LIBRARY_BOOK');
    }

    // Announcements and conversations are indexed with their full body and
    // participant names, so every non-manager role is narrowed to the records
    // it is actually entitled to read — not only students.
    const [visibleAnnouncements, ownConversations, teacherScope] = await Promise.all([
      this.visibleAnnouncementIds(schoolId, userId, names),
      this.ownConversationIds(schoolId, userId),
      names.includes('TEACHER') ? this.teacherVisibility(schoolId, userId, names) : Promise.resolve(null),
    ]);

    return results.filter((item) => {
      if (item.entityType === 'ANNOUNCEMENT') return visibleAnnouncements.has(item.entityId);
      if (item.entityType === 'CONVERSATION') return ownConversations.has(item.entityId);
      if (teacherScope) {
        if (item.entityType === 'STUDENT') return teacherScope.studentIds.has(item.entityId);
        if (item.entityType === 'ASSESSMENT') return teacherScope.assessmentIds.has(item.entityId);
        if (item.entityType === 'RESULT') {
          const studentId = (item.metadata as any)?.studentId;
          return typeof studentId === 'string' && teacherScope.studentIds.has(studentId);
        }
      }
      return allowedTypes.includes(item.entityType);
    });
  }

  /**
   * Students, assessments and results a teacher may see, derived from their
   * active teaching assignments. Returns null when the teacher is unrestricted
   * (manager role or an explicit whole-school performance grant).
   */
  private async teacherVisibility(schoolId: string, userId: string, roles: string[]) {
    const scope = await this.access.resolve(schoolId, { id: userId, roles });
    if (scope.unrestricted) return null;
    if (scope.sectionIds.length === 0) {
      return { studentIds: new Set<string>(), assessmentIds: new Set<string>() };
    }

    const [enrollments, assessments] = await Promise.all([
      this.prisma.enrollment.findMany({
        where: { schoolId, sectionId: { in: scope.sectionIds } },
        select: { studentId: true },
      }),
      this.prisma.assessment.findMany({
        where: {
          schoolId,
          subjectId: { in: scope.subjectIds },
          OR: [
            { sectionId: { in: scope.sectionIds } },
            { sectionId: null, classId: { in: scope.classIds } },
          ],
        },
        select: { id: true },
      }),
    ]);

    return {
      studentIds: new Set(enrollments.map((enrollment) => enrollment.studentId)),
      assessmentIds: new Set(assessments.map((assessment) => assessment.id)),
    };
  }

  private async visibleAnnouncementIds(schoolId: string, userId: string, roles: string[]): Promise<Set<string>> {
    const audienceTypes: AudienceType[] = [AudienceType.ALL];
    if (roles.some((role) => ['TEACHER', 'ACADEMIC_COORDINATOR', 'INSTRUCTOR'].includes(role))) {
      audienceTypes.push(AudienceType.TEACHERS, AudienceType.STAFF);
    }
    if (roles.some((role) => ['STAFF', 'HR', 'HR_OFFICER', 'ACCOUNTANT', 'RECEPTIONIST', 'LIBRARIAN', 'FINANCE'].includes(role))) {
      audienceTypes.push(AudienceType.STAFF);
    }
    if (roles.some((role) => ['PARENT', 'GUARDIAN'].includes(role))) {
      audienceTypes.push(AudienceType.PARENTS);
    }
    if (roles.includes('STUDENT')) {
      audienceTypes.push(AudienceType.STUDENTS);
    }

    const student = roles.includes('STUDENT')
      ? await this.prisma.student.findFirst({
          where: { userId, schoolId },
          select: {
            id: true,
            enrollments: {
              where: { status: 'ACTIVE' },
              select: { classId: true, sectionId: true },
              take: 1,
              orderBy: { createdAt: 'desc' },
            },
          },
        })
      : null;
    const enrollment = student?.enrollments?.[0];
    const now = new Date();

    const announcements = await this.prisma.announcement.findMany({
      where: {
        schoolId,
        status: 'PUBLISHED',
        AND: [
          { OR: [{ publishAt: null }, { publishAt: { lte: now } }] },
          { OR: [{ expiresAt: null }, { expiresAt: { gte: now } }] },
        ],
        audiences: {
          some: {
            OR: [
              { audienceType: { in: audienceTypes } },
              { userId },
              { role: { name: { in: roles } } },
              ...(student ? [{ studentId: student.id }] : []),
              ...(enrollment ? [{ classId: enrollment.classId }] : []),
              ...(enrollment?.sectionId ? [{ sectionId: enrollment.sectionId }] : []),
            ],
          },
        },
      },
      select: { id: true },
    });

    return new Set(announcements.map((announcement) => announcement.id));
  }

  private async ownConversationIds(schoolId: string, userId: string): Promise<Set<string>> {
    const participants = await this.prisma.conversationParticipant.findMany({
      where: { userId, conversation: { schoolId } },
      select: { conversationId: true },
    });
    return new Set(participants.map((participant) => participant.conversationId));
  }

  private getRoute(type: SearchableEntityType, id: string): string {
    // Only routes that actually exist in the web app may be returned; entity
    // types without a detail screen fall back to their module's list page.
    const routeMap: Record<SearchableEntityType, string> = {
      STUDENT: `/dashboard/students/${id}`,
      TEACHER: `/dashboard/teachers/${id}`,
      STAFF: `/dashboard/hr/staff/${id}`,
      GUARDIAN: `/dashboard/guardians/${id}`,
      ADMISSION_APPLICATION: `/dashboard/admissions/applications/${id}`,
      CLASS: '/dashboard/academics/classes',
      SECTION: '/dashboard/academics/classes',
      SUBJECT: '/dashboard/academics/subjects',
      ACADEMIC_YEAR: '/dashboard/academics/years',
      TERM: '/dashboard/academics/years',
      ASSESSMENT: `/dashboard/assessments/${id}/scores`,
      EXAMINATION: '/dashboard/examinations',
      RESULT: '/dashboard/results',
      INVOICE: '/dashboard/finance/invoices',
      PAYMENT: '/dashboard/finance/payments',
      RECEIPT: '/dashboard/finance/payments',
      LIBRARY_BOOK: '/dashboard/library',
      LIBRARY_COPY: '/dashboard/library',
      LIBRARY_LOAN: '/dashboard/library',
      TRANSPORT_ROUTE: '/dashboard/transport',
      TRANSPORT_VEHICLE: '/dashboard/transport',
      DOCUMENT: '#',
      ANNOUNCEMENT: '/dashboard/announcements',
      CONVERSATION: '/dashboard/messages',
      WORKFLOW: `/dashboard/operations/workflows/${id}`,
      USER: '/dashboard/users',
      SCHOOL: `/super-admin/schools/${id}`,
      SUBSCRIPTION: '/super-admin/subscriptions',
      PLAN: '/super-admin/plans',
      CLINIC_VISIT: '/health',
      HEALTH_INCIDENT: '/health/incidents',
      HEALTH_PROFILE: `/health/students/${id}`,
      CARE_PLAN: '/health',
      HEALTH_SCREENING: '/health',
    };
    return routeMap[type] || '#';
  }

  private mapToSearchResult(item: SearchIndex, roles: string[]): SearchResult {
    const allowedActions = ['VIEW'];
    if (roles.includes('SCHOOL_ADMIN') || roles.includes('ACCOUNTANT') || roles.includes('TEACHER')) {
      allowedActions.push('EDIT');
    }

    return {
      id: item.entityId,
      entityType: item.entityType,
      title: item.title,
      subtitle: item.subtitle || undefined,
      status: item.status || undefined,
      module: item.module,
      route: this.getRoute(item.entityType, item.entityId),
      allowedActions,
      metadata: item.metadata,
    };
  }

  private async saveHistory(schoolId: string, userId: string, query: string, scope?: string) {
    await this.prisma.searchHistory.create({
      data: { schoolId, userId, query, scope },
    }).catch(() => {});
  }

  async indexEntity(schoolId: string, entityId: string, entityType: SearchableEntityType, data: any) {
    return this.prisma.searchIndex.upsert({
      where: {
        schoolId_entityType_entityId: {
          schoolId,
          entityType,
          entityId,
        },
      },
      update: {
        ...data,
        updatedAt: new Date(),
      },
      create: {
        ...data,
        schoolId,
        entityId,
        entityType,
      },
    });
  }

  async removeEntity(schoolId: string, entityId: string, entityType: SearchableEntityType) {
    return this.prisma.searchIndex.deleteMany({
      where: { schoolId, entityId, entityType },
    });
  }

  async reindexSchool(schoolId: string) {
      return new IndexingService(this.prisma).reindexAll(schoolId);
  }
}
