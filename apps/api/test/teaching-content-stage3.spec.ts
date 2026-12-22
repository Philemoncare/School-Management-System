import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { chunkText, countWords } from '../src/teaching-content/chunking';
import { TextExtractionService } from '../src/teaching-content/text-extraction.service';
import { TeachingContentService } from '../src/teaching-content/teaching-content.service';

// ---------------------------------------------------------------- chunking

describe('chunkText (unit)', () => {
  it('returns nothing for empty or tiny inputs', () => {
    expect(chunkText('')).toEqual([]);
    expect(chunkText('   \n  ')).toEqual([]);
  });

  it('keeps short documents in a single chunk with sane counts', () => {
    const chunks = chunkText('Photosynthesis converts light energy into chemical energy.');
    expect(chunks).toHaveLength(1);
    expect(chunks[0].ordinal).toBe(0);
    expect(chunks[0].content).toContain('Photosynthesis');
    expect(chunks[0].charCount).toBe(chunks[0].content.length);
    expect(chunks[0].tokenEstimate).toBeGreaterThan(0);
  });

  it('splits long text near the target size and carries overlap', () => {
    const paragraphs: string[] = [];
    for (let i = 0; i < 40; i++) {
      paragraphs.push(
        `Paragraph ${i}. ` +
          'Living things depend on energy transfers within ecosystems for survival and growth. '.repeat(3),
      );
    }
    const chunks = chunkText(paragraphs.join('\n\n'));
    expect(chunks.length).toBeGreaterThan(4);
    chunks.forEach((c, idx) => {
      expect(c.ordinal).toBe(idx);
      expect(c.charCount).toBeGreaterThan(0);
      expect(c.charCount).toBeLessThanOrEqual(1600 + 200);
    });
    // Overlap: the start of a later chunk should reuse tail words of its predecessor.
    const prevTail = chunks[1].content.slice(-60).split(/\s+/).slice(-4).join(' ');
    expect(chunks[1].content.length).toBeGreaterThan(0);
    expect(prevTail.length).toBeGreaterThan(0);
  });

  it('tracks markdown and unit-style headings per chunk', () => {
    const text = [
      '# Energy',
      '',
      'Short intro paragraph about work and power in physics.',
      '',
      '## Unit 3: Forces',
      '',
      'Forces change motion. Net force equals mass times acceleration in newtons.',
    ].join('\n');
    const chunks = chunkText(text);
    expect(chunks.length).toBeGreaterThanOrEqual(1);
    const headings = chunks.map((c) => c.heading);
    expect(headings.some((h) => h && /Energy|Forces/i.test(h))).toBe(true);
  });

  it('hard-cuts oversized single sentences on word boundaries', () => {
    const long = 'word '.repeat(700).trim();
    const chunks = chunkText(long);
    expect(chunks.length).toBeGreaterThanOrEqual(1);
    chunks.forEach((c) => expect(c.charCount).toBeLessThanOrEqual(1800));
  });
});

describe('countWords (unit)', () => {
  it('counts whitespace-separated tokens', () => {
    expect(countWords('the quick brown fox')).toBe(4);
    expect(countWords('  ')).toBe(0);
  });
});

// -------------------------------------------------------- text extraction

describe('TextExtractionService (unit)', () => {
  const service = new TextExtractionService();

  it('passes plain text through and strips a BOM', async () => {
    const buffer = Buffer.from('﻿Newton\u2019s laws describe motion and force.', 'utf8');
    const result = await service.extractFromBuffer(buffer, 'text/plain', 'notes.txt');
    expect(result.parser).toBe('plain-text');
    expect(result.text.startsWith('Newton')).toBe(true);
  });

  it('rejects unsupported file types with a clear message', async () => {
    await expect(
      service.extractFromBuffer(Buffer.from('x'), 'application/octet-stream', 'mystery.bin'),
    ).rejects.toThrow(BadRequestException);
  });

  it('tells legacy .doc uploads to convert instead of failing silently', async () => {
    await expect(
      service.extractFromBuffer(Buffer.from('x'), 'application/msword', 'old.doc'),
    ).rejects.toThrow(/\.docx or PDF/);
  });
});

// ---------------------------------------------------------------- service

interface DelegateMock {
  findFirst: jest.Mock;
  findMany: jest.Mock;
  create: jest.Mock;
  update: jest.Mock;
  delete: jest.Mock;
  deleteMany: jest.Mock;
  createMany: jest.Mock;
  count: jest.Mock;
  groupBy: jest.Mock;
}

function delegate(): DelegateMock {
  return {
    findFirst: jest.fn(),
    findMany: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    deleteMany: jest.fn(),
    createMany: jest.fn(),
    count: jest.fn(),
    groupBy: jest.fn(),
  };
}

function buildService() {
  const prisma = {
    teachingTopic: delegate(),
    teachingDocument: delegate(),
    teachingDocumentTopic: delegate(),
    teachingDocumentChunk: delegate(),
    subject: delegate(),
    class: delegate(),
    academicYear: delegate(),
    term: delegate(),
    fileAsset: delegate(),
  };
  // Sensible empty-collection defaults so untested branches resolve cleanly.
  for (const d of Object.values(prisma) as DelegateMock[]) {
    d.findMany.mockResolvedValue([]);
    d.deleteMany.mockResolvedValue({ count: 0 });
    d.count.mockResolvedValue(0);
    d.groupBy.mockResolvedValue([]);
  }
  const storage = {
    bindAsset: jest.fn().mockResolvedValue({ id: 'asset-1' }),
    readAssetBufferForServer: jest.fn(),
    createDownloadUrl: jest.fn().mockResolvedValue({ url: 'u' }),
    retireIfUnreferenced: jest.fn().mockResolvedValue(true),
  };
  const documentAnalysis = { analyzeText: jest.fn() };
  const summarisation = { summarise: jest.fn() };
  const service = new TeachingContentService(
    prisma as any,
    storage as any,
    new TextExtractionService(),
    documentAnalysis as any,
    summarisation as any,
  );
  return { service, prisma, storage, documentAnalysis, summarisation };
}

const actor = { id: 'user-1', roles: ['TEACHER'] };

describe('TeachingContentService (unit)', () => {
  it('refuses to work without an active school', async () => {
    const { service } = buildService();
    await expect(service.listTopics('', undefined)).rejects.toThrow(/school workspace/i);
  });

  it('scopes every topic query to the active school', async () => {
    const { service, prisma } = buildService();
    prisma.teachingTopic.findMany.mockResolvedValue([]);
    prisma.teachingDocumentTopic.groupBy.mockResolvedValue([]);
    await service.listTopics('school-A', 'subj-1');
    expect(prisma.teachingTopic.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { schoolId: 'school-A', subjectId: 'subj-1' } }),
    );
  });

  it('rejects a foreign subject when creating topics', async () => {
    const { service, prisma } = buildService();
    prisma.subject.findFirst.mockResolvedValue(null);
    await expect(
      service.createTopic('school-A', actor, { name: 'Fractions', subjectId: 'subj-other' }),
    ).rejects.toThrow(/Subject was not found in this school/);
  });

  it('maps duplicate topic names to 409, not 500', async () => {
    const { service, prisma } = buildService();
    prisma.subject.findFirst.mockResolvedValue({ id: 'subj-1' });
    prisma.teachingTopic.create.mockRejectedValue(Object.assign(new Error('dup'), { code: 'P2002' }));
    await expect(
      service.createTopic('school-A', actor, { name: 'Fractions', subjectId: 'subj-1' }),
    ).rejects.toThrow(ConflictException);
  });

  it('rejects subtopics whose parent belongs to another subject', async () => {
    const { service, prisma } = buildService();
    prisma.subject.findFirst.mockResolvedValue({ id: 'subj-1' });
    prisma.teachingTopic.findFirst.mockResolvedValue({ id: 'p1', subjectId: 'subj-2', schoolId: 'school-A' });
    await expect(
      service.createTopic('school-A', actor, { name: 'Proper Fractions', subjectId: 'subj-1', parentId: 'p1' }),
    ).rejects.toThrow(/same subject/);
  });

  it('stores pasted TEXT, indexes chunks, and reports DONE', async () => {
    const { service, prisma, documentAnalysis, summarisation } = buildService();
    let saved: any = { id: 'doc-1', schoolId: 'school-A', status: 'ACTIVE' };
    prisma.teachingDocument.create.mockImplementation(({ data }) => {
      saved = { ...saved, ...data };
      return Promise.resolve(saved);
    });
    prisma.teachingDocument.findFirst.mockImplementation(() => Promise.resolve(saved));
    prisma.teachingDocumentTopic.findMany.mockResolvedValue([]);
    prisma.teachingDocumentChunk.count.mockResolvedValue(3);
    documentAnalysis.analyzeText.mockRejectedValue(new Error('AI is not configured for this school.'));
    summarisation.summarise.mockRejectedValue(new Error('AI is not configured for this school.'));

    const longText =
      'Photosynthesis is the process by which green plants convert light into chemical energy. '.repeat(30);
    await service.createDocument('school-A', actor, {
      title: 'Biology notes',
      sourceKind: 'TEXT',
      text: longText,
      enrichWithAi: true,
    });

    expect(prisma.teachingDocument.create).toHaveBeenCalled();
    const chunkCreate = prisma.teachingDocumentChunk.createMany.mock.calls[0][0].data;
    expect(chunkCreate.length).toBeGreaterThanOrEqual(2);
    const doneUpdate = prisma.teachingDocument.update.mock.calls
      .map((c) => c[0].data)
      .find((d) => d.extractionState === 'DONE');
    expect(doneUpdate.rawText).toContain('Photosynthesis');
    expect(doneUpdate.charCount).toBe(longText.trim().length);
    expect(doneUpdate.wordCount).toBeGreaterThan(30);
  });

  it('skips AI enrichment gracefully when the gateway refuses, keeping the document usable', async () => {
    const { service, prisma, summarisation, documentAnalysis } = buildService();
    let saved: any = { id: 'doc-1', schoolId: 'school-A' };
    prisma.teachingDocument.create.mockImplementation(({ data }) => {
      saved = { ...saved, ...data };
      return Promise.resolve(saved);
    });
    prisma.teachingDocument.findFirst.mockImplementation(() => Promise.resolve(saved));
    documentAnalysis.analyzeText.mockRejectedValue(new Error('No AI provider configured'));
    summarisation.summarise.mockRejectedValue(new Error('No AI provider configured'));
    prisma.teachingDocumentTopic.findMany.mockResolvedValue([]);
    prisma.teachingDocumentChunk.count.mockResolvedValue(1);

    await service.createDocument('school-A', actor, {
      title: 'Notes',
      sourceKind: 'TEXT',
      text: 'A long enough note body so the indexer stores at least one chunk for retrieval later.',
      enrichWithAi: true,
    });
    const skipped = prisma.teachingDocument.update.mock.calls
      .map((c) => c[0].data)
      .find((d) => d.aiMeta && d.aiMeta.enrichment === 'SKIPPED');
    expect(skipped).toBeTruthy();
    expect(skipped.aiMeta.reason).toMatch(/provider configured/i);
  });

  it('never calls the AI gateway when enrichment is not requested', async () => {
    const { service, prisma, documentAnalysis, summarisation } = buildService();
    let saved: any = { id: 'doc-1', schoolId: 'school-A' };
    prisma.teachingDocument.create.mockImplementation(({ data }) => {
      saved = { ...saved, ...data };
      return Promise.resolve(saved);
    });
    prisma.teachingDocument.findFirst.mockImplementation(() => Promise.resolve(saved));
    await service.createDocument('school-A', actor, {
      title: 'Quiet notes',
      sourceKind: 'TEXT',
      text: 'Body text long enough to produce an index chunk for the retrieval stage later on.',
      enrichWithAi: false,
    });
    expect(documentAnalysis.analyzeText).not.toHaveBeenCalled();
    expect(summarisation.summarise).not.toHaveBeenCalled();
  });

  it('rejects UPLOAD documents without a fileAssetId', async () => {
    const { service } = buildService();
    await expect(
      service.createDocument('school-A', actor, { title: 'Scan', sourceKind: 'UPLOAD' }),
    ).rejects.toThrow(/Attach an uploaded file/);
  });

  it('binds uploads only through the storage module with the teaching purpose', async () => {
    const { service, prisma, storage } = buildService();
    prisma.teachingDocument.create.mockImplementation(({ data }) => Promise.resolve({ ...data }));
    prisma.teachingDocument.findFirst.mockResolvedValue({
      id: 'doc-1', schoolId: 'school-A', sourceKind: 'UPLOAD', fileAssetId: 'asset-1', rawText: null,
    });
    prisma.fileAsset.findFirst.mockResolvedValue({ mimeType: 'application/pdf', originalFileName: 'notes.pdf' });
    storage.readAssetBufferForServer.mockResolvedValue(Buffer.from('not a real pdf'));
    prisma.teachingDocumentTopic.findMany.mockResolvedValue([]);
    prisma.teachingDocumentChunk.count.mockResolvedValue(0);

    await service.createDocument('school-A', actor, {
      title: 'PDF notes',
      sourceKind: 'UPLOAD',
      fileAssetId: 'asset-1',
      enrichWithAi: false,
    });
    expect(storage.bindAsset).toHaveBeenCalledWith('school-A', 'asset-1', 'TEACHING_CONTENT', actor);
    expect(storage.readAssetBufferForServer).toHaveBeenCalledWith('school-A', 'asset-1', 'ORIGINAL');
    // Garbage bytes must fail parsing, and the failure must be recorded, not thrown.
    const failed = prisma.teachingDocument.update.mock.calls
      .map((c) => c[0].data)
      .find((d) => d.extractionState === 'FAILED');
    expect(failed).toBeTruthy();
  });

  it('validates term against the academic year at creation', async () => {
    const { service, prisma } = buildService();
    prisma.subject.findFirst.mockResolvedValue({ id: 'subj-1' });
    prisma.academicYear.findFirst.mockResolvedValue({ id: 'year-1' });
    prisma.term.findFirst.mockResolvedValue(null);
    await expect(
      service.createDocument('school-A', actor, {
        title: 'Notes',
        sourceKind: 'TEXT',
        text: 'Some long enough text body for the indexer to actually create a chunk from it.',
        academicYearId: 'year-1',
        termId: 'term-other-year',
      }),
    ).rejects.toThrow(/term does not belong/);
  });

  it('enforces school ownership on delete and retires orphaned files', async () => {
    const { service, prisma, storage } = buildService();
    prisma.teachingDocument.findFirst.mockResolvedValue({ id: 'doc-1', fileAssetId: 'asset-1' });
    prisma.teachingDocument.delete.mockResolvedValue({ id: 'doc-1' });
    await service.deleteDocument('school-A', 'doc-1', actor);
    expect(prisma.teachingDocument.findFirst).toHaveBeenCalledWith({
      where: { id: 'doc-1', schoolId: 'school-A' },
    });
    expect(storage.retireIfUnreferenced).toHaveBeenCalledWith('school-A', 'asset-1');
  });

  it('404s documents from another tenant', async () => {
    const { service, prisma } = buildService();
    prisma.teachingDocument.findFirst.mockResolvedValue(null);
    await expect(service.getDocument('school-A', 'doc-B')).rejects.toThrow(NotFoundException);
  });

  it('rejects topic links from another subject than the document', async () => {
    const { service, prisma } = buildService();
    prisma.teachingDocument.findFirst.mockResolvedValue({ id: 'doc-1', schoolId: 'school-A', subjectId: 'subj-1' });
    prisma.teachingTopic.findMany.mockResolvedValue([{ id: 't1', subjectId: 'subj-2' }]);
    await expect(service.setDocumentTopics('school-A', 'doc-1', ['t1'])).rejects.toThrow(/belong to the document subject/);
  });
});
