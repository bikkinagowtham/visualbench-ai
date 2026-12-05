import { GoogleGenAI, Type, type GenerateContentResponse } from '@google/genai';
import { getDefaultModelId, getExternalProviders, getSupportedModels, SERVER_CONFIG } from './config.ts';
import { GeminiApiError, safeParseModelJson, withRetryAndTimeout } from './geminiService.ts';
import type { BoundingBox, InfraCategory, PolygonAnnotation } from './types.ts';

export interface InfraInspectionResult {
  model: string;
  provider: string;
  category: InfraCategory;
  severity: number;
  confidence: number;
  isUncertain: boolean;
  summary: string;
  bboxes: BoundingBox[];
  polygons: PolygonAnnotation[];
  comparisonDifferences: string[];
  latencyMs: number;
}

export interface InfraTaskEvalPrediction {
  model: string;
  provider: string;
  predictedCategory: string | null;
  predictedSeverity: number | null;
  predictedBboxes: BoundingBox[];
  predictedText: string | null;
  confidence: number | null;
  reasoningBrief: string;
  isValidStructuredOutput: boolean;
  apiFailed: boolean;
  latencyMs: number;
}

const VALID_INFRA_CATEGORIES: InfraCategory[] = [
  'potholes',
  'road_cracks',
  'damaged_sidewalks',
  'blocked_pedestrian_ramps',
  'faded_road_markings',
  'surface_deterioration',
  'damaged_pedestrian_infrastructure',
];

function getGeminiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new GeminiApiError(
      'GEMINI_API_KEY is not configured. Add it in Settings > Secrets to run live multimodal evaluations.',
      400,
      'API_KEY_MISSING',
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function normalizeInfraCategory(raw: string): InfraCategory {
  const clean = (raw || '').toLowerCase().trim().replace(/[\s-]+/g, '_');
  if ((VALID_INFRA_CATEGORIES as string[]).includes(clean)) {
    return clean as InfraCategory;
  }
  if (clean.includes('pothole')) return 'potholes';
  if (clean.includes('crack')) return 'road_cracks';
  if (clean.includes('sidewalk')) return 'damaged_sidewalks';
  if (clean.includes('ramp')) return 'blocked_pedestrian_ramps';
  if (clean.includes('marking') || clean.includes('crosswalk')) return 'faded_road_markings';
  if (clean.includes('pedestrian')) return 'damaged_pedestrian_infrastructure';
  return 'surface_deterioration';
}

function clampCoord(v: unknown, fallback = 0): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(1000, Math.round(n)));
}

export async function inspectInfrastructureImages(params: {
  images: Array<{ mimeType: string; base64Data: string }>;
  model?: string;
  prompt?: string;
  language?: string;
}): Promise<InfraInspectionResult> {
  const start = Date.now();
  const supported = getSupportedModels();
  const selected = supported.find((m) => m.id === params.model) || supported.find((m) => m.id === getDefaultModelId()) || supported[0];

  if (selected.adapterType === 'external_http') {
    return callExternalInspectionAdapter(selected.id, params, start);
  }

  const ai = getGeminiClient();
  const parts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> = params.images.map((img) => ({
    inlineData: { mimeType: img.mimeType, data: img.base64Data },
  }));

  const isComparison = params.images.length > 1;
  parts.push({
    text: `Inspect this road/pedestrian infrastructure image${isComparison ? ' pair' : ''}.
Categories allowed: ${VALID_INFRA_CATEGORIES.join(', ')}.
Severity scale: 1 (Minor superficial wear) to 5 (Critical structural or ADA hazard).
Bounding boxes and polygon vertices must use normalized coordinates [0..1000] where (0,0) is top-left and (1000,1000) is bottom-right.
Language: ${params.language || 'en'}.
Additional instructions: ${params.prompt || 'Detect all infrastructure defects, estimate severity, and provide localization boxes and polygons.'}`,
  });

  const response: GenerateContentResponse = await withRetryAndTimeout(() =>
    ai.models.generateContent({
      model: selected.id,
      contents: { parts },
      config: {
        systemInstruction:
          'You are an infrastructure computer vision inspection model. Return strictly observable detections, calibrated confidence [0..1], and normalized [0..1000] bounding boxes and polygon outlines. Flag uncertainty honestly when defects are blurry, occluded, or borderline.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            category: { type: Type.STRING },
            severity: { type: Type.INTEGER },
            confidence: { type: Type.NUMBER },
            isUncertain: { type: Type.BOOLEAN },
            summary: { type: Type.STRING },
            detections: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  label: { type: Type.STRING },
                  confidence: { type: Type.NUMBER },
                  ymin: { type: Type.INTEGER },
                  xmin: { type: Type.INTEGER },
                  ymax: { type: Type.INTEGER },
                  xmax: { type: Type.INTEGER },
                  polygon: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        x: { type: Type.INTEGER },
                        y: { type: Type.INTEGER },
                      },
                      required: ['x', 'y'],
                    },
                  },
                },
                required: ['label', 'confidence', 'ymin', 'xmin', 'ymax', 'xmax'],
              },
            },
            comparisonDifferences: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: ['category', 'severity', 'confidence', 'isUncertain', 'summary', 'detections'],
        },
      },
    }),
  );

  const parsed = safeParseModelJson<{
    category?: string;
    severity?: number;
    confidence?: number;
    isUncertain?: boolean;
    summary?: string;
    detections?: Array<{
      label?: string;
      confidence?: number;
      ymin?: number;
      xmin?: number;
      ymax?: number;
      xmax?: number;
      polygon?: Array<{ x?: number; y?: number }>;
    }>;
    comparisonDifferences?: string[];
  }>(response.text);

  const category = normalizeInfraCategory(parsed.category || '');
  const confidence = Math.max(0, Math.min(1, Number(parsed.confidence ?? 0.5)));
  const severity = Math.max(1, Math.min(5, Math.round(Number(parsed.severity ?? 3))));
  const detections = Array.isArray(parsed.detections) ? parsed.detections : [];

  const bboxes: BoundingBox[] = detections.map((d, idx) => ({
    id: `ai_box_${idx + 1}`,
    label: normalizeInfraCategory(d.label || category),
    ymin: clampCoord(d.ymin, 100),
    xmin: clampCoord(d.xmin, 100),
    ymax: clampCoord(d.ymax, 600),
    xmax: clampCoord(d.xmax, 600),
    confidence: Math.max(0, Math.min(1, Number(d.confidence ?? confidence))),
  }));

  const polygons: PolygonAnnotation[] = detections
    .filter((d) => Array.isArray(d.polygon) && d.polygon.length >= 3)
    .map((d, idx) => ({
      id: `ai_poly_${idx + 1}`,
      label: normalizeInfraCategory(d.label || category),
      points: d.polygon!.map((pt) => ({ x: clampCoord(pt.x), y: clampCoord(pt.y) })),
      confidence: Math.max(0, Math.min(1, Number(d.confidence ?? confidence))),
    }));

  return {
    model: selected.id,
    provider: selected.provider,
    category,
    severity,
    confidence: Number(confidence.toFixed(3)),
    isUncertain: Boolean(parsed.isUncertain || confidence < 0.6),
    summary: String(parsed.summary || '').trim(),
    bboxes,
    polygons,
    comparisonDifferences: Array.isArray(parsed.comparisonDifferences) ? parsed.comparisonDifferences.map(String) : [],
    latencyMs: Date.now() - start,
  };
}

export async function evaluateInfraTaskWithAdapter(params: {
  images: Array<{ mimeType: string; base64Data: string }>;
  taskFamily: string;
  question: string;
  options?: string[];
  modelId: string;
  promptVersion?: string;
}): Promise<InfraTaskEvalPrediction> {
  const start = Date.now();
  const supported = getSupportedModels();
  const selected = supported.find((m) => m.id === params.modelId) || supported[0];

  if (selected.adapterType === 'external_http') {
    try {
      const insp = await callExternalInspectionAdapter(selected.id, { images: params.images, prompt: params.question }, start);
      return {
        model: selected.id,
        provider: selected.provider,
        predictedCategory: insp.category,
        predictedSeverity: insp.severity,
        predictedBboxes: insp.bboxes,
        predictedText: insp.category,
        confidence: insp.confidence,
        reasoningBrief: insp.summary,
        isValidStructuredOutput: true,
        apiFailed: false,
        latencyMs: insp.latencyMs,
      };
    } catch (err) {
      return {
        model: selected.id,
        provider: selected.provider,
        predictedCategory: null,
        predictedSeverity: null,
        predictedBboxes: [],
        predictedText: null,
        confidence: null,
        reasoningBrief: err instanceof Error ? err.message : 'External adapter error.',
        isValidStructuredOutput: false,
        apiFailed: true,
        latencyMs: Date.now() - start,
      };
    }
  }

  try {
    const ai = getGeminiClient();
    const parts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> = params.images.map((img) => ({
      inlineData: { mimeType: img.mimeType, data: img.base64Data },
    }));

    const optionsStr = params.options && params.options.length > 0 ? `\nAllowed options: ${params.options.join(', ')}` : '';
    parts.push({
      text: `Prompt Version: ${params.promptVersion || 'v2.0'}\nTask Family: ${params.taskFamily}\nQuestion: ${params.question}${optionsStr}\nReturn strict JSON matching the schema. For bounding boxes use [0..1000] normalized coordinates.`,
    });

    const response: GenerateContentResponse = await withRetryAndTimeout(() =>
      ai.models.generateContent({
        model: selected.id,
        contents: { parts },
        config: {
          systemInstruction:
            'You are being evaluated on a real-world road and pedestrian infrastructure benchmark. Respond concisely and strictly follow the JSON output schema.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              predictedCategory: { type: Type.STRING },
              predictedSeverity: { type: Type.INTEGER },
              predictedText: { type: Type.STRING },
              confidence: { type: Type.NUMBER },
              reasoningBrief: { type: Type.STRING },
              bboxes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    label: { type: Type.STRING },
                    confidence: { type: Type.NUMBER },
                    ymin: { type: Type.INTEGER },
                    xmin: { type: Type.INTEGER },
                    ymax: { type: Type.INTEGER },
                    xmax: { type: Type.INTEGER },
                  },
                  required: ['label', 'ymin', 'xmin', 'ymax', 'xmax'],
                },
              },
            },
            required: ['predictedText', 'confidence', 'reasoningBrief'],
          },
        },
      }),
    );

    const parsed = safeParseModelJson<{
      predictedCategory?: string;
      predictedSeverity?: number;
      predictedText?: string;
      confidence?: number;
      reasoningBrief?: string;
      bboxes?: Array<{
        label?: string;
        confidence?: number;
        ymin?: number;
        xmin?: number;
        ymax?: number;
        xmax?: number;
      }>;
    }>(response.text);

    const bboxes: BoundingBox[] = Array.isArray(parsed.bboxes)
      ? parsed.bboxes.map((b, idx) => ({
          id: `pred_${idx + 1}`,
          label: normalizeInfraCategory(b.label || parsed.predictedCategory || ''),
          ymin: clampCoord(b.ymin),
          xmin: clampCoord(b.xmin),
          ymax: clampCoord(b.ymax),
          xmax: clampCoord(b.xmax),
          confidence: Math.max(0, Math.min(1, Number(b.confidence ?? parsed.confidence ?? 0.5))),
        }))
      : [];

    const hasCategory = Boolean(parsed.predictedCategory);
    const hasSeverity = parsed.predictedSeverity != null && Number.isFinite(Number(parsed.predictedSeverity));

    return {
      model: selected.id,
      provider: selected.provider,
      predictedCategory: hasCategory ? normalizeInfraCategory(parsed.predictedCategory!) : null,
      predictedSeverity: hasSeverity ? Math.max(1, Math.min(5, Math.round(Number(parsed.predictedSeverity)))) : null,
      predictedBboxes: bboxes,
      predictedText: parsed.predictedText ? String(parsed.predictedText).trim() : null,
      confidence: parsed.confidence != null ? Math.max(0, Math.min(1, Number(parsed.confidence))) : null,
      reasoningBrief: String(parsed.reasoningBrief || '').trim(),
      isValidStructuredOutput: true,
      apiFailed: false,
      latencyMs: Date.now() - start,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Evaluation call failed.';
    if (err instanceof GeminiApiError && err.code === 'API_KEY_MISSING') {
      throw err;
    }
    return {
      model: selected.id,
      provider: selected.provider,
      predictedCategory: null,
      predictedSeverity: null,
      predictedBboxes: [],
      predictedText: null,
      confidence: null,
      reasoningBrief: msg,
      isValidStructuredOutput: false,
      apiFailed: err instanceof GeminiApiError ? err.code !== 'INVALID_STRUCTURED_OUTPUT' : true,
      latencyMs: Date.now() - start,
    };
  }
}

async function callExternalInspectionAdapter(
  providerId: string,
  params: { images: Array<{ mimeType: string; base64Data: string }>; prompt?: string },
  startTime: number,
): Promise<InfraInspectionResult> {
  const providers = getExternalProviders();
  const cfg = providers.find((p) => p.id === providerId);
  if (!cfg) {
    throw new GeminiApiError(`External provider "${providerId}" not found in ADDITIONAL_MODEL_API_KEYS.`, 400, 'PROVIDER_MISSING');
  }
  const url = new URL(cfg.endpoint);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new GeminiApiError('External provider endpoint must use http or https.', 400, 'INVALID_ENDPOINT');
  }

  const res = await fetch(cfg.endpoint, {
    method: 'POST',
    signal: AbortSignal.timeout(SERVER_CONFIG.requestTimeoutMs),
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cfg.apiKey}`,
    },
    body: JSON.stringify({
      model: cfg.id,
      prompt: params.prompt || 'Classify and localize road/pedestrian infrastructure defects.',
      images: params.images.map((im) => `data:${im.mimeType};base64,${im.base64Data}`),
    }),
  });
  if (!res.ok) {
    throw new GeminiApiError(`External provider responded with HTTP ${res.status}.`, 502, 'EXTERNAL_PROVIDER_ERROR');
  }
  const data = (await res.json()) as Partial<InfraInspectionResult>;
  return {
    model: cfg.id,
    provider: cfg.provider,
    category: normalizeInfraCategory(String(data.category || '')),
    severity: Math.max(1, Math.min(5, Math.round(Number(data.severity ?? 3)))),
    confidence: Math.max(0, Math.min(1, Number(data.confidence ?? 0.5))),
    isUncertain: Boolean(data.isUncertain),
    summary: String(data.summary || ''),
    bboxes: Array.isArray(data.bboxes) ? data.bboxes : [],
    polygons: Array.isArray(data.polygons) ? data.polygons : [],
    comparisonDifferences: Array.isArray(data.comparisonDifferences) ? data.comparisonDifferences : [],
    latencyMs: Date.now() - startTime,
  };
}
