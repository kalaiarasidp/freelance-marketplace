/**
 * Content-based file inspector (magic bytes + extension + MIME allowlist).
 * Prevents MIME spoofing such as renaming an executable or HTML script to .png.
 */
import path from 'node:path';
import { TextDecoder } from 'node:util';
import { env } from '../../config/env';
import { HttpError } from '../../utils/HttpError';

export type AllowedMimeType = 'image/png' | 'image/jpeg' | 'application/pdf' | 'text/plain';

const ALLOWED_EXTENSION_TO_MIME: Record<string, AllowedMimeType> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain',
};

const CANONICAL_EXTENSION: Record<AllowedMimeType, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'application/pdf': '.pdf',
  'text/plain': '.txt',
};

function matchesPrefix(buffer: Buffer, bytes: ReadonlyArray<number>): boolean {
  if (buffer.length < bytes.length) return false;
  for (let i = 0; i < bytes.length; i += 1) {
    if (buffer[i] !== bytes[i]) return false;
  }
  return true;
}

function sniffMimeFromBytes(buffer: Buffer): AllowedMimeType | null {
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (matchesPrefix(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (matchesPrefix(buffer, [0xff, 0xd8, 0xff])) {
    return 'image/jpeg';
  }
  // PDF: %PDF- (25 50 44 46 2D)
  if (matchesPrefix(buffer, [0x25, 0x50, 0x44, 0x46, 0x2d])) {
    return 'application/pdf';
  }

  // Reject binary executables/archives/scripts masquerading as plain text
  if (
    matchesPrefix(buffer, [0x4d, 0x5a]) || // MZ (PE/EXE)
    matchesPrefix(buffer, [0x7f, 0x45, 0x4c, 0x46]) || // ELF
    matchesPrefix(buffer, [0x50, 0x4b, 0x03, 0x04]) // ZIP/DOCX/JAR
  ) {
    return null;
  }

  // NUL bytes indicate binary content rather than UTF-8 plain text
  if (buffer.includes(0x00)) {
    return null;
  }

  try {
    const decoder = new TextDecoder('utf-8', { fatal: true });
    decoder.decode(buffer);
    return 'text/plain';
  } catch {
    return null;
  }
}

export interface InspectedFile {
  mimeType: AllowedMimeType;
  canonicalExt: string;
  sizeBytes: number;
}

export function inspectUploadedFile(params: {
  originalName: string;
  declaredMimeType: string;
  buffer: Buffer;
  maxBytes?: number;
}): InspectedFile {
  const maxBytes = params.maxBytes ?? env.MAX_UPLOAD_BYTES;
  if (params.buffer.length === 0) {
    throw new HttpError(400, 'Uploaded file cannot be empty');
  }
  if (params.buffer.length > maxBytes) {
    throw new HttpError(413, `File exceeds maximum allowed size of ${maxBytes} bytes`);
  }

  const ext = path.extname(params.originalName).toLowerCase();
  const expectedMimeForExt = ALLOWED_EXTENSION_TO_MIME[ext];
  if (!expectedMimeForExt) {
    throw new HttpError(
      400,
      'Unsupported file extension. Allowed extensions: .png, .jpg, .jpeg, .pdf, .txt',
    );
  }

  const normalizedDeclared = params.declaredMimeType.toLowerCase().split(';')[0]?.trim() ?? '';
  if (normalizedDeclared !== expectedMimeForExt) {
    throw new HttpError(
      400,
      `Declared MIME type (${normalizedDeclared || 'unknown'}) does not match file extension (${ext})`,
    );
  }

  const sniffedMime = sniffMimeFromBytes(params.buffer);
  if (!sniffedMime || sniffedMime !== expectedMimeForExt) {
    throw new HttpError(
      400,
      `File contents do not match declared type ${expectedMimeForExt}`,
    );
  }

  return {
    mimeType: sniffedMime,
    canonicalExt: CANONICAL_EXTENSION[sniffedMime],
    sizeBytes: params.buffer.length,
  };
}
