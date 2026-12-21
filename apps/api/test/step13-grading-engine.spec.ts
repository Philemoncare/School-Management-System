import { BadRequestException } from '@nestjs/common';
import { GradingService } from '../src/grading/grading.service';
import {
  GHANAIAN_GRADING_PRESETS,
  defaultPresetCodesForSchool,
  getPresetDefinition,
  normalisePresetBands,
  structureComponentsFromPreset,
} from '../src/grading/grading-presets';
import {
  calculateCgpa,
  calculateOverall,
  calculateSubject,
} from '../src/common/utils/grading-engine';
import { resolveGradingPolicy } from '../src/common/utils/grading';

function preset(code: string) {
  const definition = getPresetDefinition(code);
  if (!definition) throw new Error(`Preset ${code} missing`);
  return definition;
}

describe('Step 13 grading engine - worked calculations', () => {
  it('maps each school type to appropriate Ghanaian defaults', () => {
    expect(defaultPresetCodesForSchool('Basic School (Primary & JHS)', 'Basic School')).toEqual([
      'GH-PRIMARY',
      'GH-JHS',
    ]);
    expect(defaultPresetCodesForSchool('Primary School Only', 'Basic School')).toEqual(['GH-PRIMARY']);
    expect(defaultPresetCodesForSchool('Junior High School (JHS)', 'Basic School')).toEqual(['GH-JHS']);
    expect(defaultPresetCodesForSchool('Senior High School (SHS)', 'Secondary School')).toEqual([
      'GH-SHS-WASSCE',
    ]);
    expect(defaultPresetCodesForSchool('TVET / Technical & Vocational', 'Tertiary / Vocational')).toEqual([
      'GH-TVET-NVTI',
    ]);
    expect(defaultPresetCodesForSchool('Nursery / Preschool / Kindergarten', 'Pre-School / Kindergarten')).toEqual([
      'GH-PRIMARY',
    ]);
    expect(defaultPresetCodesForSchool('International / Private School', 'Basic School')).toEqual([
      'GH-PRIMARY',
      'GH-JHS',
    ]);
  });

  it('normalises every Ghanaian preset bands to cover 0-100 with no gaps or overlaps', () => {
    expect(GHANAIAN_GRADING_PRESETS.length).toBeGreaterThanOrEqual(6);
    for (const definition of GHANAIAN_GRADING_PRESETS) {
      const bands = normalisePresetBands(definition.gradeBands);
      const ascending = [...bands].sort((a, b) => a.minimumPercentage - b.minimumPercentage);
      expect(ascending[0].minimumPercentage).toBe(0);
      expect(ascending[ascending.length - 1].maximumPercentage).toBe(100);
      for (let i = 1; i < ascending.length; i += 1) {
        const previous = ascending[i - 1];
        const current = ascending[i];
        expect(current.minimumPercentage).toBeGreaterThan(previous.maximumPercentage);
        // Ranges are closed with fractional gap-free boundaries.
        expect(Math.round((current.minimumPercentage - previous.maximumPercentage) * 100) / 100).toBe(
          0.01,
        );
      }
      for (const band of ascending) {
        expect(band.minimumPercentage).toBeGreaterThanOrEqual(0);
        expect(band.maximumPercentage).toBeLessThanOrEqual(100);
        expect(Number.isFinite(band.gradePoint)).toBe(true);
      }
    }
  });

  it('rejects overlapping, gapped, duplicate and invalid-point bands', () => {
    const service = new GradingService({} as any, {} as any);
    const valid = [
      { grade: 'A', minimumPercentage: 80, maximumPercentage: 100, gradePoint: 4 },
      { grade: 'B', minimumPercentage: 60, maximumPercentage: 79.99, gradePoint: 3 },
      { grade: 'F', minimumPercentage: 0, maximumPercentage: 59.99, gradePoint: 0 },
    ];
    expect(() => service.validateBands(valid)).not.toThrow();
    expect(() =>
      service.validateBands([
        { grade: 'A', minimumPercentage: 70, maximumPercentage: 100, gradePoint: 4 },
        { grade: 'B', minimumPercentage: 60, maximumPercentage: 79, gradePoint: 3 },
        { grade: 'F', minimumPercentage: 0, maximumPercentage: 59.99, gradePoint: 0 },
      ]),
    ).toThrow(/overlap/i);
    expect(() =>
      service.validateBands([
        { grade: 'A', minimumPercentage: 70, maximumPercentage: 100, gradePoint: 4 },
        { grade: 'F', minimumPercentage: 0, maximumPercentage: 59, gradePoint: 0 },
      ]),
    ).toThrow(/gap/i);
    expect(() =>
      service.validateBands([
        { grade: 'A', minimumPercentage: 80, maximumPercentage: 100, gradePoint: 4 },
        { grade: 'a', minimumPercentage: 0, maximumPercentage: 79.99, gradePoint: 0 },
      ]),
    ).toThrow(/more than once/i);
    expect(() =>
      service.validateBands([
        { grade: 'A', minimumPercentage: 80, maximumPercentage: 100, gradePoint: 99 },
        { grade: 'F', minimumPercentage: 0, maximumPercentage: 79.99, gradePoint: 0 },
      ]),
    ).toThrow(/invalid grade point/i);
  });

  it('calculates weighted CA + exam subject result (GH-JHS)', () => {
    // Continuous: Quiz 8/10 = 80% and Assignment 18/20 = 90% => 85%
    // Examination: 55/100 = 55%
    // Subject = 85 * 40% + 55 * 60% = 34 + 33 = 67%
    const jhs = preset('GH-JHS');
    const result = calculateSubject({
      assessments: [
        {
          id: 'quiz',
          name: 'Class Quiz',
          category: 'QUIZ',
          weight: 1,
          score: { rawScore: 8, maximumScore: 10, status: 'SUBMITTED' },
        },
        {
          id: 'assignment',
          name: 'Assignment 1',
          category: 'ASSIGNMENT',
          weight: 1,
          score: { rawScore: 18, maximumScore: 20, status: 'SUBMITTED' },
        },
        {
          id: 'exam',
          name: 'End of Term Exam',
          category: 'FINAL_EXAM',
          weight: 1,
          score: { rawScore: 55, maximumScore: 100, status: 'SUBMITTED' },
        },
      ],
      bands: jhs.gradeBands,
      rules: jhs.calculationRules,
      hasPolicy: true,
    });

    expect(result.isIncomplete).toBe(false);
    expect(result.percentage).toBe(67);
    expect(result.weightedScore).toBe(67);
    expect(result.breakdown.continuousScore).toBe(85);
    expect(result.breakdown.examScore).toBe(55);
    expect(result.grade).toBe('4');
    expect(result.gradePoint).toBe(6);
    expect(result.remark).toBe('Credit');
    expect(result.classification).toBe('Merit');
    expect(result.isPass).toBe(true);
  });

  it('applies component weights exactly once without double weighting', () => {
    // Class test components: 8/10 (80%, weight 1) and 27/30 (90%, weight 2)
    // => (80*1 + 90*2) / 3 = 86.6667%
    // Continuous category weight 40, exam 60:
    // 86.6667 * 0.4 + 60 * 0.6 = 70.6667% => 70.67%, GH-JHS grade 3 (GP 7).
    const jhs = preset('GH-JHS');
    const result = calculateSubject({
      assessments: [
        {
          id: 'test',
          name: 'Class Test',
          category: 'CLASS_TEST',
          weight: 1,
          components: [
            { id: 'c1', code: 'A', name: 'Section A', maximumScore: 10, weight: 1, sequence: 0 },
            { id: 'c2', code: 'B', name: 'Section B', maximumScore: 30, weight: 2, sequence: 1 },
          ],
          score: {
            components: [
              { componentId: 'c1', rawScore: 8, maximumScore: 10, status: 'SUBMITTED' },
              { componentId: 'c2', rawScore: 27, maximumScore: 30, status: 'SUBMITTED' },
            ],
          },
        },
        {
          id: 'exam',
          name: 'Final Exam',
          category: 'FINAL_EXAM',
          weight: 1,
          score: { rawScore: 60, maximumScore: 100, status: 'SUBMITTED' },
        },
      ],
      bands: jhs.gradeBands,
      rules: jhs.calculationRules,
      hasPolicy: true,
    });

    expect(result.isIncomplete).toBe(false);
    expect(result.percentage).toBe(70.67);
    expect(result.breakdown.continuousScore).toBe(86.67);
    expect(result.breakdown.examScore).toBe(60);
    expect(result.grade).toBe('3');
    expect(result.gradePoint).toBe(7);
  });

  it('never treats a missing required category as zero; flags the result incomplete', () => {
    const jhs = preset('GH-JHS');
    const result = calculateSubject({
      assessments: [
        {
          id: 'quiz',
          name: 'Quiz',
          category: 'QUIZ',
          weight: 1,
          score: { rawScore: 16, maximumScore: 20, status: 'SUBMITTED' },
        },
      ],
      bands: jhs.gradeBands,
      rules: jhs.calculationRules,
      hasPolicy: true,
    });

    expect(result.isIncomplete).toBe(true);
    expect(result.grade).toBe('INCOMPLETE');
    expect(result.gradePoint).toBeNull();
    expect(result.missingComponents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ componentKey: 'exam', reason: 'NO_ASSESSMENT_FOR_REQUIRED_COMPONENT' }),
      ]),
    );
    const exam = result.components.find((entry) => entry.key === 'exam');
    expect(exam?.state).toBe('MISSING');
    expect(exam?.score).toBeNull();
  });

  it('follows the configured absent policy (INCOMPLETE vs TREAT_AS_ZERO)', () => {
    const jhs = preset('GH-JHS');
    const assessments = [
      {
        id: 'quiz',
        name: 'Quiz',
        category: 'QUIZ',
        weight: 1,
        score: { rawScore: 16, maximumScore: 20, status: 'SUBMITTED' },
      },
      {
        id: 'exam',
        name: 'Final Exam',
        category: 'FINAL_EXAM',
        weight: 1,
        score: { status: 'ABSENT' },
      },
    ];
    const incomplete = calculateSubject({
      assessments,
      bands: jhs.gradeBands,
      rules: { ...jhs.calculationRules, absentPolicy: 'INCOMPLETE' },
      hasPolicy: true,
    });
    expect(incomplete.isIncomplete).toBe(true);
    expect(incomplete.missingComponents[0]).toMatchObject({
      assessmentId: 'exam',
      reason: 'ABSENT_MISSING',
    });

    const zeroed = calculateSubject({
      assessments,
      bands: jhs.gradeBands,
      rules: { ...jhs.calculationRules, absentPolicy: 'TREAT_AS_ZERO' },
      hasPolicy: true,
    });
    // CA 80% * 40% + Exam 0% * 60% = 32%
    expect(zeroed.isIncomplete).toBe(false);
    expect(zeroed.percentage).toBe(32);
    expect(zeroed.grade).toBe('9');
    expect(zeroed.gradePoint).toBe(1);
    expect(zeroed.isPass).toBe(false);
  });

  it('keeps legacy unweighted averaging when no policy is configured', () => {
    const result = calculateSubject({
      assessments: [
        { id: 'a1', name: 'Test 1', category: 'QUIZ', weight: 3, score: { rawScore: 80, maximumScore: 100, status: 'SUBMITTED' } },
        { id: 'a2', name: 'Test 2', category: 'QUIZ', weight: 1, score: { rawScore: 76, maximumScore: 100, status: 'SUBMITTED' } },
      ],
      bands: [],
      rules: null,
      hasPolicy: false,
    });
    expect(result.mode).toBe('legacy');
    expect(result.percentage).toBe(78);
  });

  it('calculates credit-weighted GPA and GPA-based classification (GH Tertiary)', () => {
    // Credits: 3 @ 4.0, 4 @ 3.0, 2 @ 2.0 => (12 + 12 + 4) / 9 = 3.111... => 3.11
    // Average percentage simple: (80 + 72 + 62) / 3 = 71.33%
    const tertiary = preset('GH-TERTIARY-4POINT');
    const result = calculateOverall({
      subjects: [
        { subjectId: 's1', percentage: 80, gradePoint: 4.0, credits: 3, status: 'PUBLISHED' },
        { subjectId: 's2', percentage: 72, gradePoint: 3.0, credits: 4, status: 'PUBLISHED' },
        { subjectId: 's3', percentage: 62, gradePoint: 2.0, credits: 2, status: 'PUBLISHED' },
      ],
      rules: tertiary.calculationRules,
      hasPolicy: true,
    });

    expect(result.gpa).toBe(3.11);
    expect(result.averageGradePoint).toBe(3.11);
    expect(result.totalGradePoints).toBe(28);
    expect(result.creditsAttempted).toBe(9);
    expect(result.creditsEarned).toBe(9);
    expect(result.averagePercentage).toBe(71.33);
    expect(result.totalScore).toBe(214);
    expect(result.classification).toBe('Second Class (Upper Division)');
    expect(result.isIncomplete).toBe(false);
  });

  it('excludes incomplete subjects from GPA/classification and flags overall incomplete', () => {
    const tertiary = preset('GH-TERTIARY-4POINT');
    const result = calculateOverall({
      subjects: [
        { subjectId: 's1', percentage: 82, gradePoint: 4.0, credits: 3, status: 'PUBLISHED' },
        { subjectId: 's2', percentage: 40, gradePoint: null, credits: 3, status: 'PUBLISHED', isIncomplete: true },
      ],
      rules: tertiary.calculationRules,
      hasPolicy: true,
    });
    expect(result.isIncomplete).toBe(true);
    expect(result.gpa).toBe(4);
    expect(result.classification).toBeNull();
    expect(result.remark).toBe('Incomplete subject results');
    expect(result.subjectsIncomplete).toBe(1);
    expect(result.creditsEarned).toBe(3);
  });

  it('calculates CGPA across credit-weighted periods and skips incomplete periods', () => {
    // Period 1: GPA 3.0 over 12 credits => 36
    // Period 2: GPA 3.6 over 15 credits => 54
    // Incomplete period ignored: (36 + 54) / 27 = 3.333... => 3.33
    expect(
      calculateCgpa({
        periods: [
          { gpa: 3.0, creditsAttempted: 12, isIncomplete: false },
          { gpa: 3.6, creditsAttempted: 15, isIncomplete: false },
          { gpa: 3.9, creditsAttempted: 30, isIncomplete: true },
        ],
        useCredits: true,
        decimals: 2,
      }),
    ).toBe(3.33);
    expect(
      calculateCgpa({
        periods: [
          { gpa: 3.0, creditsAttempted: 12 },
          { gpa: 3.6, creditsAttempted: 15 },
        ],
        useCredits: false,
        decimals: 2,
      }),
    ).toBe(3.3);
  });

  it('resolves policies by education level for the same school', async () => {
    const shsBands = normalisePresetBands(preset('GH-SHS-WASSCE').gradeBands).map((band) => ({
      ...band,
      id: `shs-${band.grade}`,
    }));
    const jhsBands = normalisePresetBands(preset('GH-JHS').gradeBands).map((band) => ({
      ...band,
      id: `jhs-${band.grade}`,
    }));
    const policies = [
      {
        id: 'policy-jhs',
        schoolId: 'school-1',
        name: 'JHS Policy',
        educationLevel: 'JHS',
        isDefault: true,
        status: true,
        calculationRules: preset('GH-JHS').calculationRules,
        scales: [
          {
            id: 'scale-jhs',
            name: 'JHS Scale',
            code: 'JHS',
            status: true,
            isDefault: true,
            gradeBands: jhsBands,
          },
        ],
      },
      {
        id: 'policy-shs',
        schoolId: 'school-1',
        name: 'SHS Policy',
        educationLevel: 'SHS',
        isDefault: true,
        status: true,
        calculationRules: preset('GH-SHS-WASSCE').calculationRules,
        scales: [
          {
            id: 'scale-shs',
            name: 'SHS Scale',
            code: 'SHS',
            status: true,
            isDefault: true,
            gradeBands: shsBands,
          },
        ],
      },
    ];
    const prisma: any = {
      gradingPolicy: { findMany: jest.fn().mockResolvedValue(policies) },
      gradingScale: { findMany: jest.fn().mockResolvedValue([]) },
    };

    const jhs = await resolveGradingPolicy(prisma, 'school-1', {
      className: 'JHS 2',
      classCode: 'JHS2',
      classLevel: 8,
    });
    expect(jhs.policyId).toBe('policy-jhs');
    expect(jhs.scaleId).toBe('scale-jhs');
    expect(jhs.bands.length).toBe(9);

    const shs = await resolveGradingPolicy(prisma, 'school-1', {
      className: 'SHS 1',
      classCode: 'SHS1',
      classLevel: 10,
    });
    expect(shs.policyId).toBe('policy-shs');
    expect(shs.scaleId).toBe('scale-shs');
    // SHS WASSCE bands include A1..F9
    expect(shs.bands.map((band) => band.grade)).toEqual(
      expect.arrayContaining(['A1', 'B2', 'C4', 'D7', 'F9']),
    );
  });

  it('derives default assessment structure components from a preset without double weighting', () => {
    const shs = preset('GH-SHS-WASSCE');
    const components: any[] = structureComponentsFromPreset(shs);
    expect(components.map((component) => component.key)).toEqual(['continuous', 'exam']);
    expect(components.reduce((sum, component) => sum + component.weight, 0)).toBe(100);
    const seen = new Set<string>();
    for (const component of components) {
      for (const category of component.categories) {
        expect(seen.has(category)).toBe(false);
        seen.add(category);
      }
    }
  });

  it('validates structure components and category double-weighting', () => {
    const raw = preset('GH-SHS-WASSCE').calculationRules;
    const duplicated = {
      ...raw,
      categories: [
        { key: 'ca', label: 'CA', weight: 30, categories: ['QUIZ', 'ASSIGNMENT'], required: true },
        { key: 'exam', label: 'Exam', weight: 70, categories: ['QUIZ', 'FINAL_EXAM'], required: true },
      ],
    };
    // validateCalculationRules is a method on the service; invoke directly.
    const service = new GradingService({} as any, {} as any);
    expect(() => service.validateCalculationRules(duplicated)).toThrow(/double weighted/i);
    expect(() => service.validateCalculationRules(raw)).not.toThrow();
    expect(() => service.validateCalculationRules({ ...raw, passMark: 150 })).toThrow(
      BadRequestException,
    );
  });
});
