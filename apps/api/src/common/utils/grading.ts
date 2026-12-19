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
): { grade: string; gradePoint: number; remark: string } {
  if (!bands.length) {
    return { grade: 'F', gradePoint: 0, remark: 'Fail' };
  }
  const value = Number(percentage);
  const ordered = [...bands].sort((a, b) => b.minimumPercentage - a.minimumPercentage);
  const matched = ordered.find((band) => value >= band.minimumPercentage);
  const chosen = matched || ordered[ordered.length - 1];
  return {
    grade: chosen.grade || 'F',
    gradePoint: chosen.gradePoint || 0,
    remark: chosen.remark || '',
  };
}
