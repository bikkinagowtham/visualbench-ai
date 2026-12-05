import { GoogleGenAI, Type, type GenerateContentResponse } from '@google/genai';
import { getDefaultModelId, getSupportedModels, isGeminiConfigured, SERVER_CONFIG } from './config.ts';
import type { ValidatedImage } from './security.ts';

export type VisionAnalysisMode =
  | 'image_understanding'
  | 'object_identification'
  | 'visual_qa'
  | 'relationship_analysis'
  | 'chart_interpretation'
  | 'diagram_explanation'
  | 'document_understanding'
  | 'pattern_recognition'
  | 'image_comparison'
  | 'image_summarization';

const MODE_INSTRUCTIONS: Record<VisionAnalysisMode, string> = {
  image_understanding: 'Provide a comprehensive, structured analysis of the scene, primary subjects, visual context, and notable details.',
  object_identification: 'Identify and inventory distinct objects, shapes, labels, colors, and approximate relative positions visible in the image.',
  visual_qa: 'Answer the user question directly and precisely based strictly on visual evidence in the image.',
  relationship_analysis: 'Analyze spatial, structural, containment, and functional relationships between elements in the image.',
  chart_interpretation: 'Extract axes, series labels, exact data values, trends, extrema, and quantitative comparisons from the chart or graph.',
  diagram_explanation: 'Explain components, directional flow, connections, labels, and system logic shown in the technical diagram.',
  document_understanding: 'Extract key text blocks, tabular values, headings, and structured information from the document image.',
  pattern_recognition: 'Identify recurring visual patterns, symmetries, progressions, anomalies, or governing structural rules.',
  image_comparison: 'Compare Image 1 and Image 2 systematically: list shared visual elements, key differences, structural changes, and quantitative deltas.',
  image_summarization: 'Produce a concise, high-signal executive summary of the visual content and its core takeaway.',
};

const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  es: 'Spanish',
  fr: 'French',
  de: 'German',
  ja: 'Japanese',
  hi: 'Hindi',
  zh: 'Chinese (Simplified)',
};

function createClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new GeminiApiError(
      'GEMINI_API_KEY is not configured. Please set GEMINI_API_KEY in Settings > Secrets.',
      400,
      'API_KEY_MISSING',
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export class GeminiApiError extends Error {
  statusCode: number;
  code: string;

  constructor(message: string, statusCode = 500, code = 'GEMINI_ERROR') {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

function validateModelChoice(requested?: string): string {
  const supported = getSupportedModels();
  if (requested && supported.some((m) => m.id === requested)) {
    return requested;
  }
  return getDefaultModelId();
}

export function safeParseModelJson<T>(rawText: string | undefined): T {
  let cleaned = (rawText || '').trim();
  if (!cleaned) {
    throw new GeminiApiError('Model returned an empty response instead of valid JSON.', 502, 'INVALID_STRUCTURED_OUTPUT');
  }
  // Strip optional markdown code fences if a model wraps JSON output
  const fenceMatch = cleaned.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim();
  }
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const objMatch = cleaned.match(/\{[\s\S]*\}/);
    if (objMatch) {
      try {
        return JSON.parse(objMatch[0]) as T;
      } catch {
        // Fall through to explicit error
      }
    }
    throw new GeminiApiError('Model returned malformed JSON output.', 502, 'INVALID_STRUCTURED_OUTPUT');
  }
}

export async function withRetryAndTimeout<T>(
  fn: () => Promise<T>,
  maxRetries = 2,
  timeoutMs = SERVER_CONFIG.requestTimeoutMs,
): Promise<T> {
  let attempt = 0;
  let lastError: unknown;

  while (attempt <= maxRetries) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new GeminiApiError('Gemini API request timed out.', 504, 'TIMEOUT')),
          timeoutMs,
        );
      });
      const result = await Promise.race([fn(), timeoutPromise]);
      return result;
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient = msg.includes('429') || msg.includes('503') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('UNAVAILABLE');
      if (!isTransient || attempt === maxRetries) {
        break;
      }
      const backoffMs = 600 * Math.pow(2, attempt);
      await new Promise((r) => setTimeout(r, backoffMs));
      attempt++;
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  }

  if (lastError instanceof GeminiApiError) {
    throw lastError;
  }
  const message = lastError instanceof Error ? lastError.message : 'Unexpected Gemini API failure.';
  if (message.includes('PERMISSION_DENIED') || message.includes('API_KEY_INVALID') || message.includes('403')) {
    throw new GeminiApiError('Gemini API key is invalid or lacks permission. Verify your key in Settings > Secrets.', 403, 'PERMISSION_DENIED');
  }
  if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
    throw new GeminiApiError('Gemini API quota exhausted for the selected model. Try a standard-tier model or upgrade your key in Settings > Secrets.', 429, 'RESOURCE_EXHAUSTED');
  }
  if (message.includes('NOT_FOUND') || message.includes('404')) {
    throw new GeminiApiError('Configured Gemini model was not found or requires a different tier. Try another supported model.', 404, 'MODEL_NOT_FOUND');
  }
  throw new GeminiApiError(message, 502, 'UPSTREAM_ERROR');
}

export interface VisionAnalysisOutput {
  mode: VisionAnalysisMode;
  model: string;
  language: string;
  summary: string;
  answer: string;
  objects: string[];
  relationships: string[];
  insights: string[];
  confidenceNotes: string;
  latencyMs: number;
}

export async function analyzeVisionImages(params: {
  images: ValidatedImage[];
  mode: VisionAnalysisMode;
  prompt: string;
  model?: string;
  language?: string;
}): Promise<VisionAnalysisOutput> {
  const start = Date.now();
  const ai = createClient();
  const model = validateModelChoice(params.model);
  const langCode = params.language && LANGUAGE_NAMES[params.language] ? params.language : 'en';
  const langName = LANGUAGE_NAMES[langCode];

  const parts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> = params.images.map((img) => ({
    inlineData: {
      mimeType: img.mimeType,
      data: img.base64Data,
    },
  }));

  const modeInstruction = MODE_INSTRUCTIONS[params.mode] || MODE_INSTRUCTIONS.image_understanding;
  const userQuestion = params.prompt.trim() || 'Analyze the provided visual input thoroughly.';

  parts.push({
    text: `Task Mode: ${params.mode}\nInstructions: ${modeInstruction}\nUser Query: ${userQuestion}\nOutput Language: ${langName}. Respond strictly in ${langName} with valid JSON matching the schema.`,
  });

  const response: GenerateContentResponse = await withRetryAndTimeout(() =>
    ai.models.generateContent({
      model,
      contents: { parts },
      config: {
        systemInstruction:
          'You are a precision computer vision analysis engine inside VISUALBENCH AI. Report only directly observable visual facts. Do not invent unseen text or numbers.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: { type: Type.STRING, description: 'Concise overview of the visual input.' },
            answer: { type: Type.STRING, description: 'Direct answer to the user query or mode objective.' },
            objects: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Key detected objects, components, or chart series.',
            },
            relationships: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Observed spatial, structural, or comparative relationships.',
            },
            insights: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Quantitative measurements, pattern rules, or document takeaways.',
            },
            confidenceNotes: {
              type: Type.STRING,
              description: 'Any visual ambiguities, low-resolution caveats, or verification notes.',
            },
          },
          required: ['summary', 'answer', 'objects', 'relationships', 'insights', 'confidenceNotes'],
        },
      },
    }),
  );

  const parsed = safeParseModelJson<Partial<VisionAnalysisOutput>>(response.text);

  return {
    mode: params.mode,
    model,
    language: langCode,
    summary: String(parsed.summary || '').trim(),
    answer: String(parsed.answer || '').trim(),
    objects: Array.isArray(parsed.objects) ? parsed.objects.map(String) : [],
    relationships: Array.isArray(parsed.relationships) ? parsed.relationships.map(String) : [],
    insights: Array.isArray(parsed.insights) ? parsed.insights.map(String) : [],
    confidenceNotes: String(parsed.confidenceNotes || '').trim(),
    latencyMs: Date.now() - start,
  };
}

export async function evaluateTaskWithGemini(params: {
  imageBase64Png: string;
  question: string;
  options?: string[];
  model?: string;
}): Promise<{ answer: string; reasoningBrief: string; latencyMs: number; model: string }> {
  const start = Date.now();
  const ai = createClient();
  const model = validateModelChoice(params.model);

  const optionsText =
    params.options && params.options.length > 0
      ? `\nValid Choices: ${params.options.join(' | ')}`
      : '';

  const response: GenerateContentResponse = await withRetryAndTimeout(() =>
    ai.models.generateContent({
      model,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: 'image/png',
              data: params.imageBase64Png,
            },
          },
          {
            text: `Question: ${params.question}${optionsText}\nReturn JSON with "answer" (exact concise value only, e.g., integer or exact option) and "reasoningBrief" (1-2 sentences explaining how you read the image).`,
          },
        ],
      },
      config: {
        systemInstruction:
          'You are being evaluated on a strict visual reasoning benchmark. Inspect the image carefully and give the exact concise answer in the "answer" field.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            answer: { type: Type.STRING, description: 'Exact concise final answer only.' },
            reasoningBrief: { type: Type.STRING, description: 'Brief 1-2 sentence visual observation.' },
          },
          required: ['answer', 'reasoningBrief'],
        },
      },
    }),
  );

  const parsed = safeParseModelJson<{ answer?: string; reasoningBrief?: string }>(response.text);
  return {
    answer: String(parsed.answer ?? '').trim(),
    reasoningBrief: String(parsed.reasoningBrief ?? '').trim(),
    latencyMs: Date.now() - start,
    model,
  };
}

export async function askResearchAssistant(params: {
  prompt: string;
  contextSummary: string;
  model?: string;
  language?: string;
}): Promise<{ responseText: string; model: string; latencyMs: number }> {
  const start = Date.now();
  const ai = createClient();
  const model = validateModelChoice(params.model);
  const langName = LANGUAGE_NAMES[params.language || 'en'] || 'English';

  const response: GenerateContentResponse = await withRetryAndTimeout(() =>
    ai.models.generateContent({
      model,
      contents: `Database Telemetry & Benchmark Context:\n${params.contextSummary}\n\nResearcher Question:\n${params.prompt}\n\nRespond clearly in ${langName}. Cite only exact numbers present in the Database Telemetry above. Clearly distinguish measured facts from suggested next experiments.`,
      config: {
        systemInstruction:
          'You are the VISUALBENCH AI Research Assistant. Help researchers interpret benchmark runs, error taxonomies, validation failures, and evaluation metrics using strictly the grounded database records provided. Never invent metrics.',
      },
    }),
  );

  return {
    responseText: (response.text || '').trim(),
    model,
    latencyMs: Date.now() - start,
  };
}

export { isGeminiConfigured };
