import { Injectable } from '@nestjs/common';
import { AiGatewayService } from '../gateway/ai-gateway.service';

/**
 * The eight academic AI capabilities, each mapped to its task route and
 * prompt key. Nothing here talks to a provider: every call funnels through
 * AiGatewayService (entitlements, quotas, ledger, audit) and structured
 * capabilities only return schema-validated data.
 */
export interface AiFeatureDescriptor {
  key: string;
  label: string;
  taskKey: string;
  promptKey: string;
  structured: boolean;
}

export const AI_FEATURES: Record<string, AiFeatureDescriptor> = {
  TEACHING_ASSISTANT: {
    key: 'teaching_assistant',
    label: 'Teaching Assistant',
    taskKey: 'assistant',
    promptKey: 'assistant.chat',
    structured: false,
  },
  DOCUMENT_ANALYSIS: {
    key: 'document_analysis',
    label: 'Document Analysis',
    taskKey: 'document.analyze',
    promptKey: 'document.analyze',
    structured: true,
  },
  CONTENT_EXTRACTION: {
    key: 'content_extraction',
    label: 'Educational Content Extraction',
    taskKey: 'content.extract',
    promptKey: 'content.extract',
    structured: true,
  },
  QUESTION_GENERATION: {
    key: 'question_generation',
    label: 'Question Generation',
    taskKey: 'question.generate',
    promptKey: 'question.generate',
    structured: true,
  },
  EXAMINATION_GENERATION: {
    key: 'examination_generation',
    label: 'Examination Generation',
    taskKey: 'exam.generate',
    promptKey: 'exam.generate',
    structured: true,
  },
  MARKING_SCHEME: {
    key: 'marking_scheme',
    label: 'Answer & Marking Scheme Generation',
    taskKey: 'marking.generate',
    promptKey: 'marking.generate',
    structured: true,
  },
  EXAMINATION_QUALITY: {
    key: 'examination_quality',
    label: 'Examination Quality Assessment',
    taskKey: 'exam.qc',
    promptKey: 'exam.qc',
    structured: true,
  },
  SUMMARISATION: {
    key: 'summarisation',
    label: 'Summarisation',
    taskKey: 'content.summarise',
    promptKey: 'content.summarise',
    structured: true,
  },
};

interface Actor {
  id: string;
  roles: string[];
}

export interface AiFeatureResult<T> {
  data: T;
  runId: string;
  model: string;
  provider: string;
  isMock: boolean;
  promptVersion: number;
  promptSource: 'db' | 'code';
  usage: { inputTokens: number; outputTokens: number; costMicros: number };
}

async function throughGateway<T>(
  gateway: AiGatewayService,
  feature: AiFeatureDescriptor,
  schoolId: string,
  actor: Actor,
  variables: Record<string, unknown>,
  contextNotes?: string,
): Promise<AiFeatureResult<T>> {
  const result = await gateway.invokeStructured<T>({
    schoolId,
    userId: actor.id,
    roles: actor.roles,
    taskKey: feature.taskKey,
    promptKey: feature.promptKey,
    variables,
    contextNotes,
    runKind: `feature:${feature.key}`,
  });
  return {
    data: result.data as T,
    runId: result.runId,
    model: result.model,
    provider: result.providerLabel,
    isMock: result.isMock,
    promptVersion: result.promptVersion,
    promptSource: result.promptSource,
    usage: result.usage,
  };
}

export interface DocumentAnalysisResult {
  documentType: string;
  title: string;
  subject?: string;
  gradeLevel?: string;
  keyPoints: string[];
  entities?: Array<{ name: string; kind: string }>;
  warnings?: string;
}

export interface ExtractedContent {
  items: Array<{ kind: string; text: string; topic?: string }>;
  coverageNote?: string;
}

export interface GeneratedQuestion {
  stem: string;
  type: string;
  options?: string[];
  correctIndex?: number;
  answer?: string;
  explanation?: string;
  difficulty: string;
  bloomLevel: string;
  marks: number;
  curriculumLink?: string;
}

export interface GeneratedExamPaper {
  title: string;
  instructions?: string;
  durationMinutes?: number;
  totalMarks?: number;
  sections: Array<{ name: string; instructions?: string; questions: GeneratedQuestion[] }>;
}

export interface MarkingScheme {
  items: Array<{
    questionRef: string;
    questionMarks: number;
    modelAnswer?: string;
    points: Array<{ point: string; marks: number }>;
    alternatives?: string;
  }>;
  totalMarksCheck?: string;
}

export interface ExamQualityReport {
  verdict: 'APPROVE' | 'REVISE' | 'REJECT';
  scores: { curriculumAlignment: number; difficultyBalance: number; clarity: number; coverage: number };
  issues: Array<{ severity: string; description: string; location?: string; suggestion?: string }>;
  summary?: string;
}

export interface SummaryResult {
  summary: string;
  keyPoints?: string[];
  glossary?: Array<{ term: string; definition: string }>;
}

/** Document analysis over extracted text. File parsing feeds this later; it never happens here. */
@Injectable()
export class DocumentAnalysisService {
  constructor(private readonly gateway: AiGatewayService) {}

  analyzeText(
    schoolId: string,
    actor: Actor,
    params: { fileName?: string; text: string; contextNotes?: string },
  ): Promise<AiFeatureResult<DocumentAnalysisResult>> {
    return throughGateway<DocumentAnalysisResult>(this.gateway, AI_FEATURES.DOCUMENT_ANALYSIS, schoolId, actor, {
      fileName: params.fileName || 'document',
      text: params.text,
    }, params.contextNotes);
  }
}

@Injectable()
export class ContentExtractionService {
  constructor(private readonly gateway: AiGatewayService) {}

  extract(
    schoolId: string,
    actor: Actor,
    params: { text: string; contextNotes?: string },
  ): Promise<AiFeatureResult<ExtractedContent>> {
    return throughGateway<ExtractedContent>(this.gateway, AI_FEATURES.CONTENT_EXTRACTION, schoolId, actor, {
      text: params.text,
    }, params.contextNotes);
  }
}

@Injectable()
export class QuestionGenerationService {
  constructor(private readonly gateway: AiGatewayService) {}

  generate(
    schoolId: string,
    actor: Actor,
    params: {
      subject: string;
      gradeLevel: string;
      examType?: string;
      questionTypes?: string;
      difficultyMix?: string;
      bloomMix?: string;
      instruction?: string;
      content: string;
    },
  ): Promise<AiFeatureResult<{ questions: GeneratedQuestion[]; mixReport?: string }>> {
    return throughGateway(this.gateway, AI_FEATURES.QUESTION_GENERATION, schoolId, actor, params as Record<string, unknown>);
  }
}

@Injectable()
export class ExaminationGenerationService {
  constructor(private readonly gateway: AiGatewayService) {}

  generate(
    schoolId: string,
    actor: Actor,
    params: {
      schoolName?: string;
      subject: string;
      gradeLevel: string;
      term?: string;
      durationMinutes?: number | string;
      totalMarks?: number | string;
      sections?: string;
      content: string;
      contextNotes?: string;
    },
  ): Promise<AiFeatureResult<GeneratedExamPaper>> {
    return throughGateway<GeneratedExamPaper>(this.gateway, AI_FEATURES.EXAMINATION_GENERATION, schoolId, actor, {
      ...params,
    }, params.contextNotes);
  }
}

@Injectable()
export class MarkingSchemeService {
  constructor(private readonly gateway: AiGatewayService) {}

  generate(
    schoolId: string,
    actor: Actor,
    params: { subject?: string; paperTitle?: string; paper: string },
  ): Promise<AiFeatureResult<MarkingScheme>> {
    return throughGateway<MarkingScheme>(this.gateway, AI_FEATURES.MARKING_SCHEME, schoolId, actor, params);
  }
}

@Injectable()
export class ExaminationQualityService {
  constructor(private readonly gateway: AiGatewayService) {}

  review(
    schoolId: string,
    actor: Actor,
    params: {
      subject?: string;
      gradeLevel?: string;
      totalMarks?: number | string;
      coverageNotes?: string;
      paper: string;
    },
  ): Promise<AiFeatureResult<ExamQualityReport>> {
    return throughGateway<ExamQualityReport>(this.gateway, AI_FEATURES.EXAMINATION_QUALITY, schoolId, actor, params);
  }
}

@Injectable()
export class SummarisationService {
  constructor(private readonly gateway: AiGatewayService) {}

  summarise(
    schoolId: string,
    actor: Actor,
    params: { text: string; audienceLevel?: string; targetLength?: string },
  ): Promise<AiFeatureResult<SummaryResult>> {
    return throughGateway<SummaryResult>(this.gateway, AI_FEATURES.SUMMARISATION, schoolId, actor, params);
  }
}
