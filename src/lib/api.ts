import type {
  AnalyticsSummary,
  AnnotationRecord,
  AnnotationReviewRecord,
  BenchmarkResultItem,
  BenchmarkRunRecord,
  BoundingBox,
  DatasetBiasReport,
  DatasetRecord,
  DatasetSplit,
  ExperimentRecord,
  ExperimentResultRecord,
  InfraCategory,
  InfraImageRecord,
  InfraInspectionResult,
  LeaderboardEntry,
  ModelOption,
  PaginatedInfraImagesResponse,
  PolygonAnnotation,
  ResearchReportData,
  TaskCategory,
  TaskRecord,
  UserSettingsRecord,
  ValidationReport,
  VisionAnalysisMode,
  VisionAnalysisOutput,
} from '../types';

interface CacheEntry {
  expiresAt: number;
  data: unknown;
}

const GET_CACHE_TTL_MS = 4000;
const getCache = new Map<string, CacheEntry>();
const inFlightGets = new Map<string, Promise<unknown>>();

export function clearApiCache() {
  getCache.clear();
  inFlightGets.clear();
}

interface RequestOptions extends RequestInit {
  timeoutMs?: number;
  skipCache?: boolean;
}

async function requestJson<T>(url: string, options?: RequestOptions): Promise<T> {
  const method = (options?.method || 'GET').toUpperCase();
  const canCache = method === 'GET' && !options?.skipCache && !options?.signal;

  if (canCache) {
    const cached = getCache.get(url);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data as T;
    }
    const existing = inFlightGets.get(url);
    if (existing) {
      return existing as Promise<T>;
    }
  }

  const execute = async (): Promise<T> => {
    const controller = new AbortController();
    const timeoutMs = options?.timeoutMs ?? 30000;
    const timeoutId = setTimeout(() => controller.abort(new Error('Request timed out')), timeoutMs);

    const externalSignal = options?.signal;
    const onExternalAbort = () => controller.abort(externalSignal?.reason);
    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort(externalSignal.reason);
      } else {
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }

    try {
      const res = await fetch(url, {
        ...options,
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json', ...(options?.headers || {}) },
      });
      const data = (await res.json().catch(() => ({}))) as T & { error?: string; code?: string };
      if (!res.ok) {
        const err = new Error(data.error || `Request failed with status ${res.status}`);
        (err as Error & { code?: string }).code = data.code;
        throw err;
      }
      if (method !== 'GET') {
        clearApiCache();
      } else if (canCache) {
        getCache.set(url, { expiresAt: Date.now() + GET_CACHE_TTL_MS, data });
      }
      return data;
    } catch (err) {
      if (controller.signal.aborted && !externalSignal?.aborted) {
        throw new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s. Please try again.`);
      }
      throw err;
    } finally {
      clearTimeout(timeoutId);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  };

  if (canCache) {
    const promise = execute().finally(() => {
      inFlightGets.delete(url);
    });
    inFlightGets.set(url, promise);
    return promise;
  }

  return execute();
}

export const api = {
  getModelsConfig: () =>
    requestJson<{
      models: ModelOption[];
      defaultModel: string;
      geminiConfigured: boolean;
      externalProvidersCount?: number;
      maxUploadBytes: number;
      allowedMimeTypes: string[];
    }>('/api/config/models'),

  getSampleImage: (key: string) =>
    requestJson<{ key: string; mimeType: string; dataUrl: string }>(`/api/sample-image/${key}`),

  // Infrastructure Image Intelligence
  getInfraImages: (params?: Record<string, string | number | undefined>, signal?: AbortSignal) => {
    const qs = new URLSearchParams();
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        if (v !== undefined && v !== '') qs.set(k, String(v));
      }
    }
    return requestJson<PaginatedInfraImagesResponse>(`/api/infra/images?${qs.toString()}`, { signal });
  },

  uploadInfraImages: (payload: {
    datasetId: string;
    images: Array<{
      dataUrl: string;
      mimeType: string;
      filename: string;
      title: string;
      category: InfraCategory;
      split: DatasetSplit;
      tags: string[];
      clientMetrics?: {
        dhash: string;
        blurScore: number;
        brightness: number;
        contrast: number;
        width: number;
        height: number;
      };
    }>;
  }) =>
    requestJson<{ uploadedCount: number; duplicatesCount: number; images: InfraImageRecord[] }>('/api/infra/images', {
      method: 'POST',
      timeoutMs: 60000,
      body: JSON.stringify(payload),
    }),

  updateInfraImage: (
    id: string,
    patch: { split?: DatasetSplit; category?: InfraCategory; tags?: string[]; title?: string },
  ) =>
    requestJson<{ image: InfraImageRecord }>(`/api/infra/images/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  checkImageSimilarity: (payload: { imageAId?: string; imageBId?: string; datasetId?: string; targetImageId?: string }) =>
    requestJson<{
      imageAId?: string;
      imageBId?: string;
      exactShaMatch?: boolean;
      dhashSimilarityPct?: number;
      isNearDuplicate?: boolean;
      matches?: Array<{
        imageId: string;
        title: string;
        category: InfraCategory;
        exactShaMatch: boolean;
        similarityPct: number;
      }>;
    }>('/api/infra/similarity', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  inspectInfraImages: (payload: {
    imageIds?: string[];
    images?: Array<{ dataUrl: string; mimeType: string }>;
    model?: string;
    prompt?: string;
    language?: string;
    saveAnnotation?: boolean;
  }) =>
    requestJson<{ inspection: InfraInspectionResult; savedAnnotation: AnnotationRecord | null }>('/api/infra/inspect', {
      method: 'POST',
      timeoutMs: 90000,
      body: JSON.stringify(payload),
    }),

  // Ground Truth & Annotations
  getAnnotations: (imageId?: string) =>
    requestJson<{ annotations: AnnotationRecord[] }>(imageId ? `/api/annotations?imageId=${imageId}` : '/api/annotations'),

  getImageAnnotationsDetail: (imageId: string, signal?: AbortSignal) =>
    requestJson<{ image: InfraImageRecord; annotations: AnnotationRecord[]; reviews: AnnotationReviewRecord[] }>(
      `/api/infra/images/${imageId}/annotations`,
      { signal },
    ),

  createAnnotation: (payload: {
    imageId: string;
    annotatorName: string;
    source?: 'human' | 'ai_prediction';
    category: InfraCategory;
    severity: number;
    confidence?: number;
    bboxes: BoundingBox[];
    polygons: PolygonAnnotation[];
    notes: string;
    approveAsGroundTruth?: boolean;
  }) =>
    requestJson<{ annotation: AnnotationRecord }>('/api/annotations', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  reviewAnnotation: (
    annotationId: string,
    payload: {
      decision: 'approved' | 'rejected' | 'disagreement_flagged';
      reviewerName: string;
      disagreementReason?: string;
    },
  ) =>
    requestJson<{ review: AnnotationReviewRecord; annotation: AnnotationRecord }>(
      `/api/annotations/${annotationId}/review`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  getAnnotationReviews: (imageId?: string) =>
    requestJson<{ reviews: AnnotationReviewRecord[] }>(
      imageId ? `/api/annotation-reviews?imageId=${imageId}` : '/api/annotation-reviews',
    ),

  // Visual Task Factory (A-E)
  generateInfraTasks: (payload: {
    datasetId: string;
    imageIds?: string[];
    families?: Array<'A_classification' | 'B_detection' | 'C_severity' | 'D_spatial' | 'E_comparison'>;
    variationIndex?: number;
  }) =>
    requestJson<{
      createdCount: number;
      skippedDuplicates: number;
      rejectedReasons: string[];
      tasks: TaskRecord[];
    }>('/api/task-factory/generate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Dataset Intelligence & Bias
  getDatasetBias: (datasetId: string, signal?: AbortSignal) =>
    requestJson<{ biasReport: DatasetBiasReport }>(`/api/datasets/${datasetId}/bias`, { signal }),

  bumpDatasetVersion: (datasetId: string) =>
    requestJson<{ datasetId: string; version: number }>(`/api/datasets/${datasetId}/version`, {
      method: 'POST',
    }),

  // Multi-Model Experiments, Leaderboard & Error Detective
  getExperiments: () => requestJson<{ experiments: ExperimentRecord[] }>('/api/experiments'),

  getLeaderboard: (signal?: AbortSignal) =>
    requestJson<{ leaderboard: LeaderboardEntry[]; models: ModelOption[]; defaultModel: string }>(
      '/api/benchmarks/leaderboard',
      { signal },
    ),

  getExperimentDetails: (id: string, signal?: AbortSignal) =>
    requestJson<{ experiment: ExperimentRecord; results: ExperimentResultRecord[] }>(`/api/experiments/${id}`, {
      signal,
    }),

  runExperiment: (payload: {
    name: string;
    datasetId: string;
    modelId: string;
    promptVersion: string;
    taskFamilies?: string[];
    limit: number;
    mode?: 'live' | 'deterministic_baseline';
  }) =>
    requestJson<{ experiment: ExperimentRecord; results: ExperimentResultRecord[] }>('/api/experiments/run', {
      method: 'POST',
      timeoutMs: 120000,
      body: JSON.stringify(payload),
    }),

  reproduceExperiment: (id: string) =>
    requestJson<{ experiment: ExperimentRecord; results: ExperimentResultRecord[] }>(`/api/experiments/${id}/reproduce`, {
      method: 'POST',
      timeoutMs: 120000,
    }),

  // Research Reports
  getResearchReport: (signal?: AbortSignal) =>
    requestJson<{ report: ResearchReportData }>('/api/reports/research', { signal }),

  // Preserved Legacy Endpoints
  analyzeVision: (payload: {
    images: Array<{ dataUrl: string; mimeType: string }>;
    mode: VisionAnalysisMode;
    prompt: string;
    model: string;
    language: string;
  }) =>
    requestJson<{ analysis: VisionAnalysisOutput }>('/api/vision/analyze', {
      method: 'POST',
      timeoutMs: 90000,
      body: JSON.stringify(payload),
    }),

  getVisionHistory: () =>
    requestJson<{
      history: Array<{
        id: string;
        mode: VisionAnalysisMode;
        model: string;
        language: string;
        prompt: string;
        imageCount: number;
        result: VisionAnalysisOutput;
        latencyMs: number;
        createdAt: string;
      }>;
    }>('/api/vision/history'),

  getDatasets: () => requestJson<{ datasets: DatasetRecord[] }>('/api/datasets'),

  createDataset: (payload: { name: string; description: string; domain: string; language: string }) =>
    requestJson<{ dataset: DatasetRecord }>('/api/datasets', { method: 'POST', body: JSON.stringify(payload) }),

  importDatasetTasks: (payload: { datasetId: string; tasks: unknown[] }) =>
    requestJson<{
      importedCount: number;
      skippedDuplicates: string[];
      rejected: Array<{ title: string; reason: string }>;
      tasks: TaskRecord[];
    }>('/api/datasets/import', { method: 'POST', body: JSON.stringify(payload) }),

  getTasks: (params?: Record<string, string | number | undefined>, signal?: AbortSignal) => {
    const qs = new URLSearchParams();
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        if (v !== undefined && v !== '') qs.set(k, String(v));
      }
    }
    return requestJson<{ tasks: TaskRecord[]; total: number }>(`/api/tasks?${qs.toString()}`, { signal });
  },

  generateTasks: (payload: {
    category: TaskCategory;
    difficulty: 'easy' | 'medium' | 'hard';
    count: number;
    datasetId: string;
    seed?: number;
    save?: boolean;
  }) =>
    requestJson<{
      generated: Array<{ task: TaskRecord; validation: ValidationReport }>;
      skippedDuplicates: number;
    }>('/api/tasks/generate', { method: 'POST', body: JSON.stringify(payload) }),

  updateTask: (id: string, payload: { title?: string; question?: string; groundTruth?: string }) =>
    requestJson<{ task: TaskRecord; validation: ValidationReport }>(`/api/tasks/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  getTaskVersions: (id: string) =>
    requestJson<{
      versions: Array<{
        id: string;
        task_id: string;
        version: number;
        question: string;
        ground_truth: string;
        changed_by: string;
        created_at: string;
      }>;
    }>(`/api/tasks/${id}/versions`),

  validateTaskById: (taskId: string) =>
    requestJson<{ taskId: string; report: ValidationReport }>('/api/validate', {
      method: 'POST',
      body: JSON.stringify({ taskId }),
    }),

  validateCustomSpec: (payload: {
    question: string;
    groundTruth: string;
    answerType: string;
    options?: string[];
    spec: Record<string, unknown>;
  }) => requestJson<{ report: ValidationReport }>('/api/validate', { method: 'POST', body: JSON.stringify(payload) }),

  getValidationLogs: () =>
    requestJson<{
      logs: Array<{
        id: string;
        taskId: string;
        taskTitle: string;
        taskCategory: string;
        taskDifficulty: string;
        status: string;
        computedAnswer: string | null;
        ambiguityScore: number;
        isReproducible: boolean;
        checks: Array<{ name: string; passed: boolean; detail: string }>;
        notes: string;
        verifiedAt: string;
      }>;
    }>('/api/validation-logs'),

  getBenchmarks: () => requestJson<{ runs: BenchmarkRunRecord[] }>('/api/benchmarks'),

  getBenchmarkDetails: (id: string) =>
    requestJson<{ run: BenchmarkRunRecord; results: BenchmarkResultItem[] }>(`/api/benchmarks/${id}`),

  runBenchmark: (payload: {
    name: string;
    datasetId: string;
    categoryFilter: string;
    difficultyFilter: string;
    limit: number;
    model: string;
    mode?: 'gemini' | 'deterministic_demo';
  }) =>
    requestJson<{ run: BenchmarkRunRecord; results: BenchmarkResultItem[] }>('/api/benchmarks/run', {
      method: 'POST',
      timeoutMs: 120000,
      body: JSON.stringify(payload),
    }),

  getAnalytics: () => requestJson<AnalyticsSummary>('/api/analytics'),

  getResearchNotes: () =>
    requestJson<{
      notes: Array<{
        id: string;
        runId: string | null;
        model: string;
        prompt: string;
        responseText: string;
        isAiGenerated: boolean;
        createdAt: string;
      }>;
    }>('/api/assistant/notes'),

  askResearchAssistant: (payload: { prompt: string; runId?: string; experimentId?: string; model: string; language: string }) =>
    requestJson<{
      note: {
        id: string;
        runId: string | null;
        model: string;
        prompt: string;
        responseText: string;
        isAiGenerated: boolean;
        createdAt: string;
      };
      latencyMs: number;
    }>('/api/assistant/ask', { method: 'POST', timeoutMs: 90000, body: JSON.stringify(payload) }),

  getSettings: () => requestJson<{ settings: UserSettingsRecord }>('/api/settings'),

  updateSettings: (patch: Partial<UserSettingsRecord>) =>
    requestJson<{ settings: UserSettingsRecord }>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  clearHistory: () => requestJson<{ cleared: boolean }>('/api/privacy/clear-history', { method: 'POST' }),
};
