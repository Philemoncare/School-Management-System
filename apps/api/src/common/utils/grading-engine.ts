/**
 * Authoritative grading/assessment calculation engine.
 *
 * This module is pure (no database or request access) so every surface -
 * result calculation, report cards, analytics previews and tests - uses the
 * exact same arithmetic. The database services prepare inputs and persist the
 * returned snapshots.
 *
 * Core rules:
 *  - Never treat a missing mark as zero unless the policy explicitly says so.
 *  - Missing/invalid required components mark the result INCOMPLETE.
 *  - Component/category weights are applied once (no double weighting).
 *  - Absent / excused / exempted statuses follow the configured policy.
 *  - GPA/CGPA is only produced when the policy enables grade points.
 */

import { NormalisedGradeBand, gradeForPercentage } from './grading';

export type MissingPolicy = 'INCOMPLETE' | 'TREAT_AS_ZERO' | 'EXCLUDE';
export type ExemptPolicy = 'EXCLUDE' | 'INCOMPLETE' | 'TREAT_AS_ZERO';

export interface EngineAssessmentComponent {
  id?: string | null;
  code?: string | null;
  name?: string | null;
  maximumScore?: number | null;
  weight?: number | null;
  compulsory?: boolean | null;
  sequence?: number | null;
}

export interface EngineComponentScore {
  componentId?: string | null;
  code?: string | null;
  name?: string | null;
  rawScore?: number | null;
  maximumScore?: number | null;
  percentage?: number | null;
  status?: string | null;
}

export interface EngineScore {
  rawScore?: number | null;
  maximumScore?: number | null;
  percentage?: number | null;
  status?: string | null;
  components?: EngineComponentScore[] | null;
}

export interface EngineAssessment {
  id: string;
  name?: string | null;
  code?: string | null;
  category?: string | null;
  weight?: number | null;
  totalMarks?: number | null;
  maximumScore?: number | null;
  components?: EngineAssessmentComponent[] | null;
  score?: EngineScore | null;
}

export interface EngineCategoryDef {
  key: string;
  label: string;
  weight: number;
  categories: string[];
  required: boolean;
}

export interface EngineRules {
  mode: 'policy' | 'legacy';
  passMark: number;
  categories: EngineCategoryDef[];
  requireAllCategories: boolean;
  missingPolicy: MissingPolicy;
  absentPolicy: MissingPolicy;
  excusedPolicy: MissingPolicy;
  exemptPolicy: ExemptPolicy;
  assessmentWeighting: 'WEIGHTED_AVERAGE' | 'EQUAL_AVERAGE';
  overallWeighting: 'SIMPLE_AVERAGE' | 'CREDIT_WEIGHTED';
  rounding: { percentageDecimals: number; gradePointDecimals: number };
  gpa: {
    enabled: boolean;
    useCredits: boolean;
    defaultCredits: number;
    basis: 'PERCENTAGE' | 'GPA';
  };
  classificationBasis: 'PERCENTAGE' | 'GPA';
  classificationThresholds: Array<{ label: string; minPercentage?: number; minGpa?: number }>;
  allowSupplementary: boolean;
  allowCorrectionWorkflow: boolean;
}

const DEFAULT_CONTINUOUS_CATEGORIES = [
  'QUIZ',
  'CLASS_TEST',
  'ASSIGNMENT',
  'PROJECT',
  'PRACTICAL',
  'ORAL',
  'MIDTERM',
  'CONTINUOUS_ASSESSMENT',
  'COURSEWORK',
  'OTHER',
];
const DEFAULT_EXAM_CATEGORIES = ['FINAL_EXAM', 'MOCK'];
const EXERCISE_CATEGORIES = new Set(['QUIZ', 'CLASS_TEST', 'ORAL']);
const ASSIGNMENT_CATEGORIES = new Set(['ASSIGNMENT', 'PROJECT', 'PRACTICAL', 'COURSEWORK']);
const EXAM_CATEGORIES = new Set(['FINAL_EXAM', 'MOCK']);

function roundTo(value: number, decimals: number): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** Math.max(0, Math.min(6, Math.trunc(decimals)));
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function normalisePolicyValue(value: unknown, fallback: MissingPolicy): MissingPolicy {
  const raw = String(value || '').toUpperCase();
  if (['INCOMPLETE', 'TREAT_AS_ZERO', 'EXCLUDE'].includes(raw)) {
    return raw as MissingPolicy;
  }
  return fallback;
}

function clampDecimals(value: unknown, fallback = 2): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(0, Math.min(4, Math.trunc(parsed)));
}

function normaliseCategoryDefs(input: any[], source: Array<Record<string, any>> = []): EngineCategoryDef[] {
  const seen = new Set<string>();
  const result: EngineCategoryDef[] = [];
  const combined = [...(Array.isArray(input) ? input : []), ...source];
  for (const raw of combined) {
    if (!raw || typeof raw !== 'object') continue;
    const key = String(raw.key ?? raw.id ?? raw.code ?? raw.name ?? '').trim();
    if (!key) continue;
    const normalisedKey = key.toLowerCase();
    if (seen.has(normalisedKey)) continue;
    const weight = Number(raw.weight);
    if (!Number.isFinite(weight) || weight < 0) continue;
    seen.add(normalisedKey);
    const categories = Array.isArray(raw.categories)
      ? raw.categories.map((c: any) => String(c).toUpperCase())
      : Array.isArray(raw.assessmentCategories)
        ? raw.assessmentCategories.map((c: any) => String(c).toUpperCase())
        : [];
    const label = String(raw.label ?? raw.name ?? key);
    const required =
      raw.required !== undefined
        ? Boolean(raw.required)
        : raw.compulsory !== undefined
          ? Boolean(raw.compulsory)
          : true;
    result.push({
      key: normalisedKey,
      label,
      weight,
      categories,
      required,
    });
  }
  return result;
}

export function normaliseEngineRules(input: any, structureComponents?: any[] | null): EngineRules {
  const raw = input && typeof input === 'object' ? input : {};
  const legacy = !input && !(structureComponents && structureComponents.length);
  const gpaRaw = raw.gpa && typeof raw.gpa === 'object' ? raw.gpa : {};
  const roundingRaw = raw.rounding && typeof raw.rounding === 'object' ? raw.rounding : {};

  let categories: EngineCategoryDef[] = [];
  if (Array.isArray(structureComponents) && structureComponents.length > 0) {
    categories = normaliseCategoryDefs(structureComponents);
  }
  if (!categories.length) {
    categories = normaliseCategoryDefs(raw.categories);
  }
  if (!categories.length) {
    categories = normaliseCategoryDefs(raw.assessmentComponents);
  }
  if (!categories.length && !legacy) {
    const continuous = Number(raw.continuousWeight ?? raw.caWeight ?? 40);
    const exam = Number(raw.examWeight ?? (Number.isFinite(continuous) ? 100 - continuous : 60));
    categories = [
      {
        key: 'continuous',
        label: 'Continuous Assessment',
        weight: Number.isFinite(continuous) && continuous >= 0 ? continuous : 40,
        categories: DEFAULT_CONTINUOUS_CATEGORIES,
        required: true,
      },
      {
        key: 'exam',
        label: 'Examination',
        weight: Number.isFinite(exam) && exam >= 0 ? exam : 60,
        categories: DEFAULT_EXAM_CATEGORIES,
        required: true,
      },
    ];
  }
  if (legacy) {
    categories = [
      {
        key: 'total',
        label: 'Total',
        weight: 100,
        categories: [],
        required: true,
      },
    ];
  }

  const requireAllCategories =
    raw.requireAllCategories !== undefined
      ? Boolean(raw.requireAllCategories)
      : !legacy;

  const classificationBasis: 'PERCENTAGE' | 'GPA' =
    String(raw.classificationBasis || gpaRaw.basis || '').toUpperCase() === 'GPA' ? 'GPA' : 'PERCENTAGE';

  const rawThresholds =
    (Array.isArray(raw.classificationThresholds) && raw.classificationThresholds) ||
    (Array.isArray(gpaRaw.classification) && gpaRaw.classification) ||
    (Array.isArray(raw.classification) && raw.classification) ||
    [];

  const classificationThresholds = rawThresholds
    .filter((item: any) => item && typeof item === 'object' && String(item.label || '').trim())
    .map((item: any) => ({
      label: String(item.label).trim(),
      minPercentage: item.minPercentage !== undefined && Number.isFinite(Number(item.minPercentage))
        ? Number(item.minPercentage)
        : undefined,
      minGpa: item.minGpa !== undefined && Number.isFinite(Number(item.minGpa))
        ? Number(item.minGpa)
        : undefined,
    }));

  const gpaEnabled =
    gpaRaw.enabled !== undefined
      ? Boolean(gpaRaw.enabled)
      : raw.gpaEnabled !== undefined
        ? Boolean(raw.gpaEnabled)
        : !legacy;

  return {
    mode: legacy ? 'legacy' : 'policy',
    passMark: Number.isFinite(Number(raw.passMark)) ? Number(raw.passMark) : 50,
    categories,
    requireAllCategories,
    missingPolicy: normalisePolicyValue(raw.missingPolicy, 'INCOMPLETE'),
    absentPolicy: normalisePolicyValue(raw.absentPolicy ?? raw.missingPolicy, 'INCOMPLETE'),
    excusedPolicy: normalisePolicyValue(raw.excusedPolicy ?? raw.absentPolicy ?? raw.missingPolicy, 'INCOMPLETE'),
    exemptPolicy: (() => {
      const val = String(raw.exemptPolicy || 'EXCLUDE').toUpperCase();
      return ['EXCLUDE', 'INCOMPLETE', 'TREAT_AS_ZERO'].includes(val) ? (val as ExemptPolicy) : 'EXCLUDE';
    })(),
    assessmentWeighting:
      String(raw.assessmentWeighting || '').toUpperCase() === 'EQUAL_AVERAGE'
        ? 'EQUAL_AVERAGE'
        : 'WEIGHTED_AVERAGE',
    overallWeighting:
      String(raw.overallWeighting || gpaRaw.overallWeighting || '').toUpperCase() === 'CREDIT_WEIGHTED'
        ? 'CREDIT_WEIGHTED'
        : 'SIMPLE_AVERAGE',
    rounding: {
      percentageDecimals: clampDecimals(roundingRaw.percentageDecimals, 2),
      gradePointDecimals: clampDecimals(roundingRaw.gradePointDecimals, 2),
    },
    gpa: {
      enabled: gpaEnabled,
      useCredits: gpaRaw.useCredits === undefined ? true : Boolean(gpaRaw.useCredits),
      defaultCredits:
        Number.isFinite(Number(gpaRaw.defaultCredits)) && Number(gpaRaw.defaultCredits) > 0
          ? Number(gpaRaw.defaultCredits)
          : 1,
      basis: classificationBasis,
    },
    classificationBasis,
    classificationThresholds,
    allowSupplementary: raw.allowSupplementary === undefined ? true : Boolean(raw.allowSupplementary),
    allowCorrectionWorkflow: raw.allowCorrectionWorkflow === undefined ? true : Boolean(raw.allowCorrectionWorkflow),
  };
}

type EvaluatedState = 'SCORED' | 'INCOMPLETE' | 'EXCLUDED';

interface EvaluatedComponentBreakdown {
  componentId: string | null;
  code: string;
  name: string;
  maximumScore: number;
  rawScore: number | null;
  percentage: number | null;
  weight: number;
  status: string;
  state: EvaluatedState;
}

interface EvaluatedScore {
  state: EvaluatedState;
  percentage: number | null;
  rawScore: number | null;
  maximumScore: number | null;
  status: string;
  reason?: string;
  components?: EvaluatedComponentBreakdown[];
}

function applyStatusPolicy(
  status: string,
  rules: EngineRules,
): { state: EvaluatedState; zero: boolean; reason?: string } {
  const upper = status.toUpperCase();
  if (upper === 'EXEMPTED') {
    if (rules.exemptPolicy === 'EXCLUDE') return { state: 'EXCLUDED', zero: false, reason: 'EXEMPTED' };
    if (rules.exemptPolicy === 'TREAT_AS_ZERO') return { state: 'SCORED', zero: true, reason: 'EXEMPTED_AS_ZERO' };
    return { state: 'INCOMPLETE', zero: false, reason: 'EXEMPTED_REQUIRES_REVIEW' };
  }
  if (upper === 'ABSENT' || upper === 'EXCUSED') {
    const policy = upper === 'ABSENT' ? rules.absentPolicy : rules.excusedPolicy;
    if (policy === 'EXCLUDE') return { state: 'EXCLUDED', zero: false, reason: upper };
    if (policy === 'TREAT_AS_ZERO') return { state: 'SCORED', zero: true, reason: `${upper}_AS_ZERO` };
    return { state: 'INCOMPLETE', zero: false, reason: `${upper}_MISSING` };
  }
  // Missing / NOT_ENTERED / DRAFT with no mark / REJECTED etc.
  if (rules.missingPolicy === 'EXCLUDE') return { state: 'EXCLUDED', zero: false, reason: 'MISSING' };
  if (rules.missingPolicy === 'TREAT_AS_ZERO') return { state: 'SCORED', zero: true, reason: 'MISSING_AS_ZERO' };
  return { state: 'INCOMPLETE', zero: false, reason: 'MISSING' };
}

function evaluateRawScore(
  rawScore: unknown,
  maximumScore: unknown,
  status: string,
  rules: EngineRules,
  fallbackPercentage?: unknown,
): EvaluatedScore {
  const upperStatus = String(status || '').toUpperCase();
  if (['EXEMPTED', 'ABSENT', 'EXCUSED'].includes(upperStatus)) {
    const policy = applyStatusPolicy(upperStatus, rules);
    if (policy.state === 'SCORED' && policy.zero) {
      return {
        state: 'SCORED',
        percentage: 0,
        rawScore: null,
        maximumScore: Number.isFinite(Number(maximumScore)) ? Number(maximumScore) : null,
        status: upperStatus,
        reason: policy.reason,
      };
    }
    return {
      state: policy.state,
      percentage: null,
      rawScore: null,
      maximumScore: Number.isFinite(Number(maximumScore)) ? Number(maximumScore) : null,
      status: upperStatus,
      reason: policy.reason,
    };
  }

  const hasRaw = rawScore !== null && rawScore !== undefined && rawScore !== '';
  if (!hasRaw) {
    if (fallbackPercentage !== null && fallbackPercentage !== undefined && fallbackPercentage !== '') {
      const pct = Number(fallbackPercentage);
      if (Number.isFinite(pct) && pct >= 0 && pct <= 100) {
        return {
          state: 'SCORED',
          percentage: pct,
          rawScore: null,
          maximumScore: Number.isFinite(Number(maximumScore)) ? Number(maximumScore) : null,
          status: upperStatus || 'SUBMITTED',
        };
      }
    }
    const policy = applyStatusPolicy(upperStatus, rules);
    return {
      state: policy.state,
      percentage: policy.state === 'SCORED' && policy.zero ? 0 : null,
      rawScore: null,
      maximumScore: Number.isFinite(Number(maximumScore)) ? Number(maximumScore) : null,
      status: upperStatus || 'NOT_ENTERED',
      reason: policy.reason,
    };
  }

  const raw = Number(rawScore);
  const max = Number(maximumScore);
  if (!Number.isFinite(max) || max <= 0) {
    return {
      state: 'INCOMPLETE',
      percentage: null,
      rawScore: Number.isFinite(raw) ? raw : null,
      maximumScore: null,
      status: upperStatus || 'SUBMITTED',
      reason: 'INVALID_MAXIMUM_SCORE',
    };
  }
  if (!Number.isFinite(raw) || raw < 0 || raw > max) {
    return {
      state: 'INCOMPLETE',
      percentage: null,
      rawScore: Number.isFinite(raw) ? raw : null,
      maximumScore: max,
      status: upperStatus || 'SUBMITTED',
      reason: 'SCORE_OUT_OF_RANGE',
    };
  }
  return {
    state: 'SCORED',
    percentage: (raw / max) * 100,
    rawScore: raw,
    maximumScore: max,
    status: upperStatus || 'SUBMITTED',
  };
}

function findComponentScore(
  score: EngineScore | null | undefined,
  component: EngineAssessmentComponent,
): EngineComponentScore | null {
  const list = Array.isArray(score?.components) ? score!.components! : [];
  if (!list.length) return null;
  const byId = list.find((item) => component.id && item.componentId === component.id);
  if (byId) return byId;
  const code = String(component.code || '').toUpperCase();
  const name = String(component.name || '').toLowerCase();
  return (
    list.find((item) => code && String(item.code || '').toUpperCase() === code) ||
    list.find((item) => name && String(item.name || '').toLowerCase() === name) ||
    null
  );
}

function evaluateAssessment(assessment: EngineAssessment, rules: EngineRules): EvaluatedScore {
  const components = Array.isArray(assessment.components) ? assessment.components : [];
  if (components.length > 0) {
    const ordered = [...components].sort(
      (a, b) => Number(a.sequence ?? 0) - Number(b.sequence ?? 0),
    );
    const componentResults: EvaluatedComponentBreakdown[] = [];
    let weightedSum = 0;
    let weightTotal = 0;
    let missingReason: string | undefined;

    for (const component of ordered) {
      const compScore = findComponentScore(assessment.score, component);
      const compulsory = component.compulsory !== false;
      const max =
        Number(compScore?.maximumScore) > 0
          ? Number(compScore?.maximumScore)
          : Number(component.maximumScore);
      const weight = Number(component.weight);
      const effectiveWeight =
        rules.assessmentWeighting === 'EQUAL_AVERAGE' || !Number.isFinite(weight) || weight <= 0
          ? 1
          : weight;

      if (!compScore) {
        if (rules.missingPolicy === 'TREAT_AS_ZERO') {
          componentResults.push({
            componentId: component.id ?? null,
            code: String(component.code || component.name || 'component'),
            name: String(component.name || component.code || 'Component'),
            maximumScore: Number.isFinite(max) ? max : 0,
            rawScore: null,
            percentage: 0,
            weight: effectiveWeight,
            status: 'MISSING_AS_ZERO',
            state: 'SCORED',
          });
          weightedSum += 0 * effectiveWeight;
          weightTotal += effectiveWeight;
        } else if (rules.missingPolicy === 'EXCLUDE' || !compulsory) {
          componentResults.push({
            componentId: component.id ?? null,
            code: String(component.code || component.name || 'component'),
            name: String(component.name || component.code || 'Component'),
            maximumScore: Number.isFinite(max) ? max : 0,
            rawScore: null,
            percentage: null,
            weight: effectiveWeight,
            status: 'MISSING_EXCLUDED',
            state: 'EXCLUDED',
          });
        } else {
          missingReason = 'MISSING_COMPONENT_SCORE';
          componentResults.push({
            componentId: component.id ?? null,
            code: String(component.code || component.name || 'component'),
            name: String(component.name || component.code || 'Component'),
            maximumScore: Number.isFinite(max) ? max : 0,
            rawScore: null,
            percentage: null,
            weight: effectiveWeight,
            status: 'NOT_ENTERED',
            state: 'INCOMPLETE',
          });
        }
        continue;
      }

      const evaluated = evaluateRawScore(
        compScore.rawScore,
        max > 0 ? max : compScore.maximumScore,
        compScore.status || assessment.score?.status || 'SUBMITTED',
        rules,
        compScore.percentage,
      );
      componentResults.push({
        componentId: component.id ?? null,
        code: String(component.code || component.name || 'component'),
        name: String(component.name || component.code || 'Component'),
        maximumScore: Number(evaluated.maximumScore ?? max ?? 0),
        rawScore: evaluated.rawScore,
        percentage: evaluated.percentage,
        weight: effectiveWeight,
        status: evaluated.status,
        state: evaluated.state,
      });
      if (evaluated.state === 'INCOMPLETE') {
        missingReason = evaluated.reason || 'INVALID_COMPONENT_SCORE';
      } else if (evaluated.state === 'SCORED' && evaluated.percentage !== null) {
        weightedSum += evaluated.percentage * effectiveWeight;
        weightTotal += effectiveWeight;
      }
    }

    if (missingReason) {
      return {
        state: 'INCOMPLETE',
        percentage: weightTotal > 0 ? weightedSum / weightTotal : null,
        rawScore: null,
        maximumScore: Number(assessment.totalMarks ?? assessment.maximumScore ?? 0) || null,
        status: 'INCOMPLETE',
        reason: missingReason,
        components: componentResults,
      };
    }
    if (weightTotal <= 0) {
      return {
        state: 'EXCLUDED',
        percentage: null,
        rawScore: null,
        maximumScore: Number(assessment.totalMarks ?? 0) || null,
        status: 'EXEMPTED',
        reason: 'NO_INCLUDED_COMPONENTS',
        components: componentResults,
      };
    }
    return {
      state: 'SCORED',
      percentage: weightedSum / weightTotal,
      rawScore: null,
      maximumScore: Number(assessment.totalMarks ?? assessment.maximumScore ?? 0) || null,
      status: assessment.score?.status || 'SUBMITTED',
      components: componentResults,
    };
  }

  const max = Number(assessment.score?.maximumScore) > 0
    ? Number(assessment.score?.maximumScore)
    : Number(assessment.totalMarks ?? assessment.maximumScore);
  return evaluateRawScore(
    assessment.score?.rawScore,
    max,
    assessment.score?.status || 'NOT_ENTERED',
    rules,
    assessment.score?.percentage,
  );
}

function bucketForCategory(category: string, defs: EngineCategoryDef[]): EngineCategoryDef {
  const upper = category.toUpperCase();
  const exact = defs.find((def) => def.categories.includes(upper));
  if (exact) return exact;
  if (EXAM_CATEGORIES.has(upper) || upper.includes('EXAM')) {
    return (
      defs.find((def) => def.key.includes('exam') || def.label.toLowerCase().includes('exam')) ||
      defs[0]
    );
  }
  const byKey = defs.find((def) => def.key.toUpperCase() === upper);
  if (byKey) return byKey;
  return (
    defs.find(
      (def) =>
        def.key.includes('continuous') ||
        def.key.includes('coursework') ||
        def.key.includes('assignment') ||
        def.key === 'total' ||
        def.key === 'other',
    ) || defs[0]
  );
}

function weightedAverage(
  entries: Array<{ percentage: number; weight: number }>,
  mode: 'WEIGHTED_AVERAGE' | 'EQUAL_AVERAGE',
): number | null {
  if (!entries.length) return null;
  let numerator = 0;
  let denominator = 0;
  for (const entry of entries) {
    const weight = mode === 'EQUAL_AVERAGE' || !Number.isFinite(entry.weight) || entry.weight <= 0 ? 1 : entry.weight;
    numerator += entry.percentage * weight;
    denominator += weight;
  }
  return denominator > 0 ? numerator / denominator : null;
}

function averageForCategories(
  entries: Array<{ category: string; percentage: number | null; state: EvaluatedState; weight: number }>,
  predicate: (category: string) => boolean,
  mode: 'WEIGHTED_AVERAGE' | 'EQUAL_AVERAGE',
): number | null {
  const relevant = entries
    .filter((entry) => entry.state === 'SCORED' && entry.percentage !== null && predicate(entry.category))
    .map((entry) => ({ percentage: entry.percentage as number, weight: entry.weight }));
  return weightedAverage(relevant, mode);
}

export interface SubjectComponentResult {
  key: string;
  label: string;
  weight: number;
  score: number | null;
  state: 'COMPLETE' | 'INCOMPLETE' | 'MISSING' | 'EXCLUDED';
  required: boolean;
  assessments: Array<{
    assessmentId: string;
    name: string;
    category: string;
    weight: number;
    percentage: number | null;
    rawScore: number | null;
    maximumScore: number | null;
    status: string;
    state: EvaluatedState;
    missingReason?: string;
    components?: EvaluatedComponentBreakdown[];
  }>;
}

export interface MissingComponentDetail {
  assessmentId?: string;
  assessmentName?: string;
  componentKey: string;
  componentLabel?: string;
  reason: string;
}

export interface SubjectCalculationResult {
  percentage: number;
  weightedScore: number;
  grade: string;
  gradePoint: number | null;
  remark: string;
  classification: string | null;
  isPass: boolean;
  isIncomplete: boolean;
  missingComponents: MissingComponentDetail[];
  components: SubjectComponentResult[];
  breakdown: {
    classExerciseScore: number | null;
    assignmentScore: number | null;
    continuousScore: number | null;
    examScore: number | null;
    totalScore: number;
  };
  passMark: number;
  mode: 'policy' | 'legacy';
  rounding: { percentageDecimals: number; gradePointDecimals: number };
}

export interface SubjectCalculationInput {
  assessments: EngineAssessment[];
  bands: NormalisedGradeBand[];
  rules?: any | null;
  structureComponents?: any[] | null;
  hasPolicy?: boolean;
}

/**
 * Calculate one subject result from published assessments.
 */
export function calculateSubject(input: SubjectCalculationInput): SubjectCalculationResult {
  const { assessments, bands } = input;
  const policyMode =
    input.hasPolicy !== undefined
      ? input.hasPolicy
      : Boolean(input.rules || (input.structureComponents && input.structureComponents.length));
  const rules = normaliseEngineRules(
    input.rules,
    input.structureComponents,
  );
  if (!policyMode) {
    rules.mode = 'legacy';
    rules.categories = [{ key: 'total', label: 'Total', weight: 100, categories: [], required: true }];
    rules.gpa.enabled = false;
  }

  const defs = rules.categories.length
    ? rules.categories
    : [{ key: 'total', label: 'Total', weight: 100, categories: [], required: true }];

  const buckets = new Map<
    string,
    {
      def: EngineCategoryDef;
      entries: SubjectComponentResult['assessments'];
      incompleteReasons: MissingComponentDetail[];
    }
  >();
  for (const def of defs) {
    buckets.set(def.key, { def, entries: [], incompleteReasons: [] });
  }

  const flatEntries: Array<{
    category: string;
    percentage: number | null;
    state: EvaluatedState;
    weight: number;
    assessmentId: string;
  }> = [];

  for (const assessment of assessments) {
    const category = String(assessment.category || 'CONTINUOUS_ASSESSMENT').toUpperCase();
    const def = rules.mode === 'legacy' ? defs[0] : bucketForCategory(category, defs);
    const bucket = buckets.get(def.key)!;
    const evaluated = evaluateAssessment(assessment, rules);
    const weight =
      rules.mode === 'legacy' || rules.assessmentWeighting === 'EQUAL_AVERAGE'
        ? 1
        : Number(assessment.weight) > 0
          ? Number(assessment.weight)
          : 1;

    bucket.entries.push({
      assessmentId: assessment.id,
      name: String(assessment.name || assessment.code || assessment.id),
      category,
      weight,
      percentage: evaluated.percentage === null ? null : roundTo(evaluated.percentage, 4),
      rawScore: evaluated.rawScore,
      maximumScore: evaluated.maximumScore,
      status: evaluated.status,
      state: evaluated.state,
      missingReason: evaluated.reason,
      components: evaluated.components,
    });

    flatEntries.push({
      category,
      percentage: evaluated.percentage,
      state: evaluated.state,
      weight,
      assessmentId: assessment.id,
    });

    if (evaluated.state === 'INCOMPLETE') {
      bucket.incompleteReasons.push({
        assessmentId: assessment.id,
        assessmentName: String(assessment.name || assessment.code || assessment.id),
        componentKey: def.key,
        componentLabel: def.label,
        reason: evaluated.reason || 'INVALID_OR_MISSING_SCORE',
      });
    }
  }

  const components: SubjectComponentResult[] = [];
  const missingComponents: MissingComponentDetail[] = [];
  let weightedSum = 0;
  let weightTotal = 0;

  for (const def of defs) {
    const bucket = buckets.get(def.key)!;
    const included = bucket.entries.filter(
      (entry) => entry.state === 'SCORED' && entry.percentage !== null,
    );
    const hasIncomplete = bucket.incompleteReasons.length > 0;
    const required = rules.mode === 'legacy' ? true : def.required !== false && rules.requireAllCategories;
    const bucketWeight = rules.mode === 'legacy' ? 1 : def.weight > 0 ? def.weight : 1;

    if (bucket.entries.length === 0) {
      if (required && rules.mode !== 'legacy') {
        missingComponents.push({
          componentKey: def.key,
          componentLabel: def.label,
          reason: 'NO_ASSESSMENT_FOR_REQUIRED_COMPONENT',
        });
        components.push({
          key: def.key,
          label: def.label,
          weight: bucketWeight,
          score: null,
          state: 'MISSING',
          required,
          assessments: [],
        });
      } else {
        components.push({
          key: def.key,
          label: def.label,
          weight: bucketWeight,
          score: null,
          state: 'EXCLUDED',
          required: false,
          assessments: [],
        });
      }
      continue;
    }

    const score = weightedAverage(
      included.map((entry) => ({ percentage: entry.percentage as number, weight: entry.weight })),
      rules.assessmentWeighting,
    );

    if (hasIncomplete) {
      missingComponents.push(...bucket.incompleteReasons);
      components.push({
        key: def.key,
        label: def.label,
        weight: bucketWeight,
        score: score === null ? null : roundTo(score, rules.rounding.percentageDecimals),
        state: 'INCOMPLETE',
        required: true,
        assessments: bucket.entries,
      });
      if (score !== null) {
        weightedSum += score * bucketWeight;
        weightTotal += bucketWeight;
      }
      continue;
    }

    if (score === null) {
      components.push({
        key: def.key,
        label: def.label,
        weight: bucketWeight,
        score: null,
        state: 'EXCLUDED',
        required: false,
        assessments: bucket.entries,
      });
      continue;
    }

    weightedSum += score * bucketWeight;
    weightTotal += bucketWeight;
    components.push({
      key: def.key,
      label: def.label,
      weight: bucketWeight,
      score: roundTo(score, rules.rounding.percentageDecimals),
      state: 'COMPLETE',
      required,
      assessments: bucket.entries,
    });
  }

  const rawPercentage = weightTotal > 0 ? weightedSum / weightTotal : 0;
  const percentage = roundTo(rawPercentage, rules.rounding.percentageDecimals);
  const isIncomplete = missingComponents.length > 0;

  let grade = 'INCOMPLETE';
  let gradePoint: number | null = null;
  let remark = 'Incomplete assessment results';
  let classification: string | null = null;
  let isPass = false;

  if (!isIncomplete) {
    const resolved = gradeForPercentage(bands, percentage);
    grade = resolved.grade;
    gradePoint =
      resolved.gradePoint === undefined || resolved.gradePoint === null
        ? null
        : roundTo(Number(resolved.gradePoint), rules.rounding.gradePointDecimals);
    remark = resolved.remark || '';
    classification = resolved.classification ?? null;
    isPass =
      resolved.isPass !== undefined
        ? Boolean(resolved.isPass)
        : percentage >= rules.passMark;
  }

  const breakdown = {
    classExerciseScore: roundNullable(
      averageForCategories(flatEntries, (cat) => EXERCISE_CATEGORIES.has(cat), rules.assessmentWeighting),
      rules.rounding.percentageDecimals,
    ),
    assignmentScore: roundNullable(
      averageForCategories(flatEntries, (cat) => ASSIGNMENT_CATEGORIES.has(cat), rules.assessmentWeighting),
      rules.rounding.percentageDecimals,
    ),
    continuousScore: roundNullable(
      averageForCategories(flatEntries, (cat) => !EXAM_CATEGORIES.has(cat), rules.assessmentWeighting),
      rules.rounding.percentageDecimals,
    ),
    examScore: roundNullable(
      averageForCategories(flatEntries, (cat) => EXAM_CATEGORIES.has(cat), rules.assessmentWeighting),
      rules.rounding.percentageDecimals,
    ),
    totalScore: percentage,
  };

  return {
    percentage,
    weightedScore: percentage,
    grade,
    gradePoint,
    remark,
    classification,
    isPass,
    isIncomplete,
    missingComponents,
    components,
    breakdown,
    passMark: rules.passMark,
    mode: rules.mode,
    rounding: rules.rounding,
  };
}

function roundNullable(value: number | null, decimals: number): number | null {
  return value === null ? null : roundTo(value, decimals);
}

export interface OverallSubjectInput {
  subjectId?: string;
  percentage: number;
  gradePoint?: number | null;
  isIncomplete?: boolean;
  credits?: number | null;
  gpaEligible?: boolean | null;
  status?: string | null;
  grade?: string | null;
  classification?: string | null;
}

export interface OverallCalculationResult {
  totalScore: number;
  averagePercentage: number;
  totalGradePoints: number | null;
  averageGradePoint: number | null;
  gpa: number | null;
  creditsAttempted: number;
  creditsEarned: number;
  isIncomplete: boolean;
  classification: string | null;
  remark: string | null;
  passMark: number;
  subjectsIncluded: number;
  subjectsIncomplete: number;
  mode: 'policy' | 'legacy';
}

function classificationFor(
  rules: EngineRules,
  percentage: number,
  gpa: number | null,
): string | null {
  const basis = rules.classificationBasis;
  const thresholds = [...rules.classificationThresholds];
  if (!thresholds.length) return null;
  if (basis === 'GPA') {
    if (gpa === null) return null;
    const sorted = thresholds
      .filter((t) => Number.isFinite(t.minGpa))
      .sort((a, b) => Number(b.minGpa) - Number(a.minGpa));
    return sorted.find((t) => gpa >= Number(t.minGpa))?.label ?? null;
  }
  const sorted = thresholds
    .filter((t) => Number.isFinite(t.minPercentage))
    .sort((a, b) => Number(b.minPercentage) - Number(a.minPercentage));
  return sorted.find((t) => percentage >= Number(t.minPercentage))?.label ?? null;
}

/**
 * Calculate an overall result (average, GPA, credits, classification) from
 * subject results. CGPA is added by the service after loading prior periods.
 */
export function calculateOverall(input: {
  subjects: OverallSubjectInput[];
  rules?: any | null;
  hasPolicy?: boolean;
}): OverallCalculationResult {
  const rules = normaliseEngineRules(input.rules, null);
  const policyMode = input.hasPolicy !== undefined ? input.hasPolicy : Boolean(input.rules);
  if (!policyMode) {
    rules.mode = 'legacy';
    rules.gpa.enabled = false;
    rules.categories = [];
  }

  const subjects = (input.subjects || []).filter(
    (subject) => String(subject.status || '').toUpperCase() !== 'WITHDRAWN',
  );
  const incomplete = subjects.filter(
    (subject) => subject.isIncomplete || !Number.isFinite(Number(subject.percentage)),
  );
  const subjectsIncomplete = incomplete.length;

  if (!subjects.length) {
    return {
      totalScore: 0,
      averagePercentage: 0,
      totalGradePoints: null,
      averageGradePoint: null,
      gpa: null,
      creditsAttempted: 0,
      creditsEarned: 0,
      isIncomplete: true,
      classification: null,
      remark: null,
      passMark: rules.passMark,
      subjectsIncluded: 0,
      subjectsIncomplete: 0,
      mode: rules.mode,
    };
  }

  const creditsFor = (subject: OverallSubjectInput) => {
    const credits = Number(subject.credits);
    if (Number.isFinite(credits) && credits > 0) return credits;
    return rules.gpa.defaultCredits;
  };

  const percentageWeight = (subject: OverallSubjectInput) =>
    rules.overallWeighting === 'CREDIT_WEIGHTED' ? creditsFor(subject) : 1;

  let totalScore = 0;
  let weightedPercentage = 0;
  let percentageWeightTotal = 0;
  for (const subject of subjects) {
    const pct = Number.isFinite(Number(subject.percentage)) ? Number(subject.percentage) : 0;
    totalScore += pct;
    const weight = percentageWeight(subject);
    weightedPercentage += pct * weight;
    percentageWeightTotal += weight;
  }
  const averagePercentage = roundTo(
    percentageWeightTotal > 0 ? weightedPercentage / percentageWeightTotal : 0,
    rules.rounding.percentageDecimals,
  );

  const creditsAttempted = subjects.reduce((sum, subject) => sum + creditsFor(subject), 0);
  let creditsEarned = 0;
  for (const subject of subjects) {
    if (subject.isIncomplete) continue;
    const passed =
      subject.percentage >= rules.passMark ||
      (Number(subject.gradePoint) > 0 && subject.percentage >= 0);
    if (passed) creditsEarned += creditsFor(subject);
  }

  const policyGpa = rules.gpa.enabled;
  const eligible = subjects.filter(
    (subject) =>
      subject.gpaEligible !== false &&
      !subject.isIncomplete &&
      subject.gradePoint !== null &&
      subject.gradePoint !== undefined &&
      Number.isFinite(Number(subject.gradePoint)),
  );

  let gpa: number | null = null;
  let totalGradePoints: number | null = null;
  let averageGradePoint: number | null = null;

  if (rules.mode === 'legacy') {
    const points = subjects.reduce(
      (sum, subject) =>
        sum +
        (subject.gradePoint !== null &&
        subject.gradePoint !== undefined &&
        Number.isFinite(Number(subject.gradePoint))
          ? Number(subject.gradePoint)
          : 0),
      0,
    );
    totalGradePoints = points;
    averageGradePoint = points / subjects.length;
    gpa = averageGradePoint;
  } else if (policyGpa) {
    if (eligible.length > 0) {
      let numerator = 0;
      let denominator = 0;
      for (const subject of eligible) {
        const weight = rules.gpa.useCredits ? creditsFor(subject) : 1;
        numerator += Number(subject.gradePoint) * weight;
        denominator += weight;
      }
      gpa =
        denominator > 0
          ? roundTo(numerator / denominator, rules.rounding.gradePointDecimals)
          : null;
      totalGradePoints = roundTo(numerator, rules.rounding.gradePointDecimals);
      averageGradePoint = gpa;
    }
  }

  const isIncomplete = subjectsIncomplete > 0;
  const classification = isIncomplete
    ? null
    : classificationFor(rules, averagePercentage, gpa);

  const passMark = rules.passMark;
  const remark = isIncomplete
    ? 'Incomplete subject results'
    : averagePercentage >= passMark
      ? classification || 'Pass'
      : 'Fail';

  return {
    totalScore: roundTo(totalScore, rules.rounding.percentageDecimals),
    averagePercentage,
    totalGradePoints,
    averageGradePoint,
    gpa,
    creditsAttempted: roundTo(creditsAttempted, 4),
    creditsEarned: roundTo(creditsEarned, 4),
    isIncomplete,
    classification,
    remark,
    passMark,
    subjectsIncluded: subjects.length,
    subjectsIncomplete,
    mode: rules.mode,
  };
}

/**
 * Cumulative GPA across periods. Each prior period contributes its GPA weighted
 * by credits attempted when credit-weighting is enabled; legacy rows without
 * credits are weighted equally.
 */
export function calculateCgpa(input: {
  periods: Array<{ gpa: number | null; creditsAttempted?: number | null; isIncomplete?: boolean }>;
  useCredits?: boolean;
  decimals?: number;
}): number | null {
  const useCredits = input.useCredits !== false;
  const decimals = clampDecimals(input.decimals, 2);
  const valid = (input.periods || []).filter(
    (period) =>
      !period.isIncomplete &&
      period.gpa !== null &&
      period.gpa !== undefined &&
      Number.isFinite(Number(period.gpa)),
  );
  if (!valid.length) return null;
  let numerator = 0;
  let denominator = 0;
  for (const period of valid) {
    const credits = Number(period.creditsAttempted);
    const weight = useCredits && Number.isFinite(credits) && credits > 0 ? credits : 1;
    numerator += Number(period.gpa) * weight;
    denominator += weight;
  }
  return denominator > 0 ? roundTo(numerator / denominator, decimals) : null;
}

export { roundTo };
