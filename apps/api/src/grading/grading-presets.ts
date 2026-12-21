/**
 * Platform Ghanaian grading presets.
 *
 * Each preset carries grade bands (with default grade points, pass/fail flags
 * and classification hints) and default calculation rules. Presets are copied
 * into a school's own GradingPolicy / GradingScale / GradeBand rows when a
 * school applies them (or when a new school is registered), so later platform
 * preset edits never rewrite an existing school's configuration or historical
 * results.
 */

export interface PresetBand {
  minimumPercentage: number;
  maximumPercentage: number;
  grade: string;
  gradePoint: number;
  remark: string;
  description: string;
  isPass: boolean;
  classification: string;
  sequence: number;
}

export interface PresetCategory {
  key: string;
  label: string;
  weight: number;
  categories: string[];
  required: boolean;
}

export interface PresetCalculationRules {
  version: number;
  passMark: number;
  categories: PresetCategory[];
  requireAllCategories: boolean;
  missingPolicy: 'INCOMPLETE' | 'TREAT_AS_ZERO' | 'EXCLUDE';
  absentPolicy: 'INCOMPLETE' | 'TREAT_AS_ZERO' | 'EXCLUDE';
  exemptPolicy: 'INCOMPLETE' | 'EXCLUDE' | 'TREAT_AS_ZERO';
  excusedPolicy: 'INCOMPLETE' | 'TREAT_AS_ZERO' | 'EXCLUDE';
  assessmentWeighting: 'WEIGHTED_AVERAGE' | 'TOTAL_PERCENTAGE_AVERAGE';
  overallWeighting: 'SIMPLE_AVERAGE' | 'CREDIT_WEIGHTED';
  rounding: { percentageDecimals: number; gradePointDecimals: number };
  gpa: {
    enabled: boolean;
    useCredits: boolean;
    defaultCredits: number;
    basis: 'PERCENTAGE' | 'GPA';
    classification: Array<{ label: string; minPercentage?: number; minGpa?: number }>;
  };
  allowSupplementary: boolean;
  allowCorrectionWorkflow: boolean;
  classificationBasis: 'PERCENTAGE' | 'GPA';
  classificationThresholds: Array<{ label: string; minPercentage?: number; minGpa?: number }>;
}

export interface GradingPresetDefinition {
  code: string;
  name: string;
  educationLevel: 'PRIMARY' | 'JHS' | 'SHS' | 'TVET' | 'TERTIARY';
  framework: string;
  country: string;
  description: string;
  gradeBands: PresetBand[];
  calculationRules: PresetCalculationRules;
}

const CONTINUOUS_CATEGORIES = [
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

const EXAM_CATEGORIES = ['FINAL_EXAM', 'MOCK'];

function band(
  minimumPercentage: number,
  maximumPercentage: number,
  grade: string,
  gradePoint: number,
  remark: string,
  isPass: boolean,
  classification: string,
  sequence: number,
  description = '',
): PresetBand {
  return {
    minimumPercentage,
    maximumPercentage,
    grade,
    gradePoint,
    remark,
    description,
    isPass,
    classification,
    sequence,
  };
}

const PERCENTAGE_CLASSIFICATION = [
  { label: 'Distinction', minPercentage: 80 },
  { label: 'Merit', minPercentage: 70 },
  { label: 'Credit', minPercentage: 60 },
  { label: 'Pass', minPercentage: 50 },
  { label: 'Fail', minPercentage: 0 },
];

function rules(options: {
  continuousWeight: number;
  gpaEnabled: boolean;
  classificationBasis: 'PERCENTAGE' | 'GPA';
  classification?: Array<{ label: string; minPercentage?: number; minGpa?: number }>;
}): PresetCalculationRules {
  const examWeight = 100 - options.continuousWeight;
  const classification = options.classification ?? PERCENTAGE_CLASSIFICATION;
  return {
    version: 1,
    passMark: 50,
    categories: [
      {
        key: 'continuous',
        label: 'Continuous Assessment',
        weight: options.continuousWeight,
        categories: CONTINUOUS_CATEGORIES,
        required: true,
      },
      {
        key: 'exam',
        label: 'Examination',
        weight: examWeight,
        categories: EXAM_CATEGORIES,
        required: true,
      },
    ],
    requireAllCategories: true,
    missingPolicy: 'INCOMPLETE',
    absentPolicy: 'INCOMPLETE',
    exemptPolicy: 'EXCLUDE',
    excusedPolicy: 'INCOMPLETE',
    assessmentWeighting: 'WEIGHTED_AVERAGE',
    overallWeighting: 'SIMPLE_AVERAGE',
    rounding: { percentageDecimals: 2, gradePointDecimals: 2 },
    gpa: {
      enabled: options.gpaEnabled,
      useCredits: true,
      defaultCredits: 1,
      basis: options.classificationBasis,
      classification,
    },
    allowSupplementary: true,
    allowCorrectionWorkflow: true,
    classificationBasis: options.classificationBasis,
    classificationThresholds: classification,
  };
}

export const GHANAIAN_GRADING_PRESETS: GradingPresetDefinition[] = [
  {
    code: 'GH-PRIMARY',
    name: 'Ghana Primary (Basic 1-6)',
    educationLevel: 'PRIMARY',
    framework: 'GH-BASIC-PRIMARY',
    country: 'GH',
    description:
      'Primary school criterion-referenced letter scale. 40% continuous assessment / 60% examination. GPA is disabled at primary level.',
    gradeBands: [
      band(80, 100, 'A', 4, 'Excellent', true, 'Distinction', 0, 'Exceeds expectations'),
      band(70, 79, 'B', 3, 'Very Good', true, 'Merit', 1, 'Meets expectations'),
      band(60, 69, 'C', 2, 'Good', true, 'Credit', 2, 'Approaching expectations'),
      band(50, 59, 'D', 1, 'Pass', true, 'Pass', 3, 'Developing'),
      band(0, 49, 'E', 0, 'Needs Improvement', false, 'Fail', 4, 'Below expectations'),
    ],
    calculationRules: rules({ continuousWeight: 40, gpaEnabled: false, classificationBasis: 'PERCENTAGE' }),
  },
  {
    code: 'GH-JHS',
    name: 'Ghana Junior High School (Basic 7-9)',
    educationLevel: 'JHS',
    framework: 'GH-BECE-STANDARDS',
    country: 'GH',
    description:
      'JHS standards-based nine-band scale. 40% continuous assessment / 60% examination. No GPA; classification uses average percentage.',
    gradeBands: [
      band(80, 100, '1', 9, 'Excellent', true, 'Distinction', 0, 'Highest proficiency'),
      band(75, 79, '2', 8, 'Very Good', true, 'Distinction', 1, 'High proficiency'),
      band(70, 74, '3', 7, 'Good', true, 'Merit', 2, 'Proficient'),
      band(65, 69, '4', 6, 'Credit', true, 'Merit', 3, 'Proficient'),
      band(60, 64, '5', 5, 'Credit', true, 'Credit', 4, 'Approaching proficiency'),
      band(55, 59, '6', 4, 'Pass', true, 'Credit', 5, 'Approaching proficiency'),
      band(50, 54, '7', 3, 'Pass', true, 'Pass', 6, 'Developing'),
      band(45, 49, '8', 2, 'Weak', false, 'Fail', 7, 'Below proficiency'),
      band(0, 44, '9', 1, 'Fail', false, 'Fail', 8, 'Below proficiency'),
    ],
    calculationRules: rules({ continuousWeight: 40, gpaEnabled: false, classificationBasis: 'PERCENTAGE' }),
  },
  {
    code: 'GH-SHS-WASSCE',
    name: 'Ghana SHS - WASSCE',
    educationLevel: 'SHS',
    framework: 'GH-WASSCE',
    country: 'GH',
    description:
      'WAEC/WASSCE A1-F9 grade letters with 4.0 grade points. 30% continuous assessment / 70% examination. Pass mark 50 (A1-D7).',
    gradeBands: [
      band(80, 100, 'A1', 4.0, 'Excellent', true, 'Distinction', 0, 'Highest'),
      band(75, 79, 'B2', 3.7, 'Very Good', true, 'Distinction', 1, 'Very good'),
      band(70, 74, 'B3', 3.4, 'Good', true, 'Merit', 2, 'Good'),
      band(65, 69, 'C4', 3.1, 'Credit', true, 'Merit', 3, 'Credit'),
      band(60, 64, 'C5', 2.8, 'Credit', true, 'Credit', 4, 'Credit'),
      band(55, 59, 'C6', 2.5, 'Credit', true, 'Credit', 5, 'Credit'),
      band(50, 54, 'D7', 2.0, 'Pass', true, 'Pass', 6, 'Pass'),
      band(45, 49, 'E8', 1.5, 'Fail', false, 'Fail', 7, 'Weak pass'),
      band(0, 44, 'F9', 0.0, 'Fail', false, 'Fail', 8, 'Fail'),
    ],
    calculationRules: rules({ continuousWeight: 30, gpaEnabled: true, classificationBasis: 'PERCENTAGE' }),
  },
  {
    code: 'GH-SHS-NABTEX',
    name: 'Ghana SHS - Standards-Based (1-9)',
    educationLevel: 'SHS',
    framework: 'GH-SHS-STANDARDS',
    country: 'GH',
    description:
      'Nine-grade numeric SHS framework with 4.0 grade points. 30% continuous assessment / 70% examination. Pass mark 50 (grades 1-7).',
    gradeBands: [
      band(80, 100, '1', 4.0, 'Excellent', true, 'Distinction', 0, 'Highest proficiency'),
      band(75, 79, '2', 3.6, 'Very Good', true, 'Distinction', 1, 'Very good'),
      band(70, 74, '3', 3.2, 'Good', true, 'Merit', 2, 'Good'),
      band(65, 69, '4', 2.8, 'Credit', true, 'Merit', 3, 'Credit'),
      band(60, 64, '5', 2.4, 'Credit', true, 'Credit', 4, 'Credit'),
      band(55, 59, '6', 2.0, 'Credit', true, 'Credit', 5, 'Credit'),
      band(50, 54, '7', 1.6, 'Pass', true, 'Pass', 6, 'Pass'),
      band(45, 49, '8', 1.0, 'Weak', false, 'Fail', 7, 'Weak'),
      band(0, 44, '9', 0.0, 'Fail', false, 'Fail', 8, 'Fail'),
    ],
    calculationRules: rules({ continuousWeight: 30, gpaEnabled: true, classificationBasis: 'PERCENTAGE' }),
  },
  {
    code: 'GH-TVET-NVTI',
    name: 'Ghana TVET / NVTI',
    educationLevel: 'TVET',
    framework: 'GH-NVTI',
    country: 'GH',
    description:
      'Competency-based TVET scale (Distinction to Fail) with 4.0 grade points and credit-weighted GPA. 60% continuous assessment / 40% examination.',
    gradeBands: [
      band(80, 100, 'Distinction', 4.0, 'Distinction', true, 'Distinction', 0, 'Outstanding competence'),
      band(70, 79, 'Merit', 3.0, 'Merit', true, 'Merit', 1, 'Competent'),
      band(60, 69, 'Credit', 2.0, 'Credit', true, 'Credit', 2, 'Competent'),
      band(50, 59, 'Pass', 1.0, 'Pass', true, 'Pass', 3, 'Developing competence'),
      band(0, 49, 'Fail', 0.0, 'Fail', false, 'Fail', 4, 'Not yet competent'),
    ],
    calculationRules: rules({ continuousWeight: 60, gpaEnabled: true, classificationBasis: 'PERCENTAGE' }),
  },
  {
    code: 'GH-TERTIARY-4POINT',
    name: 'Ghana Tertiary - 4.0 GPA',
    educationLevel: 'TERTIARY',
    framework: 'GH-TERTIARY-4POINT',
    country: 'GH',
    description:
      'University / tertiary letter scale with credit-weighted GPA and CGPA. 40% continuous assessment / 60% examination. Class of degree classification uses CGPA.',
    gradeBands: [
      band(80, 100, 'A', 4.0, 'Excellent', true, 'First Class', 0, 'Excellent'),
      band(75, 79, 'B+', 3.5, 'Very Good', true, 'Second Class (Upper)', 1, 'Very good'),
      band(70, 74, 'B', 3.0, 'Good', true, 'Second Class (Upper)', 2, 'Good'),
      band(65, 69, 'C+', 2.5, 'Fair', true, 'Second Class (Lower)', 3, 'Fair'),
      band(60, 64, 'C', 2.0, 'Credit', true, 'Pass', 4, 'Credit'),
      band(55, 59, 'D+', 1.5, 'Pass', true, 'Pass', 5, 'Pass'),
      band(50, 54, 'D', 1.0, 'Weak Pass', true, 'Pass', 6, 'Weak pass'),
      band(45, 49, 'E', 0.5, 'Fail', false, 'Fail', 7, 'Marginal fail'),
      band(0, 44, 'F', 0.0, 'Fail', false, 'Fail', 8, 'Fail'),
    ],
    calculationRules: {
      ...rules({
        continuousWeight: 40,
        gpaEnabled: true,
        classificationBasis: 'GPA',
        classification: [
          { label: 'First Class', minGpa: 3.6 },
          { label: 'Second Class (Upper Division)', minGpa: 3.0 },
          { label: 'Second Class (Lower Division)', minGpa: 2.5 },
          { label: 'Pass', minGpa: 1.0 },
          { label: 'Fail', minGpa: 0 },
        ],
      }),
      overallWeighting: 'SIMPLE_AVERAGE',
    },
  },
];

export const DEFAULT_ASSESSMENT_STRUCTURE_COMPONENTS = [
  {
    key: 'coursework',
    name: 'Class Exercise / Quizzes',
    weight: 20,
    categories: ['QUIZ', 'CLASS_TEST', 'ORAL'],
    compulsory: true,
  },
  {
    key: 'assignment',
    name: 'Assignment / Project',
    weight: 20,
    categories: ['ASSIGNMENT', 'PROJECT', 'PRACTICAL', 'COURSEWORK'],
    compulsory: true,
  },
  {
    key: 'exam',
    name: 'End of Term Examination',
    weight: 60,
    categories: ['FINAL_EXAM', 'MOCK'],
    compulsory: true,
  },
];

export const GHANAIAN_PRESET_CODES = GHANAIAN_GRADING_PRESETS.map((preset) => preset.code);

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Presets are authored with human-friendly integer boundaries (e.g. 75-79 and
 * 80-100). Before they are copied into a school scale, close the fractional
 * gaps so every percentage from 0 to 100 belongs to exactly one band.
 */
export function normalisePresetBands(bands: PresetBand[]): PresetBand[] {
  const ordered = [...bands].sort((a, b) => b.minimumPercentage - a.minimumPercentage);
  return ordered.map((band, index) => {
    const upperNeighbour = index > 0 ? ordered[index - 1] : null;
    const maximumPercentage =
      index === 0 ? 100 : round2(upperNeighbour.minimumPercentage - 0.01);
    const minimumPercentage =
      index === ordered.length - 1 ? 0 : round2(band.minimumPercentage);
    return {
      ...band,
      minimumPercentage,
      maximumPercentage,
      sequence: index,
    };
  });
}

export function getPresetDefinition(code: string): GradingPresetDefinition | null {
  const found = GHANAIAN_GRADING_PRESETS.find(
    (preset) => preset.code.toUpperCase() === String(code || '').toUpperCase(),
  );
  if (!found) return null;
  return {
    ...found,
    gradeBands: normalisePresetBands(found.gradeBands),
    calculationRules: {
      ...found.calculationRules,
      categories: found.calculationRules.categories.map((category) => ({ ...category })),
      rounding: { ...found.calculationRules.rounding },
      gpa: { ...found.calculationRules.gpa, classification: found.calculationRules.gpa.classification.map((item) => ({ ...item })) },
      classificationThresholds: found.calculationRules.classificationThresholds.map((item) => ({ ...item })),
    },
  };
}

export function structureComponentsFromPreset(preset: GradingPresetDefinition) {
  return preset.calculationRules.categories.map((category, index) => ({
    key: category.key,
    name: category.label,
    weight: category.weight,
    categories: [...category.categories],
    compulsory: category.required !== false,
    sequence: index,
  }));
}

export function defaultPresetCodesForSchool(
  schoolType?: string | null,
  level?: string | null,
): string[] {
  const type = String(schoolType || '').toLowerCase();
  if (
    type.includes('primary school only') ||
    type.includes('nursery') ||
    type.includes('preschool') ||
    type.includes('pre-school') ||
    type.includes('kindergarten')
  ) {
    return ['GH-PRIMARY'];
  }
  if (type.includes('basic') || type.includes('international') || type.includes('private')) {
    return ['GH-PRIMARY', 'GH-JHS'];
  }
  if (type.includes('junior high') || /\bjhs\b/.test(type)) return ['GH-JHS'];
  if (type.includes('senior high') || /\bshs\b/.test(type)) return ['GH-SHS-WASSCE'];
  if (type.includes('tvet') || type.includes('technical') || type.includes('vocational')) {
    return ['GH-TVET-NVTI'];
  }
  if (type.includes('tertiary') || type.includes('university') || type.includes('college')) {
    return ['GH-TERTIARY-4POINT'];
  }
  return [defaultPresetCodeForSchoolLevel(level)];
}

export function defaultPresetCodeForSchoolLevel(level?: string | null): string {
  const value = String(level || '').toLowerCase();
  if (value.includes('tvet') || value.includes('technical') || value.includes('vocational')) {
    return 'GH-TVET-NVTI';
  }
  if (value.includes('tertiary') || value.includes('university') || value.includes('college')) {
    return 'GH-TERTIARY-4POINT';
  }
  if (value.includes('nursery') || value.includes('preschool') || value.includes('kindergarten')) {
    return 'GH-PRIMARY';
  }
  if (value.includes('primary school only') || value.includes('primary only')) {
    return 'GH-PRIMARY';
  }
  if (value.includes('basic')) {
    return 'GH-JHS';
  }
  if (value.includes('senior') || value.includes('shs')) {
    return 'GH-SHS-WASSCE';
  }
  if (value.includes('junior') || value.includes('jhs')) {
    return 'GH-JHS';
  }
  if (value.includes('primary')) {
    return 'GH-PRIMARY';
  }
  return 'GH-SHS-WASSCE';
}
