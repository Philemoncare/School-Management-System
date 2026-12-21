/**
 * Shared grading-rule resolution for analytics, report cards and performance
 * summaries. Schools configure a default `GradingPolicy` with one or more
 * `GradingScale`s and `GradeBand`s. Nothing here invents pass thresholds when
 * a configured scale exists; the 50% fallback is only used when a school has
 * no usable grading bands at all.
 */

export interface NormalisedGradeBand {
  minimumPercentage: number;
  maximumPercentage: number | null;
  grade: string;
  gradePoint: number;
  remark: string | null;
  sequence: number;
  description?: string | null;
  classification?: string | null;
  isPass?: boolean;
}

export interface GradingRuleSet {
  policyId: string | null;
  policyName: string | null;
  scaleId: string | null;
  scaleName: string | null;
  bands: NormalisedGradeBand[];
  passThreshold: number;
  topPerformerThreshold: number;
  source: 'grading-policy' | 'grading-scale' | 'fallback';
}

const FALLBACK_PASS_THRESHOLD = 50;
const FALLBACK_TOP_PERFORMER_THRESHOLD = 70;

function numericRule(rules: unknown, keys: string[]): number | null {
  if (!rules || typeof rules !== 'object') return null;
  const visited = new Set<unknown>();
  const queue: unknown[] = [rules];
  while (queue.length) {
    const current = queue.shift();
    if (!current || typeof current !== 'object' || visited.has(current)) continue;
    visited.add(current);
    for (const [key, value] of Object.entries(current as Record<string, unknown>)) {
      if (keys.some((candidate) => candidate.toLowerCase() === key.toLowerCase())) {
        const parsed = typeof value === 'number' ? value : Number(value);
        if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 100) return parsed;
      }
      if (value && typeof value === 'object') queue.push(value);
    }
  }
  return null;
}

function isFailBand(band: NormalisedGradeBand): boolean {
  const grade = String(band.grade || '').trim().toLowerCase();
  const remark = String(band.remark || '').trim().toLowerCase();
  if (grade === 'f' || grade === 'fail' || grade === 'failed') return true;
  if (/\b(fail|failed|failing|unsatisfactory)\b/.test(remark)) return true;
  return false;
}

export function inferPassThreshold(bands: NormalisedGradeBand[], rules?: unknown): number {
  const configured = numericRule(rules, [
    'passMark',
    'passPercentage',
    'passThreshold',
    'minimumPassPercentage',
    'minimumPassMark',
    'promotionThreshold',
  ]);
  if (configured !== null) return configured;

  if (bands.length > 0) {
    const passing = bands.filter((band) => !isFailBand(band));
    if (passing.length > 0 && passing.length < bands.length) {
      return Math.min(...passing.map((band) => band.minimumPercentage));
    }
    if (passing.length === bands.length) {
      // The lowest band is treated as the minimum passing band.
      return Math.min(...passing.map((band) => band.minimumPercentage));
    }
  }
  return FALLBACK_PASS_THRESHOLD;
}

export function inferTopPerformerThreshold(
  bands: NormalisedGradeBand[],
  rules: unknown,
  passThreshold: number,
): number {
  const configured = numericRule(rules, [
    'topPerformerPercentage',
    'topPerformerThreshold',
    'topPerformersMin',
    'distinctionThreshold',
    'excellenceThreshold',
  ]);
  if (configured !== null) return Math.max(configured, passThreshold);

  if (bands.length > 0) {
    const topBand = bands[0];
    const grade = String(topBand.grade || '').trim().toUpperCase();
    const remark = String(topBand.remark || '').trim().toLowerCase();
    const top =
      grade.startsWith('A') || /\b(excellent|distinction|outstanding)\b/.test(remark)
        ? bands.find(
            (band) =>
              String(band.grade || '').trim().toUpperCase().startsWith('A') ||
              /\b(excellent|distinction|outstanding)\b/.test(String(band.remark || '').toLowerCase()),
          ) || topBand
        : topBand;
    return Math.max(top.minimumPercentage, passThreshold);
  }
  return Math.max(FALLBACK_TOP_PERFORMER_THRESHOLD, passThreshold);
}

function normaliseBands(input: any[]): NormalisedGradeBand[] {
  return (input || [])
    .map((band) => {
      const minimumPercentage = Number(band?.minimumPercentage);
      if (!Number.isFinite(minimumPercentage)) return null;
      const maximumRaw = Number(band?.maximumPercentage);
      const gradePoint = Number(band?.gradePoint);
      return {
        minimumPercentage,
        maximumPercentage: Number.isFinite(maximumRaw) ? maximumRaw : null,
        grade: String(band?.grade ?? '').trim() || 'F',
        gradePoint: Number.isFinite(gradePoint) ? gradePoint : 0,
        remark: band?.remark == null ? null : String(band.remark),
        sequence: Number.isFinite(Number(band?.sequence)) ? Number(band.sequence) : 0,
        description: band?.description == null ? null : String(band.description),
        classification: band?.classification == null ? null : String(band.classification),
        isPass: Boolean(band?.isPass),
      };
    })
    .filter(Boolean)
    .sort(
      (a, b) =>
        b.minimumPercentage - a.minimumPercentage ||
        a.sequence - b.sequence ||
        a.grade.localeCompare(b.grade),
    );
}

function hasUsableBands(scale: any): boolean {
  return Boolean(scale && Array.isArray(scale.gradeBands) && scale.gradeBands.some((b: any) => Number.isFinite(Number(b?.minimumPercentage))));
}

function deterministicScaleSort(a: any, b: any): number {
  return (
    Number(Boolean(b?.policy?.isDefault)) - Number(Boolean(a?.policy?.isDefault)) ||
    Number(hasUsableBands(b)) - Number(hasUsableBands(a)) ||
    String(a?.name || a?.code || '').localeCompare(String(b?.name || b?.code || '')) ||
    String(a?.id || '').localeCompare(String(b?.id || ''))
  );
}

/**
 * Resolve the school's active grading scale deterministically:
 * default policy first, then an attached scale with usable bands, sorted by
 * name/code/id. Falls back to ungrouped active scales for legacy data.
 */
export async function loadGradingRuleSet(prisma: any, schoolId: string): Promise<GradingRuleSet> {
  let policy: any = null;
  let scale: any = null;

  if (typeof prisma?.gradingPolicy?.findMany === 'function') {
    const policies = await prisma.gradingPolicy.findMany({
      where: { schoolId },
      include: {
        scales: {
          where: { status: true },
          include: { gradeBands: true },
        },
      },
    });
    const orderedPolicies = [...(policies || [])].sort(
      (a, b) =>
        Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault)) ||
        String(a.name || '').localeCompare(String(b.name || '')) ||
        String(a.id || '').localeCompare(String(b.id || '')),
    );
    for (const candidatePolicy of orderedPolicies) {
      const scales = [...(candidatePolicy.scales || [])]
        .filter((candidateScale: any) => candidateScale.status !== false && hasUsableBands(candidateScale))
        .sort(deterministicScaleSort);
      if (scales.length > 0) {
        policy = candidatePolicy;
        scale = scales[0];
        break;
      }
    }
  }

  if (!scale && typeof prisma?.gradingScale?.findMany === 'function') {
    const scales = await prisma.gradingScale.findMany({
      where: { schoolId, status: true },
      include: { gradeBands: true, policy: true },
    });
    const orderedScales = [...(scales || [])].sort(deterministicScaleSort);
    scale = orderedScales[0] || null;
    policy = scale?.policy || policy;
  } else if (!scale && typeof prisma?.gradingScale?.findFirst === 'function') {
    // Compatibility with small unit-test Prisma mocks that only implement findFirst.
    const single = await prisma.gradingScale.findFirst({
      where: { schoolId, status: true },
      include: { gradeBands: true },
    });
    if (single) {
      scale = single;
      policy = single.policy || policy;
    }
  }

  const bands = normaliseBands(scale?.gradeBands || []);
  const calculationRules = policy?.calculationRules ?? null;
  const passThreshold = inferPassThreshold(bands, calculationRules);
  const topPerformerThreshold = inferTopPerformerThreshold(
    bands,
    calculationRules,
    passThreshold,
  );
  const source: GradingRuleSet['source'] = bands.length
    ? policy
      ? 'grading-policy'
      : 'grading-scale'
    : 'fallback';

  return {
    policyId: policy?.id ?? scale?.policyId ?? null,
    policyName: policy?.name ?? null,
    scaleId: scale?.id ?? null,
    scaleName: scale?.name ?? null,
    bands,
    passThreshold,
    topPerformerThreshold,
    source,
  };
}

export function gradeForPercentage(
  bands: NormalisedGradeBand[],
  percentage: number,
): { grade: string; gradePoint: number; remark: string; classification?: string | null; isPass?: boolean } {
  if (!bands.length) {
    return { grade: 'F', gradePoint: 0, remark: 'Fail' };
  }
  const value = Number(percentage);
  const ordered = [...bands].sort((a, b) => b.minimumPercentage - a.minimumPercentage);
  const matched = ordered.find((band) => {
    if (value < band.minimumPercentage) return false;
    if (band.maximumPercentage === null || band.maximumPercentage === undefined) return true;
    return value <= band.maximumPercentage;
  });
  // Bound-tolerant fallback for legacy scales with gaps: use the highest band
  // whose floor the score reaches, then the lowest band for scores below all.
  const chosen =
    matched ||
    ordered.find((band) => value >= band.minimumPercentage) ||
    ordered[ordered.length - 1];
  return {
    grade: chosen.grade || 'F',
    gradePoint: chosen.gradePoint || 0,
    remark: chosen.remark || '',
    classification: chosen.classification ?? null,
    isPass: chosen.isPass,
  };
}

// ---------------------------------------------------------------------------
// Policy scoping, educational levels and authoritative snapshot helpers
// ---------------------------------------------------------------------------

export type EducationLevel = 'PRIMARY' | 'JHS' | 'SHS' | 'TVET' | 'TERTIARY';

export interface GradingPolicyContext {
  educationLevel?: string | null;
  programme?: string | null;
  classId?: string | null;
  subjectId?: string | null;
  academicYearId?: string | null;
  termId?: string | null;
  className?: string | null;
  classCode?: string | null;
  classLevel?: number | null;
  schoolLevel?: string | null;
  schoolType?: string | null;
}

export function normaliseEducationLevel(value?: string | null): EducationLevel | null {
  const raw = String(value || '').trim().toUpperCase();
  if (!raw) return null;
  if (['PRIMARY', 'PRIMARY SCHOOL', 'LOWER PRIMARY', 'UPPER PRIMARY', 'BASIC 1-6'].includes(raw)) {
    return 'PRIMARY';
  }
  if (['JHS', 'JUNIOR HIGH', 'JUNIOR HIGH SCHOOL', 'MIDDLE SCHOOL', 'BASIC 7-9'].includes(raw)) {
    return 'JHS';
  }
  if (['BASIC', 'BASIC SCHOOL', 'BASIC EDUCATION'].includes(raw)) return 'JHS';
  if (['SHS', 'SENIOR HIGH', 'SENIOR HIGH SCHOOL', 'HIGH SCHOOL', 'SECONDARY'].includes(raw)) {
    return 'SHS';
  }
  if (['TVET', 'TECHNICAL', 'VOCATIONAL', 'TECHNICAL AND VOCATIONAL'].includes(raw)) {
    return 'TVET';
  }
  if (['TERTIARY', 'UNIVERSITY', 'COLLEGE', 'HIGHER EDUCATION'].includes(raw)) {
    return 'TERTIARY';
  }
  return null;
}

/**
 * Infer the education level of a class from its name/code, then fall back to
 * the school's configured level/type. Kept deterministic so policy selection
 * never depends on database ordering.
 */
export function inferEducationLevel(context: GradingPolicyContext = {}): EducationLevel | null {
  const name = String(context.className || '').toUpperCase();
  const code = String(context.classCode || '').toUpperCase();
  const label = `${name} ${code}`;

  if (/\b(JHS|JUNIOR HIGH|FORM 1 JHS|B[789])\b/.test(label) || /^JHS/.test(code)) return 'JHS';
  if (/\b(SHS|SENIOR HIGH|FORM [123]|YEAR 1[23])\b/.test(label) || /^SHS/.test(code)) return 'SHS';
  if (/\b(PRIMARY|P[1-6])\b/.test(label) || /^P[1-6]$/.test(code)) return 'PRIMARY';
  if (/\b(B[1-6]|BASIC [1-6])\b/.test(label)) return 'PRIMARY';
  if (/\b(TVET|TECHNICAL|VOCATIONAL|NVTI)\b/.test(label)) return 'TVET';
  const schoolLevel = `${context.schoolLevel || ''} ${context.schoolType || ''}`.toLowerCase();
  // A TVET school's "Year 1" classes are vocational, not tertiary academic years.
  if (
    !/\b(UNIVERSITY|COLLEGE|LEVEL\s*\d{3}|SEMESTER)\b/.test(label) &&
    (schoolLevel.includes('tvet') ||
      schoolLevel.includes('technical') ||
      schoolLevel.includes('vocational'))
  ) {
    return 'TVET';
  }
  if (/\b(LEVEL|SEMESTER|YEAR|UNIVERSITY|COLLEGE|100|200|300|400)\b/.test(label)) return 'TERTIARY';

  const levelNumber = Number(context.classLevel);
  if (schoolLevel.includes('tertiary') || schoolLevel.includes('university') || schoolLevel.includes('college')) {
    return 'TERTIARY';
  }
  if (schoolLevel.includes('senior') || schoolLevel.includes('shs')) return 'SHS';
  if (schoolLevel.includes('junior') || schoolLevel.includes('jhs')) return 'JHS';
  if (Number.isFinite(levelNumber) && levelNumber > 0) {
    return levelNumber >= 7 && levelNumber <= 9 ? 'JHS' : levelNumber >= 10 ? 'SHS' : 'PRIMARY';
  }
  if (schoolLevel.includes('basic') || schoolLevel.includes('primary') || schoolLevel.includes('nursery')) {
    return 'PRIMARY';
  }
  return normaliseEducationLevel(context.educationLevel);
}

function policyMatchesContext(policy: any, context: GradingPolicyContext): boolean {
  if (policy?.status === false) return false;
  if (policy?.educationLevel) {
    const wanted = normaliseEducationLevel(policy.educationLevel);
    const actual = inferEducationLevel(context);
    if (!wanted || !actual) return false;
    if (wanted !== actual) {
      // A BASIC policy covers both primary and JHS; nothing else widens.
      const raw = String(policy.educationLevel).toUpperCase();
      if (!(raw === 'BASIC' && (actual === 'PRIMARY' || actual === 'JHS'))) return false;
    }
  }
  if (policy?.programme) {
    const wanted = String(policy.programme).trim().toLowerCase();
    const actual = String(context.programme || '').trim().toLowerCase();
    if (!actual || wanted !== actual) return false;
  }
  if (policy?.classId && policy.classId !== context.classId) return false;
  if (policy?.subjectId && policy.subjectId !== context.subjectId) return false;
  if (policy?.academicYearId && policy.academicYearId !== context.academicYearId) return false;
  if (policy?.termId && policy.termId !== context.termId) return false;
  return true;
}

function policySpecificity(policy: any): number {
  return [
    policy?.educationLevel,
    policy?.programme,
    policy?.classId,
    policy?.subjectId,
    policy?.academicYearId,
    policy?.termId,
  ].filter(Boolean).length;
}

export interface ResolvedGradingPolicy {
  policy: any | null;
  scale: any | null;
  bands: NormalisedGradeBand[];
  calculationRules: any | null;
  passThreshold: number;
  topPerformerThreshold: number;
  source: GradingRuleSet['source'];
  educationLevel: EducationLevel | null;
  scaleId: string | null;
  policyId: string | null;
  policyName: string | null;
  scaleName: string | null;
}

/**
 * Resolve the grading policy/scale for a specific academic context.
 * Boundary rules for tie-breaking:
 *   1. Scope specificity (level/programme/class/subject/year/term).
 *   2. Default policy / default scale.
 *   3. Usable active bands, then deterministic name/id order.
 * Policies that do not match the requested context are never used.
 */
export async function resolveGradingPolicy(
  prisma: any,
  schoolId: string,
  context: GradingPolicyContext = {},
): Promise<ResolvedGradingPolicy> {
  const educationLevel = inferEducationLevel(context);
  let chosenPolicy: any = null;
  let scalesPool: any[] = [];

  if (typeof prisma?.gradingPolicy?.findMany === 'function') {
    try {
      const policies = await prisma.gradingPolicy.findMany({
        where: { schoolId },
        include: {
          scales: {
            where: { status: true },
            include: { gradeBands: true },
          },
        },
      });
      const matching = (policies || [])
        .filter((policy: any) => policyMatchesContext(policy, context))
        .sort(
          (a: any, b: any) =>
            policySpecificity(b) - policySpecificity(a) ||
            Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault)) ||
            String(a.name || '').localeCompare(String(b.name || '')) ||
            String(a.id || '').localeCompare(String(b.id || '')),
        );
      for (const candidate of matching) {
        const usableScales = [...((candidate.scales || []) as any[])]
          .filter((scale) => scale.status !== false && hasUsableBands(scale))
          .sort(
            (a, b) =>
              Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault)) ||
              String(a.name || a.code || '').localeCompare(String(b.name || b.code || '')) ||
              String(a.id || '').localeCompare(String(b.id || '')),
          );
        if (usableScales.length > 0) {
          chosenPolicy = candidate;
          scalesPool = usableScales.map((scale) => ({ ...scale, policy: candidate }));
          break;
        }
      }
    } catch {
      // Unit-test mocks or partial schemas: fall through to scale fallback.
    }
  }

  // If no policy matched (or policies have ungrouped scales), inspect scales.
  if (!scalesPool.length && typeof prisma?.gradingScale?.findMany === 'function') {
    try {
      const scales = await prisma.gradingScale.findMany({
        where: { schoolId, status: true },
        include: { gradeBands: true, policy: true },
      });
      scalesPool = [...(scales || [])]
        .filter((scale: any) => {
          if (!hasUsableBands(scale)) return false;
          if (scale.policy && !policyMatchesContext(scale.policy, context)) return false;
          if (scale.educationLevel) {
            const wanted = normaliseEducationLevel(scale.educationLevel);
            if (wanted && educationLevel && wanted !== educationLevel) return false;
          }
          if (scale.programme && context.programme && scale.programme !== context.programme) {
            return false;
          }
          return true;
        })
        .sort(deterministicScaleSort) as any[];
    } catch {
      scalesPool = [];
    }
  }

  if (!scalesPool.length && typeof prisma?.gradingScale?.findFirst === 'function') {
    try {
      const single = await prisma.gradingScale.findFirst({
        where: { schoolId, status: true },
        include: { gradeBands: true },
      });
      if (single && hasUsableBands(single)) scalesPool = [single];
    } catch {
      scalesPool = [];
    }
  }

  const scale = scalesPool[0] || null;
  if (!chosenPolicy && scale?.policy) chosenPolicy = scale.policy;
  const bands = normaliseBands(scale?.gradeBands || []);
  const calculationRules = chosenPolicy?.calculationRules ?? null;
  const passThreshold = inferPassThreshold(bands, calculationRules);
  const topPerformerThreshold = inferTopPerformerThreshold(bands, calculationRules, passThreshold);
  const source: GradingRuleSet['source'] = bands.length
    ? chosenPolicy
      ? 'grading-policy'
      : 'grading-scale'
    : 'fallback';

  return {
    policy: chosenPolicy,
    scale,
    bands,
    calculationRules,
    passThreshold,
    topPerformerThreshold,
    source,
    educationLevel,
    scaleId: scale?.id ?? null,
    policyId: chosenPolicy?.id ?? scale?.policyId ?? null,
    policyName: chosenPolicy?.name ?? null,
    scaleName: scale?.name ?? null,
  };
}

export function buildPolicySnapshot(resolved: ResolvedGradingPolicy): Record<string, any> {
  return {
    capturedAt: new Date().toISOString(),
    policyId: resolved.policyId,
    policyName: resolved.policyName,
    policyVersion: resolved.policy?.version ?? null,
    presetCode: resolved.policy?.presetCode ?? null,
    framework: resolved.policy?.framework ?? null,
    educationLevel: resolved.policy?.educationLevel ?? resolved.educationLevel ?? null,
    programme: resolved.policy?.programme ?? null,
    classId: resolved.policy?.classId ?? null,
    subjectId: resolved.policy?.subjectId ?? null,
    scaleId: resolved.scaleId,
    scaleName: resolved.scaleName,
    calculationRules: resolved.calculationRules ?? null,
    passThreshold: resolved.passThreshold,
    topPerformerThreshold: resolved.topPerformerThreshold,
    bands: resolved.bands.map((band) => ({
      minimumPercentage: band.minimumPercentage,
      maximumPercentage: band.maximumPercentage,
      grade: band.grade,
      gradePoint: band.gradePoint,
      remark: band.remark,
      sequence: band.sequence,
      description: band.description ?? null,
      classification: band.classification ?? null,
      isPass: band.isPass ?? undefined,
    })),
  };
}

export function bandsFromPolicySnapshot(
  snapshot: any,
): { bands: NormalisedGradeBand[]; rules: any | null } | null {
  if (!snapshot || typeof snapshot !== 'object') return null;
  const rawBands = Array.isArray(snapshot.bands) ? snapshot.bands : [];
  if (!rawBands.length) return null;
  return {
    bands: normaliseBands(rawBands),
    rules: snapshot.calculationRules ?? null,
  };
}
