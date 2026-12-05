import type { NextFunction, Request, Response } from 'express';
import path from 'node:path';
import { SERVER_CONFIG } from './config.ts';

export interface ValidatedImage {
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  base64Data: string;
  byteLength: number;
}

export function sanitizeText(input: unknown, maxLength = 2000): string {
  if (typeof input !== 'string') return '';
  return input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLength);
}

export function validateImageDataUrlOrBase64(
  input: unknown,
  declaredMime?: unknown,
  maxBytes = SERVER_CONFIG.maxUploadBytes,
): { ok: true; image: ValidatedImage } | { ok: false; error: string } {
  if (typeof input !== 'string' || !input.trim()) {
    return { ok: false, error: 'Image payload is required.' };
  }

  let base64Str = input.trim();
  let mimeFromPrefix = '';

  const dataUrlMatch = base64Str.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/s);
  if (dataUrlMatch) {
    mimeFromPrefix = dataUrlMatch[1].toLowerCase();
    base64Str = dataUrlMatch[2].replace(/\s+/g, '');
  } else {
    base64Str = base64Str.replace(/\s+/g, '');
  }

  if (!/^[A-Za-z0-9+/=]+$/.test(base64Str)) {
    return { ok: false, error: 'Invalid base64 image encoding.' };
  }

  const buffer = Buffer.from(base64Str, 'base64');
  if (buffer.byteLength === 0) {
    return { ok: false, error: 'Uploaded image is empty.' };
  }
  if (buffer.byteLength > maxBytes) {
    const mb = (maxBytes / (1024 * 1024)).toFixed(1);
    return { ok: false, error: `Image exceeds maximum upload limit of ${mb} MB.` };
  }

  const detectedMime = detectImageMimeFromMagicBytes(buffer);
  if (!detectedMime) {
    return {
      ok: false,
      error: 'Unsupported or invalid image format. Only valid PNG, JPEG, or WEBP binaries are allowed.',
    };
  }

  const declared = typeof declaredMime === 'string' ? declaredMime.toLowerCase().trim() : '';
  const candidateMime = mimeFromPrefix || declared;
  if (candidateMime && candidateMime !== detectedMime && !(candidateMime === 'image/jpg' && detectedMime === 'image/jpeg')) {
    return {
      ok: false,
      error: `Image MIME mismatch: declared ${candidateMime}, detected ${detectedMime}.`,
    };
  }

  return {
    ok: true,
    image: {
      mimeType: detectedMime,
      base64Data: buffer.toString('base64'),
      byteLength: buffer.byteLength,
    },
  };
}

export function detectImageMimeFromMagicBytes(
  buf: Buffer,
): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  if (buf.length < 12) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }

  // WEBP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  return null;
}

export function resolveSafeAssetPath(baseDir: string, relativeFile: string): string | null {
  const cleanName = path.basename(relativeFile);
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, cleanName);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    return null;
  }
  return resolvedTarget;
}

interface RateBucket {
  timestamps: number[];
}

export function createRateLimiter(windowMs: number, maxRequests: number) {
  const buckets = new Map<string, RateBucket>();

  return (req: Request, res: Response, next: NextFunction) => {
    const key = req.ip || req.headers['x-forwarded-for']?.toString() || 'local';
    const now = Date.now();
    const bucket = buckets.get(key) || { timestamps: [] };
    bucket.timestamps = bucket.timestamps.filter((t) => now - t < windowMs);

    if (bucket.timestamps.length >= maxRequests) {
      const oldest = bucket.timestamps[0];
      const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: `Rate limit exceeded. Maximum ${maxRequests} requests per ${Math.round(windowMs / 1000)}s.`,
        retryAfterSec,
      });
      return;
    }

    bucket.timestamps.push(now);
    buckets.set(key, bucket);
    next();
  };
}
