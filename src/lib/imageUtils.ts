export interface CompressedImageResult {
  dataUrl: string;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  originalBytes: number;
  compressedBytes: number;
  width: number;
  height: number;
  clientMetrics: {
    dhash: string;
    blurScore: number;
    brightness: number;
    contrast: number;
    width: number;
    height: number;
  };
}

const ALLOWED_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

function computeCanvasMetrics(img: HTMLImageElement): {
  dhash: string;
  blurScore: number;
  brightness: number;
  contrast: number;
} {
  try {
    // 1. 9x8 canvas for 64-bit perceptual difference hash (dHash)
    const hashCanvas = document.createElement('canvas');
    hashCanvas.width = 9;
    hashCanvas.height = 8;
    const hCtx = hashCanvas.getContext('2d');
    let dhash = '0000000000000000';
    if (hCtx) {
      hCtx.drawImage(img, 0, 0, 9, 8);
      const data = hCtx.getImageData(0, 0, 9, 8).data;
      const gray: number[] = [];
      for (let i = 0; i < data.length; i += 4) {
        gray.push(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
      }
      let bits = '';
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          bits += gray[y * 9 + x] > gray[y * 9 + x + 1] ? '1' : '0';
        }
      }
      let hex = '';
      for (let i = 0; i < 64; i += 4) {
        hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
      }
      dhash = hex;
    }

    // 2. 128x128 canvas for Laplacian variance blur score, mean brightness, and RMS contrast
    const statW = 128;
    const statH = 128;
    const statCanvas = document.createElement('canvas');
    statCanvas.width = statW;
    statCanvas.height = statH;
    const sCtx = statCanvas.getContext('2d');
    if (!sCtx) return { dhash, blurScore: 140, brightness: 128, contrast: 48 };

    sCtx.drawImage(img, 0, 0, statW, statH);
    const px = sCtx.getImageData(0, 0, statW, statH).data;
    const lum = new Float32Array(statW * statH);
    let sum = 0;
    for (let i = 0, p = 0; i < lum.length; i++, p += 4) {
      const l = 0.299 * px[p] + 0.587 * px[p + 1] + 0.114 * px[p + 2];
      lum[i] = l;
      sum += l;
    }
    const mean = sum / lum.length;
    let varSum = 0;
    for (let i = 0; i < lum.length; i++) {
      const d = lum[i] - mean;
      varSum += d * d;
    }
    const contrast = Math.sqrt(varSum / lum.length);

    let lapSum = 0;
    let lapSqSum = 0;
    let lapCount = 0;
    for (let y = 1; y < statH - 1; y++) {
      for (let x = 1; x < statW - 1; x++) {
        const c = y * statW + x;
        const lap = lum[c - 1] + lum[c + 1] + lum[c - statW] + lum[c + statW] - 4 * lum[c];
        lapSum += lap;
        lapSqSum += lap * lap;
        lapCount++;
      }
    }
    const lapMean = lapSum / Math.max(1, lapCount);
    const blurScore = Math.max(0, lapSqSum / Math.max(1, lapCount) - lapMean * lapMean);

    return {
      dhash,
      blurScore: Number(blurScore.toFixed(1)),
      brightness: Number(mean.toFixed(1)),
      contrast: Number(contrast.toFixed(1)),
    };
  } catch {
    return { dhash: '0000000000000000', blurScore: 140, brightness: 128, contrast: 48 };
  }
}

export async function compressImageFile(
  file: File,
  maxDimension = 1600,
  maxBytes = 4.5 * 1024 * 1024,
): Promise<CompressedImageResult> {
  if (!ALLOWED_TYPES.has(file.type)) {
    throw new Error('Unsupported file format. Please upload PNG, JPEG, or WEBP images.');
  }

  const originalDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid or corrupted image file.'));
    el.src = originalDataUrl;
  });

  const metrics = computeCanvasMetrics(img);
  const needsResize = img.width > maxDimension || img.height > maxDimension || file.size > maxBytes;
  if (!needsResize) {
    return {
      dataUrl: originalDataUrl,
      mimeType: file.type as 'image/png' | 'image/jpeg' | 'image/webp',
      originalBytes: file.size,
      compressedBytes: file.size,
      width: img.width,
      height: img.height,
      clientMetrics: { ...metrics, width: img.width, height: img.height },
    };
  }

  const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
  const targetW = Math.max(1, Math.round(img.width * scale));
  const targetH = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas context unavailable for image compression.');
  }
  ctx.drawImage(img, 0, 0, targetW, targetH);

  const outMime = file.type === 'image/png' && file.size < 1.5 * 1024 * 1024 ? 'image/png' : 'image/jpeg';
  const compressedDataUrl = canvas.toDataURL(outMime, 0.88);
  const base64Part = compressedDataUrl.split(',')[1] || '';
  const compressedBytes = Math.ceil((base64Part.length * 3) / 4);

  return {
    dataUrl: compressedDataUrl,
    mimeType: outMime,
    originalBytes: file.size,
    compressedBytes,
    width: targetW,
    height: targetH,
    clientMetrics: { ...metrics, width: targetW, height: targetH },
  };
}

export async function createPreprocessedDataUrl(
  dataUrl: string,
  options: { contrastBoost?: number; grayscale?: boolean; sharpen?: boolean },
): Promise<string> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Failed to load image for preprocessing.'));
    el.src = dataUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.width = img.width || 800;
  canvas.height = img.height || 600;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;

  const filters: string[] = [];
  if (options.grayscale) filters.push('grayscale(100%)');
  if (options.contrastBoost && options.contrastBoost !== 1) {
    filters.push(`contrast(${Math.round(options.contrastBoost * 100)}%)`);
  }
  if (options.sharpen) filters.push('brightness(106%)');
  ctx.filter = filters.join(' ') || 'none';
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.9);
}
