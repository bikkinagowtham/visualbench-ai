import { createHash } from 'node:crypto';

export interface ImageMetadataResult {
  width: number;
  height: number;
  sha256Hash: string;
  dhash: string;
  blurScore: number;
  brightness: number;
  contrast: number;
  qualityStatus: 'good' | 'blurry' | 'low_light';
}

export function extractDimensionsFromBuffer(
  buf: Buffer,
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp',
): { width: number; height: number } {
  try {
    if (mimeType === 'image/png' && buf.length >= 24) {
      const width = buf.readUInt32BE(16);
      const height = buf.readUInt32BE(20);
      if (width > 0 && height > 0) return { width, height };
    }

    if (mimeType === 'image/jpeg') {
      let offset = 2;
      while (offset + 9 < buf.length) {
        if (buf[offset] !== 0xff) {
          offset++;
          continue;
        }
        const marker = buf[offset + 1];
        // SOF0 (0xC0), SOF1 (0xC1), SOF2 (0xC2)
        if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
          const height = buf.readUInt16BE(offset + 5);
          const width = buf.readUInt16BE(offset + 7);
          if (width > 0 && height > 0) return { width, height };
        }
        if (marker === 0xd9 || marker === 0xda) break;
        const segLen = buf.readUInt16BE(offset + 2);
        if (segLen < 2) break;
        offset += 2 + segLen;
      }
    }

    if (mimeType === 'image/webp' && buf.length >= 30) {
      const chunk = buf.subarray(12, 16).toString('ascii');
      if (chunk === 'VP8X' && buf.length >= 30) {
        const wMinus1 = buf[24] | (buf[25] << 8) | (buf[26] << 16);
        const hMinus1 = buf[27] | (buf[28] << 8) | (buf[29] << 16);
        return { width: wMinus1 + 1, height: hMinus1 + 1 };
      }
      if (chunk === 'VP8 ' && buf.length >= 30) {
        const width = buf.readUInt16LE(26) & 0x3fff;
        const height = buf.readUInt16LE(28) & 0x3fff;
        if (width > 0 && height > 0) return { width, height };
      }
      if (chunk === 'VP8L' && buf.length >= 25) {
        const bits = buf.readUInt32LE(21);
        const width = (bits & 0x3fff) + 1;
        const height = ((bits >> 14) & 0x3fff) + 1;
        return { width, height };
      }
    }
  } catch {
    // Fallback below if malformed optional chunk
  }
  return { width: 0, height: 0 };
}

export function computeFallbackDhash(buf: Buffer): string {
  // Deterministic 64-bit sampled gradient fingerprint over compressed/payload slices
  const sampleCount = 65;
  const start = Math.min(64, Math.floor(buf.length * 0.1));
  const span = Math.max(1, buf.length - start);
  let bits = '';
  for (let i = 0; i < 64; i++) {
    const a = buf[start + Math.floor((i * span) / sampleCount)] ?? 0;
    const b = buf[start + Math.floor(((i + 1) * span) / sampleCount)] ?? 0;
    bits += a > b ? '1' : '0';
  }
  let hex = '';
  for (let i = 0; i < 64; i += 4) {
    hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
  }
  return hex;
}

export function computeHashSimilarityPct(hashA: string, hashB: string): number {
  if (!hashA || !hashB || hashA.length !== hashB.length) return 0;
  let totalBits = hashA.length * 4;
  let diffBits = 0;
  for (let i = 0; i < hashA.length; i++) {
    const xor = parseInt(hashA[i], 16) ^ parseInt(hashB[i], 16);
    if (Number.isNaN(xor)) return 0;
    diffBits += xor.toString(2).replace(/0/g, '').length;
  }
  return Number((((totalBits - diffBits) / totalBits) * 100).toFixed(1));
}

export function classifyImageQuality(params: {
  blurScore?: number;
  brightness?: number;
  contrast?: number;
}): {
  blurScore: number;
  brightness: number;
  contrast: number;
  qualityStatus: 'good' | 'blurry' | 'low_light';
} {
  const blurScore = Number.isFinite(params.blurScore) ? Number(params.blurScore!.toFixed(1)) : 140;
  const brightness = Number.isFinite(params.brightness) ? Number(params.brightness!.toFixed(1)) : 128;
  const contrast = Number.isFinite(params.contrast) ? Number(params.contrast!.toFixed(1)) : 48;

  let qualityStatus: 'good' | 'blurry' | 'low_light' = 'good';
  if (blurScore < 45) {
    qualityStatus = 'blurry';
  } else if (brightness < 45 || contrast < 18) {
    qualityStatus = 'low_light';
  }

  return { blurScore, brightness, contrast, qualityStatus };
}

export function analyzeImageBufferMetadata(
  base64Data: string,
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp',
  clientMetrics?: { dhash?: string; blurScore?: number; brightness?: number; contrast?: number; width?: number; height?: number },
): ImageMetadataResult {
  const buf = Buffer.from(base64Data, 'base64');
  const dims = extractDimensionsFromBuffer(buf, mimeType);
  const sha256Hash = createHash('sha256').update(buf).digest('hex');
  const dhash =
    clientMetrics?.dhash && /^[0-9a-f]{16}$/i.test(clientMetrics.dhash)
      ? clientMetrics.dhash.toLowerCase()
      : computeFallbackDhash(buf);

  const q = classifyImageQuality({
    blurScore: clientMetrics?.blurScore,
    brightness: clientMetrics?.brightness,
    contrast: clientMetrics?.contrast,
  });

  return {
    width: dims.width || clientMetrics?.width || 0,
    height: dims.height || clientMetrics?.height || 0,
    sha256Hash,
    dhash,
    ...q,
  };
}
