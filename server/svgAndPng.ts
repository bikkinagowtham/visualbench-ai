import { deflateSync } from 'node:zlib';
import type { ColorKind, ShapeKind, TaskSpec } from './types.ts';

const COLOR_HEX: Record<ColorKind, string> = {
  cobalt: '#3B82F6',
  violet: '#8B5CF6',
  amber: '#F59E0B',
  emerald: '#10B981',
  crimson: '#EF4444',
  slate: '#94A3B8',
};

const COLOR_RGB: Record<ColorKind, [number, number, number]> = {
  cobalt: [59, 130, 246],
  violet: [139, 92, 246],
  amber: [245, 158, 11],
  emerald: [16, 185, 129],
  crimson: [239, 68, 68],
  slate: [148, 163, 184],
};

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function polygonPoints(cx: number, cy: number, r: number, sides: number, rotationDeg = -90): string {
  const pts: string[] = [];
  for (let i = 0; i < sides; i++) {
    const angle = ((rotationDeg + (i * 360) / sides) * Math.PI) / 180;
    pts.push(`${(cx + r * Math.cos(angle)).toFixed(1)},${(cy + r * Math.sin(angle)).toFixed(1)}`);
  }
  return pts.join(' ');
}

function renderShapeSvg(
  shape: ShapeKind,
  cx: number,
  cy: number,
  r: number,
  fill: string,
  stroke = '#E2E8F0',
  strokeWidth = 1.5,
): string {
  switch (shape) {
    case 'circle':
      return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}" />`;
    case 'square':
      return `<rect x="${cx - r}" y="${cy - r}" width="${r * 2}" height="${r * 2}" rx="3" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}" />`;
    case 'triangle':
      return `<polygon points="${polygonPoints(cx, cy + 2, r * 1.1, 3, -90)}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}" />`;
    case 'diamond':
      return `<polygon points="${polygonPoints(cx, cy, r * 1.1, 4, -90)}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}" />`;
    case 'pentagon':
      return `<polygon points="${polygonPoints(cx, cy, r * 1.05, 5, -90)}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}" />`;
    case 'hexagon':
      return `<polygon points="${polygonPoints(cx, cy, r * 1.05, 6, -90)}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}" />`;
  }
}

export function renderSpecToSvg(spec: TaskSpec): string {
  const w = spec.width || 640;
  const h = spec.height || 400;
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="VisualBench calibrated scene">`,
    `<rect width="${w}" height="${h}" fill="#090F1E" rx="8" />`,
  ];

  // Calibrated background grid
  for (let gx = 40; gx < w; gx += 40) {
    parts.push(`<line x1="${gx}" y1="0" x2="${gx}" y2="${h}" stroke="#172033" stroke-width="1" />`);
  }
  for (let gy = 40; gy < h; gy += 40) {
    parts.push(`<line x1="0" y1="${gy}" x2="${w}" y2="${gy}" stroke="#172033" stroke-width="1" />`);
  }

  if (spec.objects && (spec.category === 'object_counting' || spec.category === 'spatial_reasoning' || spec.category === 'shape_recognition')) {
    if (spec.category === 'spatial_reasoning') {
      parts.push(`<text x="20" y="26" fill="#64748B" font-size="11" font-family="monospace">LEFT</text>`);
      parts.push(`<text x="${w - 58}" y="26" fill="#64748B" font-size="11" font-family="monospace">RIGHT</text>`);
    }
    for (const obj of spec.objects) {
      parts.push(renderShapeSvg(obj.shape, obj.x, obj.y, obj.r, COLOR_HEX[obj.color]));
      if (obj.label) {
        parts.push(
          `<text x="${obj.x}" y="${obj.y + 4}" text-anchor="middle" fill="#F8FAFC" font-size="11" font-weight="600" font-family="monospace">${escapeXml(obj.label)}</text>`,
        );
      }
    }
  } else if (spec.pattern) {
    const { rows, cols, cells } = spec.pattern;
    const cellSize = Math.min(82, Math.floor((h - 70) / rows));
    const startX = Math.floor((w - cols * cellSize) / 2);
    const startY = Math.floor((h - rows * cellSize) / 2);

    for (const cell of cells) {
      const cx = startX + cell.col * cellSize + cellSize / 2;
      const cy = startY + cell.row * cellSize + cellSize / 2;
      const bx = startX + cell.col * cellSize + 4;
      const by = startY + cell.row * cellSize + 4;
      const bw = cellSize - 8;
      parts.push(`<rect x="${bx}" y="${by}" width="${bw}" height="${bw}" rx="6" fill="#0F172A" stroke="#334155" stroke-width="1.5" />`);
      if (cell.missing) {
        parts.push(
          `<text x="${cx}" y="${cy + 9}" text-anchor="middle" fill="#38BDF8" font-size="26" font-weight="700" font-family="monospace">?</text>`,
        );
      } else {
        parts.push(renderShapeSvg(cell.shape, cx, cy, Math.floor(bw * 0.28), COLOR_HEX[cell.color]));
      }
    }
  } else if (spec.chart) {
    const { title, yLabel, bars } = spec.chart;
    parts.push(`<text x="${w / 2}" y="30" text-anchor="middle" fill="#E2E8F0" font-size="15" font-weight="600" font-family="sans-serif">${escapeXml(title)}</text>`);
    parts.push(`<text x="20" y="${h / 2}" text-anchor="middle" transform="rotate(-90 20 ${h / 2})" fill="#94A3B8" font-size="11" font-family="monospace">${escapeXml(yLabel)}</text>`);

    const plotLeft = 72;
    const plotRight = w - 36;
    const plotTop = 58;
    const plotBottom = h - 54;
    const plotH = plotBottom - plotTop;
    const plotW = plotRight - plotLeft;

    for (let tick = 0; tick <= 100; tick += 20) {
      const ty = plotBottom - (tick / 100) * plotH;
      parts.push(`<line x1="${plotLeft}" y1="${ty.toFixed(1)}" x2="${plotRight}" y2="${ty.toFixed(1)}" stroke="#1E293B" stroke-width="1" />`);
      parts.push(`<text x="${plotLeft - 8}" y="${(ty + 4).toFixed(1)}" text-anchor="end" fill="#94A3B8" font-size="11" font-family="monospace">${tick}</text>`);
    }
    parts.push(`<line x1="${plotLeft}" y1="${plotTop}" x2="${plotLeft}" y2="${plotBottom}" stroke="#475569" stroke-width="1.5" />`);
    parts.push(`<line x1="${plotLeft}" y1="${plotBottom}" x2="${plotRight}" y2="${plotBottom}" stroke="#475569" stroke-width="1.5" />`);

    const slotW = plotW / bars.length;
    const barW = Math.min(54, slotW * 0.56);
    bars.forEach((bar, idx) => {
      const bx = plotLeft + idx * slotW + (slotW - barW) / 2;
      const bh = (bar.value / 100) * plotH;
      const by = plotBottom - bh;
      parts.push(`<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="3" fill="${COLOR_HEX[bar.color]}" />`);
      parts.push(`<text x="${(bx + barW / 2).toFixed(1)}" y="${(by - 7).toFixed(1)}" text-anchor="middle" fill="#F8FAFC" font-size="12" font-weight="600" font-family="monospace">${bar.value}</text>`);
      parts.push(`<text x="${(bx + barW / 2).toFixed(1)}" y="${plotBottom + 20}" text-anchor="middle" fill="#CBD5E1" font-size="12" font-family="monospace">${escapeXml(bar.label)}</text>`);
    });
  } else if (spec.diagram) {
    const { nodes, edges } = spec.diagram;
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    parts.push(`<defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="#60A5FA"/></marker><marker id="arrow-off" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="#475569"/></marker></defs>`);
    for (const edge of edges) {
      const from = nodeMap.get(edge.from);
      const to = nodeMap.get(edge.to);
      if (!from || !to) continue;
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const len = Math.hypot(dx, dy) || 1;
      const r = 24;
      const x1 = from.x + (dx / len) * r;
      const y1 = from.y + (dy / len) * r;
      const x2 = to.x - (dx / len) * (r + 6);
      const y2 = to.y - (dy / len) * (r + 6);
      const stroke = edge.enabled ? '#60A5FA' : '#475569';
      const dash = edge.enabled ? '' : 'stroke-dasharray="5,5"';
      const marker = edge.enabled ? 'url(#arrow)' : 'url(#arrow-off)';
      parts.push(`<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${stroke}" stroke-width="2" ${dash} marker-end="${marker}" />`);
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2 - 8;
      parts.push(`<rect x="${(mx - 12).toFixed(1)}" y="${(my - 10).toFixed(1)}" width="24" height="16" rx="3" fill="#090F1E" />`);
      parts.push(`<text x="${mx.toFixed(1)}" y="${(my + 2).toFixed(1)}" text-anchor="middle" fill="${edge.enabled ? '#E2E8F0' : '#64748B'}" font-size="11" font-family="monospace">${edge.enabled ? edge.weight : 'X'}</text>`);
    }
    for (const node of nodes) {
      const fill = node.role === 'source' ? '#2563EB' : node.role === 'sink' ? '#7C3AED' : '#1E293B';
      parts.push(`<circle cx="${node.x}" cy="${node.y}" r="24" fill="${fill}" stroke="#CBD5E1" stroke-width="1.5" />`);
      parts.push(`<text x="${node.x}" y="${node.y + 4}" text-anchor="middle" fill="#F8FAFC" font-size="12" font-weight="600" font-family="monospace">${escapeXml(node.label)}</text>`);
    }
    parts.push(`<text x="20" y="${h - 16}" fill="#94A3B8" font-size="11" font-family="monospace">Solid edges: active with weight | Dashed edges (X): disabled</text>`);
  } else if (spec.relationship) {
    for (const c of spec.relationship.containers) {
      if (c.shape === 'square') {
        parts.push(`<rect x="${c.x - c.halfSize}" y="${c.y - c.halfSize}" width="${c.halfSize * 2}" height="${c.halfSize * 2}" rx="6" fill="rgba(30,41,59,0.45)" stroke="${COLOR_HEX[c.color]}" stroke-width="2.5" />`);
      } else {
        parts.push(`<circle cx="${c.x}" cy="${c.y}" r="${c.halfSize}" fill="rgba(30,41,59,0.45)" stroke="${COLOR_HEX[c.color]}" stroke-width="2.5" />`);
      }
    }
    for (const item of spec.relationship.items) {
      parts.push(renderShapeSvg(item.shape, item.x, item.y, item.r, COLOR_HEX[item.color]));
    }
  } else if (spec.sequence) {
    const frames = spec.sequence.frames;
    const panelW = Math.floor((w - 60) / frames.length) - 10;
    const panelH = 220;
    const startX = 30;
    const startY = 88;
    frames.forEach((frame, idx) => {
      const fx = startX + idx * (panelW + 14);
      parts.push(`<rect x="${fx}" y="${startY}" width="${panelW}" height="${panelH}" rx="6" fill="#0F172A" stroke="#334155" stroke-width="1.5" />`);
      parts.push(`<text x="${fx + panelW / 2}" y="${startY - 12}" text-anchor="middle" fill="#94A3B8" font-size="12" font-family="monospace">Step ${frame.step}</text>`);
      if (frame.missing) {
        parts.push(`<text x="${fx + panelW / 2}" y="${startY + panelH / 2 + 10}" text-anchor="middle" fill="#38BDF8" font-size="32" font-weight="700" font-family="monospace">?</text>`);
      } else {
        const cols = 3;
        const gap = Math.min(34, Math.floor((panelW - 24) / cols));
        const ox = fx + (panelW - (Math.min(cols, frame.count) - 1) * gap) / 2;
        const rows = Math.ceil(frame.count / cols);
        const oy = startY + (panelH - (rows - 1) * gap) / 2;
        for (let i = 0; i < frame.count; i++) {
          const r = Math.floor(i / cols);
          const c = i % cols;
          parts.push(renderShapeSvg(frame.shape, ox + c * gap, oy + r * gap, 10, COLOR_HEX[frame.color]));
        }
      }
    });
  }

  parts.push('</svg>');
  return parts.join('');
}

// ============================================================================
// Pure Node.js Zero-Dependency PNG Rasterizer (for server-side Gemini Vision)
// ============================================================================

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  const combined = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([lenBuf, combined, crcBuf]);
}

function encodeRgbaToPng(width: number, height: number, rgba: Uint8Array): Buffer {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * stride;
    raw[rowStart] = 0; // filter None
    const srcStart = y * width * 4;
    raw.set(rgba.subarray(srcStart, srcStart + width * 4), rowStart + 1);
  }

  const compressed = deflateSync(raw, { level: 6 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const BITMAP_FONT: Record<string, string[]> = {
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['01110', '10000', '11110', '10001', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11100', '10010', '10001', '10001', '10001', '10010', '11100'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01110'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  '?': ['01110', '10001', '00001', '00110', '00100', '00000', '00100'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
};

class BitmapCanvas {
  width: number;
  height: number;
  buf: Uint8Array;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.buf = new Uint8Array(width * height * 4);
    this.fillRect(0, 0, width, height, [9, 15, 30]);
  }

  setPixel(x: number, y: number, rgb: [number, number, number]) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= this.width || iy < 0 || iy >= this.height) return;
    const idx = (iy * this.width + ix) * 4;
    this.buf[idx] = rgb[0];
    this.buf[idx + 1] = rgb[1];
    this.buf[idx + 2] = rgb[2];
    this.buf[idx + 3] = 255;
  }

  fillRect(x: number, y: number, w: number, h: number, rgb: [number, number, number]) {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.width - 1, Math.ceil(x + w));
    const y1 = Math.min(this.height - 1, Math.ceil(y + h));
    for (let py = y0; py <= y1; py++) {
      for (let px = x0; px <= x1; px++) {
        const idx = (py * this.width + px) * 4;
        this.buf[idx] = rgb[0];
        this.buf[idx + 1] = rgb[1];
        this.buf[idx + 2] = rgb[2];
        this.buf[idx + 3] = 255;
      }
    }
  }

  strokeRect(x: number, y: number, w: number, h: number, rgb: [number, number, number], thickness = 2) {
    this.fillRect(x, y, w, thickness, rgb);
    this.fillRect(x, y + h - thickness, w, thickness, rgb);
    this.fillRect(x, y, thickness, h, rgb);
    this.fillRect(x + w - thickness, y, thickness, h, rgb);
  }

  drawLine(x1: number, y1: number, x2: number, y2: number, rgb: [number, number, number], thickness = 1, dashed = false) {
    const steps = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1), 1);
    for (let i = 0; i <= steps; i++) {
      if (dashed && Math.floor(i / 6) % 2 === 1) continue;
      const t = i / steps;
      const px = x1 + (x2 - x1) * t;
      const py = y1 + (y2 - y1) * t;
      for (let dx = -Math.floor(thickness / 2); dx <= Math.floor(thickness / 2); dx++) {
        for (let dy = -Math.floor(thickness / 2); dy <= Math.floor(thickness / 2); dy++) {
          this.setPixel(px + dx, py + dy, rgb);
        }
      }
    }
  }

  fillCircle(cx: number, cy: number, r: number, rgb: [number, number, number]) {
    const r2 = r * r;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy <= r2) {
          this.setPixel(cx + dx, cy + dy, rgb);
        }
      }
    }
  }

  strokeCircle(cx: number, cy: number, r: number, rgb: [number, number, number], thickness = 2) {
    const outer2 = r * r;
    const inner2 = (r - thickness) * (r - thickness);
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const d2 = dx * dx + dy * dy;
        if (d2 <= outer2 && d2 >= inner2) {
          this.setPixel(cx + dx, cy + dy, rgb);
        }
      }
    }
  }

  fillPolygon(pts: Array<[number, number]>, rgb: [number, number, number]) {
    let minY = this.height;
    let maxY = 0;
    for (const [, py] of pts) {
      if (py < minY) minY = Math.floor(py);
      if (py > maxY) maxY = Math.ceil(py);
    }
    for (let y = Math.max(0, minY); y <= Math.min(this.height - 1, maxY); y++) {
      const intersections: number[] = [];
      for (let i = 0; i < pts.length; i++) {
        const [x1, y1] = pts[i];
        const [x2, y2] = pts[(i + 1) % pts.length];
        if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
          const x = x1 + ((y - y1) * (x2 - x1)) / (y2 - y1);
          intersections.push(x);
        }
      }
      intersections.sort((a, b) => a - b);
      for (let i = 0; i < intersections.length; i += 2) {
        if (i + 1 >= intersections.length) break;
        const startX = Math.max(0, Math.floor(intersections[i]));
        const endX = Math.min(this.width - 1, Math.ceil(intersections[i + 1]));
        for (let x = startX; x <= endX; x++) {
          this.setPixel(x, y, rgb);
        }
      }
    }
  }

  drawShape(shape: ShapeKind, cx: number, cy: number, r: number, rgb: [number, number, number]) {
    if (shape === 'circle') {
      this.fillCircle(cx, cy, r, rgb);
      return;
    }
    if (shape === 'square') {
      this.fillRect(cx - r, cy - r, r * 2, r * 2, rgb);
      return;
    }
    const sides = shape === 'triangle' ? 3 : shape === 'diamond' ? 4 : shape === 'pentagon' ? 5 : 6;
    const scale = shape === 'triangle' || shape === 'diamond' ? 1.1 : 1.05;
    const pts: Array<[number, number]> = [];
    for (let i = 0; i < sides; i++) {
      const angle = ((-90 + (i * 360) / sides) * Math.PI) / 180;
      pts.push([cx + r * scale * Math.cos(angle), cy + r * scale * Math.sin(angle)]);
    }
    this.fillPolygon(pts, rgb);
  }

  drawText(text: string, x: number, y: number, rgb: [number, number, number], scale = 2) {
    const upper = text.toUpperCase();
    let cursorX = Math.round(x);
    for (const ch of upper) {
      const glyph = BITMAP_FONT[ch];
      if (glyph) {
        for (let row = 0; row < glyph.length; row++) {
          for (let col = 0; col < glyph[row].length; col++) {
            if (glyph[row][col] === '1') {
              this.fillRect(cursorX + col * scale, y + row * scale, scale, scale, rgb);
            }
          }
        }
      }
      cursorX += 6 * scale;
    }
  }
}

export function renderSpecToPngBase64(spec: TaskSpec): string {
  const w = spec.width || 640;
  const h = spec.height || 400;
  const canvas = new BitmapCanvas(w, h);

  // Subtle calibrated grid
  for (let gx = 40; gx < w; gx += 40) {
    canvas.drawLine(gx, 0, gx, h - 1, [23, 32, 51]);
  }
  for (let gy = 40; gy < h; gy += 40) {
    canvas.drawLine(0, gy, w - 1, gy, [23, 32, 51]);
  }

  if (spec.objects && (spec.category === 'object_counting' || spec.category === 'spatial_reasoning' || spec.category === 'shape_recognition')) {
    for (const obj of spec.objects) {
      canvas.drawShape(obj.shape, obj.x, obj.y, obj.r, COLOR_RGB[obj.color]);
      if (obj.label) {
        canvas.drawText(obj.label, obj.x - obj.label.length * 5, obj.y - 6, [248, 250, 252], 2);
      }
    }
  } else if (spec.pattern) {
    const { rows, cols, cells } = spec.pattern;
    const cellSize = Math.min(82, Math.floor((h - 70) / rows));
    const startX = Math.floor((w - cols * cellSize) / 2);
    const startY = Math.floor((h - rows * cellSize) / 2);
    for (const cell of cells) {
      const cx = startX + cell.col * cellSize + cellSize / 2;
      const cy = startY + cell.row * cellSize + cellSize / 2;
      const bx = startX + cell.col * cellSize + 4;
      const by = startY + cell.row * cellSize + 4;
      const bw = cellSize - 8;
      canvas.fillRect(bx, by, bw, bw, [15, 23, 42]);
      canvas.strokeRect(bx, by, bw, bw, [51, 65, 85], 2);
      if (cell.missing) {
        canvas.drawText('?', cx - 8, cy - 10, [56, 189, 248], 3);
      } else {
        canvas.drawShape(cell.shape, cx, cy, Math.floor(bw * 0.28), COLOR_RGB[cell.color]);
      }
    }
  } else if (spec.chart) {
    const { bars } = spec.chart;
    const plotLeft = 72;
    const plotRight = w - 36;
    const plotTop = 58;
    const plotBottom = h - 54;
    const plotH = plotBottom - plotTop;
    const plotW = plotRight - plotLeft;
    for (let tick = 0; tick <= 100; tick += 20) {
      const ty = plotBottom - (tick / 100) * plotH;
      canvas.drawLine(plotLeft, ty, plotRight, ty, [30, 41, 59]);
      canvas.drawText(String(tick), plotLeft - 42, ty - 6, [148, 163, 184], 2);
    }
    canvas.drawLine(plotLeft, plotTop, plotLeft, plotBottom, [100, 116, 139], 2);
    canvas.drawLine(plotLeft, plotBottom, plotRight, plotBottom, [100, 116, 139], 2);

    const slotW = plotW / bars.length;
    const barW = Math.min(54, slotW * 0.56);
    bars.forEach((bar, idx) => {
      const bx = plotLeft + idx * slotW + (slotW - barW) / 2;
      const bh = (bar.value / 100) * plotH;
      const by = plotBottom - bh;
      canvas.fillRect(bx, by, barW, bh, COLOR_RGB[bar.color]);
      const valStr = String(bar.value);
      canvas.drawText(valStr, bx + barW / 2 - valStr.length * 6, by - 18, [248, 250, 252], 2);
      canvas.drawText(bar.label, bx + barW / 2 - bar.label.length * 6, plotBottom + 12, [203, 213, 225], 2);
    });
  } else if (spec.diagram) {
    const { nodes, edges } = spec.diagram;
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    for (const edge of edges) {
      const from = nodeMap.get(edge.from);
      const to = nodeMap.get(edge.to);
      if (!from || !to) continue;
      canvas.drawLine(from.x, from.y, to.x, to.y, edge.enabled ? [96, 165, 250] : [71, 85, 105], 2, !edge.enabled);
      const mx = (from.x + to.x) / 2;
      const my = (from.y + to.y) / 2 - 10;
      canvas.fillRect(mx - 12, my - 4, 24, 18, [9, 15, 30]);
      canvas.drawText(edge.enabled ? String(edge.weight) : 'X', mx - 6, my, edge.enabled ? [226, 232, 240] : [100, 116, 139], 2);
    }
    for (const node of nodes) {
      const rgb: [number, number, number] = node.role === 'source' ? [37, 99, 235] : node.role === 'sink' ? [124, 58, 237] : [30, 41, 59];
      canvas.fillCircle(node.x, node.y, 24, rgb);
      canvas.strokeCircle(node.x, node.y, 24, [203, 213, 225], 2);
      canvas.drawText(node.label, node.x - node.label.length * 6, node.y - 7, [248, 250, 252], 2);
    }
  } else if (spec.relationship) {
    for (const c of spec.relationship.containers) {
      if (c.shape === 'square') {
        canvas.strokeRect(c.x - c.halfSize, c.y - c.halfSize, c.halfSize * 2, c.halfSize * 2, COLOR_RGB[c.color], 3);
      } else {
        canvas.strokeCircle(c.x, c.y, c.halfSize, COLOR_RGB[c.color], 3);
      }
    }
    for (const item of spec.relationship.items) {
      canvas.drawShape(item.shape, item.x, item.y, item.r, COLOR_RGB[item.color]);
    }
  } else if (spec.sequence) {
    const frames = spec.sequence.frames;
    const panelW = Math.floor((w - 60) / frames.length) - 10;
    const panelH = 220;
    const startX = 30;
    const startY = 88;
    frames.forEach((frame, idx) => {
      const fx = startX + idx * (panelW + 14);
      canvas.fillRect(fx, startY, panelW, panelH, [15, 23, 42]);
      canvas.strokeRect(fx, startY, panelW, panelH, [51, 65, 85], 2);
      canvas.drawText(`S${frame.step}`, fx + panelW / 2 - 12, startY - 22, [148, 163, 184], 2);
      if (frame.missing) {
        canvas.drawText('?', fx + panelW / 2 - 8, startY + panelH / 2 - 12, [56, 189, 248], 3);
      } else {
        const cols = 3;
        const gap = Math.min(34, Math.floor((panelW - 24) / cols));
        const ox = fx + (panelW - (Math.min(cols, frame.count) - 1) * gap) / 2;
        const rows = Math.ceil(frame.count / cols);
        const oy = startY + (panelH - (rows - 1) * gap) / 2;
        for (let i = 0; i < frame.count; i++) {
          const r = Math.floor(i / cols);
          const c = i % cols;
          canvas.drawShape(frame.shape, ox + c * gap, oy + r * gap, 10, COLOR_RGB[frame.color]);
        }
      }
    });
  }

  return encodeRgbaToPng(w, h, canvas.buf).toString('base64');
}
