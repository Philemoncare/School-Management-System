import { BadRequestException } from '@nestjs/common';
import { createHash } from 'crypto';
import { normalizeMimeType } from './storage-policy';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const sharp: any = require('sharp');

const ZIP_MIMES = new Set([
  'application/zip',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);

const TEXT_MIMES = new Set(['text/plain', 'text/csv']);

function startsWith(buffer: Buffer, bytes: number[]): boolean {
  if (buffer.length < bytes.length) return false;
  return bytes.every((byte, index) => buffer[index] === byte);
}

export function sha256Hex(buffer: Buffer): string {
  return createHash('sha256').update(buffer as any).digest('hex');
}

export function detectMimeFromMagic(buffer: Buffer, declaredMime: string): string | null {
  if (!buffer || buffer.length === 0) return null;
  const declared = normalizeMimeType(declaredMime);

  if (startsWith(buffer, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return 'image/png';
  }
  if (buffer.length >= 6) {
    const header = buffer.subarray(0, 6).toString('ascii');
    if (header === 'GIF87a' || header === 'GIF89a') return 'image/gif';
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    return 'application/pdf';
  }
  if (startsWith(buffer, [0x50, 0x4b, 0x03, 0x04]) || startsWith(buffer, [0x50, 0x4b, 0x05, 0x06])) {
    return ZIP_MIMES.has(declared) ? declared : 'application/zip';
  }
  if (startsWith(buffer, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) {
    return ['application/msword', 'application/vnd.ms-excel', 'application/vnd.ms-powerpoint'].includes(
      declared,
    )
      ? declared
      : null;
  }
  if (TEXT_MIMES.has(declared)) {
    if (buffer.includes(0)) return null;
    const sample = buffer.subarray(0, Math.min(buffer.length, 8192));
    const text = sample.toString('utf8');
    if (text.includes('\ufffd') && Buffer.byteLength(text, 'utf8') !== sample.length) return null;
    return declared;
  }
  return null;
}

export function verifyMimeMatchesMagic(buffer: Buffer, declaredMime: string): string {
  const declared = normalizeMimeType(declaredMime);
  const detected = detectMimeFromMagic(buffer, declared);
  if (!detected) {
    throw new BadRequestException('Uploaded file content does not match a supported file type.');
  }
  if (detected !== declared) {
    throw new BadRequestException(
      `Uploaded file content (${detected}) does not match its declared type (${declared}).`,
    );
  }
  return detected;
}

export interface ImageDerivatives {
  originalWidth: number;
  originalHeight: number;
  display: {
    buffer: Buffer;
    mimeType: 'image/webp';
    width: number;
    height: number;
    sizeBytes: number;
  };
  thumbnail: {
    buffer: Buffer;
    mimeType: 'image/webp';
    width: number;
    height: number;
    sizeBytes: number;
  };
}

function safeSharp(buffer: Buffer) {
  return sharp(buffer, {
    failOn: 'error',
    limitInputPixels: 40_000_000,
  });
}

export async function processImage(
  buffer: Buffer,
  options: { maxDimension: number; thumbnailSize: number },
): Promise<ImageDerivatives> {
  try {
    const image = safeSharp(buffer);
    const metadata = await image.metadata();
    const allowedFormats = new Set(['jpeg', 'png', 'webp', 'gif']);
    if (!metadata.format || !allowedFormats.has(metadata.format)) {
      throw new BadRequestException('Unsupported or invalid image file.');
    }
    if (!metadata.width || !metadata.height) {
      throw new BadRequestException('Could not read image dimensions.');
    }
    if (metadata.width * metadata.height > 40_000_000) {
      throw new BadRequestException('Image dimensions are too large.');
    }

    const displayResult = await safeSharp(buffer)
      .rotate()
      .resize({
        width: options.maxDimension,
        height: options.maxDimension,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: 82, effort: 4 })
      .toBuffer({ resolveWithObject: true });

    const thumbResult = await safeSharp(buffer)
      .rotate()
      .resize({
        width: options.thumbnailSize,
        height: options.thumbnailSize,
        fit: 'cover',
        position: 'attention',
        withoutEnlargement: true,
      })
      .webp({ quality: 78, effort: 4 })
      .toBuffer({ resolveWithObject: true });

    return {
      originalWidth: metadata.width,
      originalHeight: metadata.height,
      display: {
        buffer: displayResult.data,
        mimeType: 'image/webp',
        width: displayResult.info.width,
        height: displayResult.info.height,
        sizeBytes: displayResult.data.length,
      },
      thumbnail: {
        buffer: thumbResult.data,
        mimeType: 'image/webp',
        width: thumbResult.info.width,
        height: thumbResult.info.height,
        sizeBytes: thumbResult.data.length,
      },
    };
  } catch (error) {
    if (error instanceof BadRequestException) throw error;
    throw new BadRequestException('The uploaded image is invalid or corrupted.');
  }
}
