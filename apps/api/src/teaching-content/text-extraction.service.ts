import { BadRequestException, Injectable, Logger } from '@nestjs/common';

export interface ExtractedDocumentText {
  text: string;
  pageCount?: number;
  parser: string;
}

const PDF_TYPES = ['application/pdf'];
const DOCX_TYPES = ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'];
const TEXT_TYPES = ['text/plain', 'text/markdown', 'text/md', 'text/csv'];
const DOC_LEGACY_TYPES = ['application/msword'];

/**
 * Parses uploaded teaching material into plain text using local parsers only.
 * No AI provider is contacted here; gateway-based enrichment happens later.
 */
@Injectable()
export class TextExtractionService {
  private readonly logger = new Logger(TextExtractionService.name);

  async extractFromBuffer(
    buffer: Buffer,
    mimeType: string | null | undefined,
    fileName: string | null | undefined,
  ): Promise<ExtractedDocumentText> {
    const type = (mimeType || '').split(';')[0].trim().toLowerCase();
    const name = (fileName || '').toLowerCase();

    if (PDF_TYPES.includes(type) || name.endsWith('.pdf')) {
      return this.extractPdf(buffer);
    }
    if (DOCX_TYPES.includes(type) || name.endsWith('.docx')) {
      return this.extractDocx(buffer);
    }
    if (
      TEXT_TYPES.includes(type) ||
      /\.(txt|md|markdown|csv)$/.test(name) ||
      type.startsWith('text/')
    ) {
      return { text: this.decode(buffer), parser: 'plain-text' };
    }
    if (DOC_LEGACY_TYPES.includes(type) || name.endsWith('.doc')) {
      throw new BadRequestException(
        'Legacy .doc files are not supported. Please upload the document as .docx or PDF.',
      );
    }
    throw new BadRequestException(
      `Unsupported file type${type ? ` (${type})` : ''}. Upload PDF, DOCX, TXT, MD or CSV files.`,
    );
  }

  private async extractPdf(buffer: Buffer): Promise<ExtractedDocumentText> {
    let unpdf: any;
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      unpdf = require('unpdf');
    } catch {
      throw new BadRequestException('The PDF parser is unavailable on this server.');
    }
    try {
      const doc = await unpdf.getDocumentProxy(new Uint8Array(buffer));
      const { text, totalPages } = await unpdf.extractText(doc, { mergePages: true });
      const cleaned = (Array.isArray(text) ? text.join('\n') : String(text || '')).trim();
      if (!cleaned) {
        throw new BadRequestException(
          'No selectable text found in this PDF. Scanned images need OCR, which is not supported yet — paste the text instead.',
        );
      }
      return { text: cleaned, pageCount: totalPages || undefined, parser: 'unpdf' };
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      this.logger.warn(`PDF parse failed: ${(error as Error).message}`);
      throw new BadRequestException('Could not read this PDF file. It may be corrupted or encrypted.');
    }
  }

  private async extractDocx(buffer: Buffer): Promise<ExtractedDocumentText> {
    let mammoth: any;
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      mammoth = require('mammoth');
    } catch {
      throw new BadRequestException('The DOCX parser is unavailable on this server.');
    }
    try {
      const result = await mammoth.extractRawText({ buffer });
      const text = (result?.value || '').trim();
      if (!text) {
        throw new BadRequestException('This DOCX file contains no readable text.');
      }
      return { text, parser: 'mammoth' };
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      this.logger.warn(`DOCX parse failed: ${(error as Error).message}`);
      throw new BadRequestException('Could not read this DOCX file. It may be corrupted.');
    }
  }

  private decode(buffer: Buffer): string {
    // Strip BOM so stored text stays clean for chunking and search.
    return buffer.toString('utf8').replace(/^﻿/, '').trim();
  }
}
