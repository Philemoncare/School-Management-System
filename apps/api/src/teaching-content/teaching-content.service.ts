import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { DocumentAnalysisService, SummarisationService } from '../ai/features/academic-ai.services';
import { TextExtractionService } from './text-extraction.service';
import { chunkText, countWords } from './chunking';
import {
  CreateTeachingDocumentDto,
  CreateTeachingTopicDto,
  ListTeachingDocumentsDto,
  UpdateTeachingDocumentDto,
  UpdateTeachingTopicDto,
} from './dto/teaching-content.dto';

interface Actor {
  id: string;
  roles: string[];
}

const STORAGE_PURPOSE = 'TEACHING_CONTENT';
const MIN_INDEXABLE_CHARS = 40;

@Injectable()
export class TeachingContentService {
  private readonly logger = new Logger(TeachingContentService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly textExtraction: TextExtractionService,
    private readonly documentAnalysis: DocumentAnalysisService,
    private readonly summarisation: SummarisationService,
  ) {}

  // ---------------------------------------------------------------- topics

  async listTopics(schoolId: string, subjectId?: string) {
    this.requireSchool(schoolId);
    const topics = await this.prisma.teachingTopic.findMany({
      where: { schoolId, ...(subjectId ? { subjectId } : {}) },
      orderBy: [{ subjectId: 'asc' }, { parentId: 'asc' }, { name: 'asc' }],
    });
    const docCounts = await this.prisma.teachingDocumentTopic.groupBy({
      by: ['topicId'],
      where: { schoolId, topicId: { in: topics.map((t) => t.id) } },
      _count: { _all: true },
    });
    const counts = new Map(docCounts.map((c) => [c.topicId, c._count._all]));
    return topics.map((t) => ({ ...t, documentCount: counts.get(t.id) || 0 }));
  }

  async createTopic(schoolId: string, actor: Actor, dto: CreateTeachingTopicDto) {
    this.requireSchool(schoolId);
    await this.assertScoped('subject', dto.subjectId, schoolId, 'Subject');
    if (dto.parentId) {
      const parent = await this.prisma.teachingTopic.findFirst({
        where: { id: dto.parentId, schoolId },
      });
      if (!parent) throw new NotFoundException('Parent topic not found in this school.');
      if (parent.subjectId !== dto.subjectId) {
        throw new BadRequestException('Subtopic must belong to the same subject as its parent.');
      }
    }
    try {
      return await this.prisma.teachingTopic.create({
        data: {
          id: this.newId(),
          schoolId,
          subjectId: dto.subjectId,
          parentId: dto.parentId || null,
          name: dto.name.trim(),
        },
      });
    } catch (error) {
      throw this.mapUniqueTopicError(error);
    }
  }

  async updateTopic(schoolId: string, topicId: string, dto: UpdateTeachingTopicDto) {
    this.requireSchool(schoolId);
    const topic = await this.prisma.teachingTopic.findFirst({ where: { id: topicId, schoolId } });
    if (!topic) throw new NotFoundException('Topic not found.');
    if (dto.name === undefined) return topic;
    try {
      return await this.prisma.teachingTopic.update({
        where: { id: topic.id },
        data: { name: dto.name.trim() },
      });
    } catch (error) {
      throw this.mapUniqueTopicError(error);
    }
  }

  async deleteTopic(schoolId: string, topicId: string) {
    this.requireSchool(schoolId);
    const topic = await this.prisma.teachingTopic.findFirst({ where: { id: topicId, schoolId } });
    if (!topic) throw new NotFoundException('Topic not found.');
    // DB cascades children and document links.
    await this.prisma.teachingTopic.delete({ where: { id: topic.id } });
    return { deleted: true, id: topic.id };
  }

  // ------------------------------------------------------------- documents

  async listDocuments(schoolId: string, query: ListTeachingDocumentsDto) {
    this.requireSchool(schoolId);
    const page = Math.max(1, query.page || 1);
    const limit = Math.min(100, Math.max(1, query.limit || 20));
    const status = !query.status || query.status === 'ACTIVE' ? 'ACTIVE' : query.status === 'ARCHIVED' ? 'ARCHIVED' : undefined;

    let docIdsFilter: string[] | undefined;
    if (query.topicId) {
      const links = await this.prisma.teachingDocumentTopic.findMany({
        where: { schoolId, topicId: query.topicId },
        select: { documentId: true },
      });
      docIdsFilter = links.map((l) => l.documentId);
      if (docIdsFilter.length === 0) return { items: [], total: 0, page, limit };
    }

    const where: any = { schoolId, ...(docIdsFilter ? { id: { in: docIdsFilter } } : {}) };
    if (status) where.status = status;
    if (query.sourceKind) where.sourceKind = query.sourceKind;
    if (query.subjectId) where.subjectId = query.subjectId;
    if (query.classId) where.classId = query.classId;
    if (query.academicYearId) where.academicYearId = query.academicYearId;
    if (query.termId) where.termId = query.termId;
    if (query.search) {
      const s = query.search.trim();
      where.OR = [
        { title: { contains: s, mode: 'insensitive' } },
        { description: { contains: s, mode: 'insensitive' } },
      ];
    }

    const [total, rows] = await Promise.all([
      this.prisma.teachingDocument.count({ where }),
      this.prisma.teachingDocument.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true, title: true, description: true, sourceKind: true, status: true,
          subjectId: true, classId: true, academicYearId: true, termId: true,
          extractionState: true, charCount: true, wordCount: true, pageCount: true,
          createdAt: true, updatedAt: true,
          aiSummary: true,
        },
      }),
    ]);

    const topicsByDoc = await this.topicsForDocuments(
      schoolId,
      rows.map((r) => r.id),
    );
    const subjectIds = [...new Set(rows.map((r) => r.subjectId).filter(Boolean))];
    const subjects = subjectIds.length
      ? await this.prisma.subject.findMany({
          where: { id: { in: subjectIds }, schoolId },
          select: { id: true, name: true },
        })
      : [];
    const subjectNames = new Map(subjects.map((s) => [s.id, s.name]));

    return {
      items: rows.map((r) => ({
        ...r,
        subjectName: r.subjectId ? subjectNames.get(r.subjectId) || null : null,
        topics: topicsByDoc.get(r.id) || [],
        hasContent: !!r.charCount,
      })),
      total,
      page,
      limit,
    };
  }

  async getDocument(schoolId: string, id: string) {
    this.requireSchool(schoolId);
    const doc = await this.prisma.teachingDocument.findFirst({ where: { id, schoolId } });
    if (!doc) throw new NotFoundException('Document not found.');
    const topics = await this.topicsForDocuments(schoolId, [doc.id]);
    const chunkCount = await this.prisma.teachingDocumentChunk.count({
      where: { documentId: doc.id, schoolId },
    });
    return { ...doc, rawText: undefined, topics: topics.get(doc.id) || [], chunkCount };
  }

  async getDocumentContent(schoolId: string, id: string) {
    this.requireSchool(schoolId);
    const doc = await this.prisma.teachingDocument.findFirst({ where: { id, schoolId } });
    if (!doc) throw new NotFoundException('Document not found.');
    return {
      id: doc.id,
      title: doc.title,
      sourceKind: doc.sourceKind,
      extractionState: doc.extractionState,
      extractionError: doc.extractionError,
      charCount: doc.charCount,
      wordCount: doc.wordCount,
      pageCount: doc.pageCount,
      rawText: doc.rawText,
    };
  }

  async getFileDownload(schoolId: string, id: string, actor: Actor) {
    this.requireSchool(schoolId);
    const doc = await this.prisma.teachingDocument.findFirst({ where: { id, schoolId } });
    if (!doc) throw new NotFoundException('Document not found.');
    if (!doc.fileAssetId) throw new BadRequestException('This entry has no attached file.');
    return this.storage.createDownloadUrl(schoolId, actor, doc.fileAssetId, 'inline');
  }

  async createDocument(schoolId: string, actor: Actor, dto: CreateTeachingDocumentDto) {
    this.requireSchool(schoolId);
    const text = (dto.text || '').trim();
    if (dto.sourceKind === 'TEXT' && !text) {
      throw new BadRequestException('Paste the document text when the source is TEXT.');
    }
    if (dto.sourceKind === 'UPLOAD' && !dto.fileAssetId) {
      throw new BadRequestException('Attach an uploaded file (fileAssetId) when the source is UPLOAD.');
    }
    await this.assertReferenceFields(schoolId, dto);

    let fileAssetId: string | null = null;
    if (dto.fileAssetId) {
      const asset = await this.storage.bindAsset(schoolId, dto.fileAssetId, STORAGE_PURPOSE, actor);
      fileAssetId = asset ? asset.id : null;
    }

    const doc = await this.prisma.teachingDocument.create({
      data: {
        id: this.newId(),
        schoolId,
        createdById: actor.id,
        title: dto.title.trim(),
        description: dto.description?.trim() || null,
        sourceKind: dto.sourceKind,
        subjectId: dto.subjectId || null,
        classId: dto.classId || null,
        academicYearId: dto.academicYearId || null,
        termId: dto.termId || null,
        fileAssetId,
        rawText: dto.sourceKind === 'TEXT' ? text : null,
        status: 'ACTIVE',
        extractionState: 'PENDING',
      },
    });

    if (dto.topicIds?.length) {
      await this.replaceTopicLinks(schoolId, doc.id, dto.topicIds, dto.subjectId || null);
    }

    await this.runExtraction(schoolId, doc.id, { enrich: dto.enrichWithAi !== false, actor });
    return this.getDocument(schoolId, doc.id);
  }

  async updateDocument(schoolId: string, id: string, actor: Actor, dto: UpdateTeachingDocumentDto) {
    this.requireSchool(schoolId);
    const doc = await this.prisma.teachingDocument.findFirst({ where: { id, schoolId } });
    if (!doc) throw new NotFoundException('Document not found.');
    await this.assertReferenceFields(schoolId, dto, doc);

    const data: any = {};
    if (dto.title !== undefined) data.title = dto.title.trim();
    if (dto.description !== undefined) data.description = dto.description?.trim() || null;
    for (const field of ['subjectId', 'classId', 'academicYearId', 'termId'] as const) {
      if (dto[field] !== undefined) data[field] = dto[field] || null;
    }
    if (Object.keys(data).length) {
      await this.prisma.teachingDocument.update({ where: { id: doc.id }, data });
    }
    if (dto.topicIds) {
      const subjectId = data.subjectId !== undefined ? data.subjectId : doc.subjectId;
      await this.replaceTopicLinks(schoolId, doc.id, dto.topicIds, subjectId);
    }
    return this.getDocument(schoolId, doc.id);
  }

  async setDocumentTopics(schoolId: string, id: string, topicIds: string[]) {
    this.requireSchool(schoolId);
    const doc = await this.prisma.teachingDocument.findFirst({ where: { id, schoolId } });
    if (!doc) throw new NotFoundException('Document not found.');
    await this.replaceTopicLinks(schoolId, doc.id, topicIds, doc.subjectId);
    return this.getDocument(schoolId, doc.id);
  }

  async archiveDocument(schoolId: string, id: string, archived: boolean) {
    this.requireSchool(schoolId);
    const doc = await this.prisma.teachingDocument.findFirst({ where: { id, schoolId } });
    if (!doc) throw new NotFoundException('Document not found.');
    await this.prisma.teachingDocument.update({
      where: { id: doc.id },
      data: { status: archived ? 'ARCHIVED' : 'ACTIVE' },
    });
    return this.getDocument(schoolId, doc.id);
  }

  /** Removes the library entry and its index; the stored file is retired only when unreferenced. */
  async deleteDocument(schoolId: string, id: string, actor: Actor) {
    this.requireSchool(schoolId);
    const doc = await this.prisma.teachingDocument.findFirst({ where: { id, schoolId } });
    if (!doc) throw new NotFoundException('Document not found.');
    await this.prisma.teachingDocument.delete({ where: { id: doc.id } });
    if (doc.fileAssetId) {
      await this.storage.retireIfUnreferenced(schoolId, doc.fileAssetId).catch((error) => {
        this.logger.warn(`Retire after document delete failed: ${(error as Error).message}`);
      });
    }
    return { deleted: true, id: doc.id };
  }

  async reExtract(schoolId: string, id: string, actor: Actor, enrich = false) {
    this.requireSchool(schoolId);
    const doc = await this.prisma.teachingDocument.findFirst({ where: { id, schoolId } });
    if (!doc) throw new NotFoundException('Document not found.');
    if (!doc.fileAssetId && !doc.rawText) {
      throw new BadRequestException('This document has neither a file nor stored text to extract from.');
    }
    if (doc.sourceKind === 'TEXT') {
      // Text is already canonical; only rebuild the index (and optionally enrich).
      await this.rebuildChunks(schoolId, doc.id, doc.rawText || '');
      await this.prisma.teachingDocument.update({
        where: { id: doc.id },
        data: { extractionState: 'DONE', extractionError: null, extractedAt: new Date() },
      });
      if (enrich) await this.runEnrichment(schoolId, doc.id, actor);
      return this.getDocument(schoolId, doc.id);
    }
    await this.runExtraction(schoolId, doc.id, { enrich, actor, force: true });
    return this.getDocument(schoolId, doc.id);
  }

  // ------------------------------------------------------- extraction core

  private async runExtraction(
    schoolId: string,
    documentId: string,
    options: { enrich: boolean; actor: Actor; force?: boolean },
  ) {
    const doc = await this.prisma.teachingDocument.findFirst({
      where: { id: documentId, schoolId },
    });
    if (!doc) return;

    let rawText = doc.rawText;
    let pageCount: number | null = doc.pageCount;

    if (doc.sourceKind === 'UPLOAD') {
      await this.prisma.teachingDocument.update({
        where: { id: doc.id },
        data: { extractionState: 'RUNNING', extractionError: null },
      });
      try {
        if (!doc.fileAssetId) throw new BadRequestException('This entry has no attached file to extract.');
        const buffer = await this.storage.readAssetBufferForServer(schoolId, doc.fileAssetId, 'ORIGINAL');
        if (!buffer) throw new BadRequestException('Stored file could not be read for extraction.');
        const asset = await this.prisma.fileAsset.findFirst({
          where: { id: doc.fileAssetId, schoolId },
          select: { mimeType: true, originalFileName: true },
        });
        const parsed = await this.textExtraction.extractFromBuffer(
          buffer,
          asset?.mimeType,
          asset?.originalFileName,
        );
        rawText = parsed.text;
        if (parsed.pageCount) pageCount = parsed.pageCount;
      } catch (error) {
        const message = (error as Error).message || 'Text extraction failed.';
        await this.prisma.teachingDocument.update({
          where: { id: doc.id },
          data: { extractionState: 'FAILED', extractionError: message.slice(0, 500) },
        });
        return;
      }
    } else if (doc.sourceKind === 'TEXT' && rawText) {
      await this.prisma.teachingDocument.update({
        where: { id: doc.id },
        data: { extractionState: 'RUNNING', extractionError: null },
      });
    }

    const text = (rawText || '').trim();
    if (!text) {
      await this.prisma.teachingDocument.update({
        where: { id: doc.id },
        data: { extractionState: 'FAILED', extractionError: 'No readable text was produced from this source.' },
      });
      return;
    }

    await this.rebuildChunks(schoolId, doc.id, text);
    await this.prisma.teachingDocument.update({
      where: { id: doc.id },
      data: {
        rawText: text,
        charCount: text.length,
        wordCount: countWords(text),
        pageCount,
        extractionState: 'DONE',
        extractionError: null,
        extractedAt: new Date(),
      },
    });

    if (options.enrich) {
      await this.runEnrichment(schoolId, doc.id, options.actor);
    }
  }

  private async runEnrichment(schoolId: string, documentId: string, actor: Actor) {
    const doc = await this.prisma.teachingDocument.findFirst({
      where: { id: documentId, schoolId },
    });
    if (!doc?.rawText) return;
    const sample = doc.rawText.length > 24000 ? doc.rawText.slice(0, 24000) : doc.rawText;
    try {
      const [analysis, summary] = await Promise.all([
        this.documentAnalysis.analyzeText(schoolId, actor, { fileName: doc.title, text: sample }),
        this.summarisation.summarise(schoolId, actor, { text: sample }),
      ]);
      await this.prisma.teachingDocument.update({
        where: { id: doc.id },
        data: {
          aiSummary: summary.data?.summary || analysis.data?.keyPoints?.join('\n- ') || null,
          aiMeta: {
            enrichment: 'DONE',
            analysis: analysis.data || null,
            keyPoints: summary.data?.keyPoints || [],
            glossary: summary.data?.glossary || [],
            model: summary.model || analysis.model || null,
            runIds: [analysis.runId, summary.runId].filter(Boolean),
            enrichedAt: new Date().toISOString(),
          } as any,
        },
      });
    } catch (error) {
      // AI is optional here: unconfigured providers, quota or entitlement
      // failures must not break the library entry itself.
      const message = (error as Error).message || 'AI enrichment unavailable.';
      await this.prisma.teachingDocument.update({
        where: { id: doc.id },
        data: {
          aiMeta: { enrichment: 'SKIPPED', reason: message.slice(0, 300), at: new Date().toISOString() } as any,
        },
      });
    }
  }

  private async rebuildChunks(schoolId: string, documentId: string, text: string) {
    await this.prisma.teachingDocumentChunk.deleteMany({ where: { documentId, schoolId } });
    if (text.trim().length < MIN_INDEXABLE_CHARS) return;
    const drafts = chunkText(text);
    if (!drafts.length) return;
    await this.prisma.teachingDocumentChunk.createMany({
      data: drafts.map((d) => ({
        id: this.newId(),
        documentId,
        schoolId,
        ordinal: d.ordinal,
        heading: d.heading,
        content: d.content,
        charCount: d.charCount,
        tokenEstimate: d.tokenEstimate,
      })),
    });
  }

  // ---------------------------------------------------------------- helpers

  private async replaceTopicLinks(
    schoolId: string,
    documentId: string,
    topicIds: string[],
    subjectId: string | null,
  ) {
    const unique = [...new Set(topicIds.map((t) => t.trim()).filter(Boolean))];
    if (unique.length > 50) throw new BadRequestException('A document can link to at most 50 topics.');
    if (unique.length) {
      const topics = await this.prisma.teachingTopic.findMany({
        where: { id: { in: unique }, schoolId },
        select: { id: true, subjectId: true },
      });
      if (topics.length !== unique.length) {
        throw new BadRequestException('One or more topics were not found in this school.');
      }
      if (subjectId && topics.some((t) => t.subjectId !== subjectId)) {
        throw new BadRequestException('Linked topics must belong to the document subject.');
      }
    }
    await this.prisma.teachingDocumentTopic.deleteMany({ where: { documentId, schoolId } });
    if (unique.length) {
      await this.prisma.teachingDocumentTopic.createMany({
        data: unique.map((topicId) => ({ documentId, topicId, schoolId })),
      });
    }
  }

  private async topicsForDocuments(schoolId: string, documentIds: string[]) {
    const result = new Map<string, Array<{ id: string; name: string; subjectId: string; parentId: string | null }>>();
    if (!documentIds.length) return result;
    const links = await this.prisma.teachingDocumentTopic.findMany({
      where: { schoolId, documentId: { in: documentIds } },
    });
    if (!links.length) return result;
    const topics = await this.prisma.teachingTopic.findMany({
      where: { schoolId, id: { in: [...new Set(links.map((l) => l.topicId))] } },
      select: { id: true, name: true, subjectId: true, parentId: true },
    });
    const byId = new Map(topics.map((t) => [t.id, t]));
    for (const link of links) {
      const topic = byId.get(link.topicId);
      if (!topic) continue;
      const list = result.get(link.documentId) || [];
      list.push(topic);
      result.set(link.documentId, list);
    }
    return result;
  }

  private async assertReferenceFields(
    schoolId: string,
    dto: Partial<CreateTeachingDocumentDto | UpdateTeachingDocumentDto>,
    existing?: { academicYearId?: string | null; termId?: string | null },
  ) {
    if (dto.subjectId) await this.assertScoped('subject', dto.subjectId, schoolId, 'Subject');
    if (dto.classId) await this.assertScoped('class', dto.classId, schoolId, 'Class');
    if (dto.academicYearId) {
      await this.assertScoped('academicYear', dto.academicYearId, schoolId, 'Academic year');
    }
    if (dto.termId) {
      const yearId = dto.academicYearId || existing?.academicYearId;
      if (!yearId) {
        throw new BadRequestException('Select the academic year before assigning a term.');
      }
      const term = await this.prisma.term.findFirst({
        where: { id: dto.termId, academicYearId: yearId },
        select: { id: true },
      });
      if (!term) throw new BadRequestException('Selected term does not belong to the chosen academic year.');
    }
  }

  private async assertScoped(
    delegate: 'subject' | 'class' | 'academicYear',
    id: string,
    schoolId: string,
    label: string,
  ) {
    const model = (this.prisma as any)[delegate];
    const row = await model.findFirst({ where: { id, schoolId }, select: { id: true } });
    if (!row) throw new BadRequestException(`${label} was not found in this school.`);
  }

  private mapUniqueTopicError(error: any) {
    if (error?.code === 'P2002') {
      return new ConflictException('A topic with this name already exists at the same level.');
    }
    return error;
  }

  private requireSchool(schoolId: string) {
    if (!schoolId) throw new BadRequestException('Select a school workspace first.');
  }

  private newId(): string {
    // Mirrors Prisma's client-side uuid() default so raw inserts stay compatible.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return require('node:crypto').randomUUID();
  }
}
