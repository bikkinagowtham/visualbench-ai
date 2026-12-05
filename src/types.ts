export type ViewId =
  | 'landing'
  | 'overview'
  | 'image_intelligence'
  | 'dataset_studio'
  | 'annotation_center'
  | 'task_factory'
  | 'ground_truth'
  | 'eval_arena'
  | 'benchmark_explorer'
  | 'error_detective'
  | 'research_assistant'
  | 'experiment_history'
  | 'reports'
  | 'settings';

export type TaskCategory =
  | 'object_counting'
  | 'spatial_reasoning'
  | 'shape_recognition'
  | 'visual_pattern'
  | 'chart_interpretation'
  | 'diagram_reasoning'
  | 'multi_object_relationship'
  | 'visual_sequence'
  | 'infra_classification'
  | 'infra_detection'
  | 'infra_severity'
  | 'infra_spatial'
  | 'infra_comparison';

export type InfraCategory =
  | 'potholes'
  | 'road_cracks'
  | 'damaged_sidewalks'
  | 'blocked_pedestrian_ramps'
  | 'faded_road_markings'
  | 'surface_deterioration'
  | 'damaged_pedestrian_infrastructure';

export type DatasetSplit = 'train' | 'val' | 'test';
export type DifficultyLevel = 'easy' | 'medium' | 'hard';
export type ValidationStatus = 'verified' | 'ambiguous' | 'rejected' | 'pending';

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

export interface ModelOption {
  id: string;
  label: string;
  provider: string;
  tier: 'standard' | 'paid';
  supportsVision: boolean;
  description: string;
  adapterType?: 'gemini' | 'external_http';
}

export interface BoundingBox {
  id: string;
  label: InfraCategory | string;
  ymin: number;
  xmin: number;
  ymax: number;
  xmax: number;
  confidence?: number;
}

export interface PolygonAnnotation {
  id: string;
  label: InfraCategory | string;
  points: Array<{ x: number; y: number }>;
  confidence?: number;
}

export interface AnnotationRecord {
  id: string;
  imageId: string;
  annotatorName: string;
  source: 'human' | 'ai_prediction';
  category: InfraCategory;
  severity: number;
  confidence: number;
  bboxes: BoundingBox[];
  polygons: PolygonAnnotation[];
  notes: string;
  status: 'pending' | 'approved' | 'disputed' | 'superseded';
  version: number;
  isGroundTruth: boolean;
  createdAt: string;
}

export interface AnnotationReviewRecord {
  id: string;
  annotationId: string;
  imageId: string;
  reviewerName: string;
  decision: 'approved' | 'rejected' | 'disagreement_flagged';
  disagreementReason: string;
  createdAt: string;
}

export interface InfraImageRecord {
  id: string;
  datasetId: string;
  filename: string;
  title: string;
  category: InfraCategory;
  split: DatasetSplit;
  width: number;
  height: number;
  byteSize: number;
  mimeType: string;
  sha256Hash: string;
  dhash: string;
  blurScore: number;
  brightness: number;
  contrast: number;
  qualityStatus: 'good' | 'blurry' | 'low_light';
  tags: string[];
  dataUrl: string;
  isDuplicate: boolean;
  duplicateOfId: string | null;
  createdAt: string;
  hasGroundTruth?: boolean;
  groundTruthAnnotation?: AnnotationRecord | null;
  latestAiPrediction?: AnnotationRecord | null;
  annotationCount?: number;
}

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

export interface DatasetBiasReport {
  datasetId: string;
  totalImages: number;
  classDistribution: Array<{ category: string; count: number; percentage: number }>;
  splitDistribution: Array<{ split: string; count: number; percentage: number }>;
  qualityDistribution: Array<{ status: string; count: number }>;
  imbalanceRatio: number;
  missingGroundTruthCount: number;
  duplicateImagesCount: number;
  coverageLimitations: string[];
}

export interface TaskRecord {
  id: string;
  datasetId: string;
  title: string;
  category: TaskCategory;
  difficulty: DifficultyLevel;
  question: string;
  groundTruth: string;
  answerType: 'number' | 'string' | 'choice' | 'bbox_list' | 'json';
  tolerance: number;
  options: string[];
  spec: Record<string, unknown>;
  svg: string;
  specHash: string;
  validationStatus: ValidationStatus;
  validationNotes: string;
  version: number;
  isSample: boolean;
  createdAt: string;
}

export interface ValidationCheck {
  name: string;
  passed: boolean;
  detail: string;
}

export interface ValidationReport {
  status: ValidationStatus;
  computedAnswer: string | null;
  matchesGroundTruth: boolean;
  ambiguityScore: number;
  isDuplicate: boolean;
  isReproducible: boolean;
  checks: ValidationCheck[];
  notes: string;
}

export interface DatasetRecord {
  id: string;
  name: string;
  description: string;
  domain: string;
  language: string;
  version: number;
  taskCount: number;
  verifiedCount: number;
  imageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ExperimentMetricsSummary {
  totalTasks: number;
  completedTasks: number;
  taskCompletionRate: number;
  invalidResponseRate: number;
  uncertaintyRate: number;
  apiFailureRate: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
  classification: {
    accuracy: number;
    macroPrecision: number;
    macroRecall: number;
    macroF1: number;
    evaluatedSamples: number;
    confusionMatrix: { labels: string[]; matrix: number[][] };
  } | null;
  detection: {
    meanIoU: number;
    precisionAt50: number;
    recallAt50: number;
    f1At50: number;
    mAP50: number;
    evaluatedImages: number;
  } | null;
  severityMae: number | null;
  categoryBreakdown: Array<{ category: string; total: number; correct: number; accuracy: number }>;
  difficultyBreakdown: Array<{ difficulty: string; total: number; correct: number; accuracy: number }>;
  errorDistribution: Array<{ errorCategory: string; count: number }>;
  methodologyNotes: Record<string, string>;
}

export interface ExperimentRecord {
  id: string;
  name: string;
  datasetId: string;
  datasetVersion: number;
  taskVersion: number;
  modelProvider: string;
  modelId: string;
  promptVersion: string;
  config: Record<string, unknown>;
  metrics: ExperimentMetricsSummary;
  status: 'completed' | 'failed';
  errorLog: string[];
  createdAt: string;
}

export interface ExperimentResultRecord {
  id: string;
  experimentId: string;
  taskId: string;
  imageId: string | null;
  taskFamily: string;
  category: string;
  difficulty: string;
  groundTruth: {
    text?: string;
    category?: string | null;
    severity?: number | null;
    bboxes?: BoundingBox[];
    spatialRegion?: string | null;
  };
  prediction: {
    text?: string | null;
    category?: string | null;
    severity?: number | null;
    bboxes?: BoundingBox[];
  };
  isCorrect: boolean;
  iouScore: number | null;
  severityError: number | null;
  confidence: number | null;
  isUncertain: boolean;
  errorCategory: string;
  explanation: string;
  latencyMs: number;
}

export interface ResearchReportData {
  generatedAt: string;
  title: string;
  subtitle: string;
  problemStatement: string;
  imageFamilyDescription: string;
  datasetMethodology: {
    totalDatasets: number;
    totalImages: number;
    verifiedGroundTruthImages: number;
    categoryDistribution: Array<{ category: string; count: number }>;
    limitations: string[];
  };
  taskGenerationMethodology: {
    totalTasks: number;
    taskFamilies: string[];
    duplicatePrevention: string;
  };
  groundTruthVerification: {
    humanVerifiedAnnotations: number;
    disputedAnnotations: number;
    policy: string;
  };
  evaluationSummary: {
    totalExperiments: number;
    evaluatedModels: string[];
    latestMetrics: Array<{
      experimentId: string;
      name: string;
      model: string;
      accuracy: number | null;
      f1: number | null;
      meanIoU: number | null;
      mAP50: number | null;
      avgLatencyMs: number;
    }>;
  };
  strengths: string[];
  weaknesses: string[];
  failureExamples: Array<{
    experimentName: string;
    model: string;
    errorCategory: string;
    explanation: string;
  }>;
  futureImprovements: string[];
}

export interface BenchmarkRunRecord {
  id: string;
  name: string;
  datasetId: string;
  model: string;
  categoryFilter: string;
  difficultyFilter: string;
  totalTasks: number;
  correctCount: number;
  accuracy: number;
  avgLatencyMs: number;
  isDemo: boolean;
  summary: Record<string, unknown>;
  createdAt: string;
}

export interface BenchmarkResultItem {
  id?: string;
  taskId: string;
  taskTitle?: string;
  taskQuestion?: string;
  category: string;
  difficulty: string;
  modelAnswer: string;
  normalizedModelAnswer: string;
  groundTruth: string;
  isCorrect: boolean;
  errorType: string;
  explanation: string;
  latencyMs: number;
  verifiedBy: string;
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

export interface PaginatedInfraImagesResponse {
  images: InfraImageRecord[];
  total: number;
  limit: number;
  offset: number;
}

export interface LeaderboardEntry {
  modelId: string;
  provider: string;
  experimentCount: number;
  totalTasksEvaluated: number;
  avgAccuracy: number | null;
  avgMacroF1: number | null;
  avgMeanIoU: number | null;
  avgMap50: number | null;
  avgLatencyMs: number;
  lastEvaluatedAt: string;
}

export interface AnalyticsSummary {
  counts: {
    tasks: number;
    datasets: number;
    validations: number;
    benchmarks: number;
    measuredBenchmarks: number;
    visionAnalyses: number;
    infraImages?: number;
    verifiedGtImages?: number;
    experiments?: number;
    availableModels?: number;
  };
  avgProcessingTimeMs?: number | null;
  tasksByCategory: Array<{ category: string; count: number }>;
  tasksByDifficulty: Array<{ difficulty: string; count: number }>;
  validationBreakdown: Array<{ status: string; count: number }>;
  accuracyTrend: Array<{
    id: string;
    name: string;
    model: string;
    accuracy: number;
    totalTasks: number;
    isDemo: boolean;
    createdAt: string;
  }>;
  accuracyByCategory: Array<{ category: string; total: number; correct: number; accuracy: number }>;
  accuracyByDifficulty: Array<{ difficulty: string; total: number; correct: number; accuracy: number }>;
  modelComparison: Array<{
    model: string;
    runs: number;
    total_tasks: number;
    avg_accuracy: number;
    avg_latency_ms: number;
    isDemo: boolean;
  }>;
  errorDistribution: Array<{ errorType: string; count: number }>;
  datasetPerformance?: Array<{
    datasetId: string;
    name: string;
    domain: string;
    version: number;
    imageCount: number;
    taskCount: number;
    verifiedCount: number;
    experimentCount: number;
    avgClassificationAccuracy: number | null;
    avgMeanIoU: number | null;
  }>;
  recentActivity?: Array<{
    id: string;
    kind: 'experiment' | 'vision' | 'image';
    title: string;
    detail: string;
    timestamp: string;
  }>;
  leaderboard?: LeaderboardEntry[];
}

export interface UserSettingsRecord {
  id: string;
  displayName: string;
  role: string;
  preferredLanguage: string;
  defaultModel: string;
  privacySaveHistory: boolean;
  maxUploadMb: number;
  updatedAt: string;
}
