import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { getDefaultModelId, getSupportedModels, SERVER_CONFIG } from './config.ts';
import { analyzeImageBufferMetadata, computeHashSimilarityPct } from './imageAnalysis.ts';
import { buildInfraTasksFromImage } from './taskFactory.ts';
import { generateVisualTask } from './taskGenerator.ts';
import type {
  AnnotationRecord,
  AnnotationReviewRecord,
  AnswerType,
  BoundingBox,
  DatasetSplit,
  DifficultyLevel,
  InfraCategory,
  InfraImageRecord,
  PolygonAnnotation,
  TaskCategory,
  TaskRecord,
  TaskSpec,
  ValidationStatus,
} from './types.ts';
import { computeSpecHash, validateTask } from './validator.ts';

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
  metrics: Record<string, unknown>;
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
  groundTruth: Record<string, unknown>;
  prediction: Record<string, unknown>;
  isCorrect: boolean;
  iouScore: number | null;
  severityError: number | null;
  confidence: number | null;
  isUncertain: boolean;
  errorCategory: string;
  explanation: string;
  latencyMs: number;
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

export class VisualBenchDatabase {
  db: DatabaseSync;

  constructor(dbPath?: string) {
    const envPath = SERVER_CONFIG.databaseUrl;
    const resolvedPath =
      dbPath ||
      (envPath && envPath !== ':memory:' ? path.resolve(process.cwd(), envPath) : envPath) ||
      path.resolve(process.cwd(), 'data', 'visualbench.db');
    if (resolvedPath !== ':memory:') {
      fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
    }
    this.db = new DatabaseSync(resolvedPath);
    if (resolvedPath !== ':memory:') {
      this.db.exec('PRAGMA journal_mode = WAL;');
    }
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.initSchema();
    this.seedDefaults();
  }

  private initSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS datasets (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL,
        domain TEXT NOT NULL,
        language TEXT NOT NULL DEFAULT 'en',
        version INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        dataset_id TEXT NOT NULL,
        title TEXT NOT NULL,
        category TEXT NOT NULL,
        difficulty TEXT NOT NULL,
        question TEXT NOT NULL,
        ground_truth TEXT NOT NULL,
        answer_type TEXT NOT NULL,
        tolerance REAL NOT NULL DEFAULT 0,
        options_json TEXT NOT NULL DEFAULT '[]',
        spec_json TEXT NOT NULL,
        svg TEXT NOT NULL,
        spec_hash TEXT NOT NULL,
        validation_status TEXT NOT NULL,
        validation_notes TEXT NOT NULL,
        version INTEGER NOT NULL DEFAULT 1,
        is_sample INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        FOREIGN KEY (dataset_id) REFERENCES datasets(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_tasks_dataset ON tasks(dataset_id);
      CREATE INDEX IF NOT EXISTS idx_tasks_category ON tasks(category);
      CREATE INDEX IF NOT EXISTS idx_tasks_hash ON tasks(spec_hash);

      CREATE TABLE IF NOT EXISTS task_versions (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        question TEXT NOT NULL,
        ground_truth TEXT NOT NULL,
        spec_json TEXT NOT NULL,
        changed_by TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS validation_logs (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        status TEXT NOT NULL,
        computed_answer TEXT,
        ambiguity_score REAL NOT NULL,
        is_reproducible INTEGER NOT NULL,
        checks_json TEXT NOT NULL,
        notes TEXT NOT NULL,
        verified_at TEXT NOT NULL,
        FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS vision_analyses (
        id TEXT PRIMARY KEY,
        mode TEXT NOT NULL,
        model TEXT NOT NULL,
        language TEXT NOT NULL,
        prompt TEXT NOT NULL,
        image_count INTEGER NOT NULL,
        result_json TEXT NOT NULL,
        latency_ms INTEGER NOT NULL,
        is_demo INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS benchmark_runs (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        dataset_id TEXT NOT NULL,
        model TEXT NOT NULL,
        category_filter TEXT NOT NULL,
        difficulty_filter TEXT NOT NULL,
        total_tasks INTEGER NOT NULL,
        correct_count INTEGER NOT NULL,
        accuracy REAL NOT NULL,
        avg_latency_ms INTEGER NOT NULL,
        is_demo INTEGER NOT NULL DEFAULT 0,
        summary_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS benchmark_results (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL,
        task_id TEXT NOT NULL,
        category TEXT NOT NULL,
        difficulty TEXT NOT NULL,
        model_answer TEXT NOT NULL,
        normalized_model_answer TEXT NOT NULL,
        ground_truth TEXT NOT NULL,
        is_correct INTEGER NOT NULL,
        error_type TEXT NOT NULL,
        explanation TEXT NOT NULL,
        latency_ms INTEGER NOT NULL,
        verified_by TEXT NOT NULL,
        FOREIGN KEY (run_id) REFERENCES benchmark_runs(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS research_notes (
        id TEXT PRIMARY KEY,
        run_id TEXT,
        model TEXT NOT NULL,
        prompt TEXT NOT NULL,
        response_text TEXT NOT NULL,
        is_ai_generated INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS user_settings (
        id TEXT PRIMARY KEY,
        display_name TEXT NOT NULL,
        role TEXT NOT NULL,
        preferred_language TEXT NOT NULL,
        default_model TEXT NOT NULL,
        privacy_save_history INTEGER NOT NULL DEFAULT 1,
        max_upload_mb INTEGER NOT NULL DEFAULT 5,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS infra_images (
        id TEXT PRIMARY KEY,
        dataset_id TEXT NOT NULL,
        filename TEXT NOT NULL,
        title TEXT NOT NULL,
        category TEXT NOT NULL,
        split TEXT NOT NULL DEFAULT 'train',
        width INTEGER NOT NULL DEFAULT 0,
        height INTEGER NOT NULL DEFAULT 0,
        byte_size INTEGER NOT NULL DEFAULT 0,
        mime_type TEXT NOT NULL DEFAULT 'image/jpeg',
        sha256_hash TEXT NOT NULL,
        dhash TEXT NOT NULL,
        blur_score REAL NOT NULL DEFAULT 140,
        brightness REAL NOT NULL DEFAULT 128,
        contrast REAL NOT NULL DEFAULT 48,
        quality_status TEXT NOT NULL DEFAULT 'good',
        tags_json TEXT NOT NULL DEFAULT '[]',
        data_url TEXT NOT NULL,
        is_duplicate INTEGER NOT NULL DEFAULT 0,
        duplicate_of_id TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (dataset_id) REFERENCES datasets(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_infra_images_dataset ON infra_images(dataset_id);
      CREATE INDEX IF NOT EXISTS idx_infra_images_hash ON infra_images(sha256_hash);

      CREATE TABLE IF NOT EXISTS annotations (
        id TEXT PRIMARY KEY,
        image_id TEXT NOT NULL,
        annotator_name TEXT NOT NULL,
        source TEXT NOT NULL,
        category TEXT NOT NULL,
        severity INTEGER NOT NULL DEFAULT 3,
        confidence REAL NOT NULL DEFAULT 1.0,
        bboxes_json TEXT NOT NULL DEFAULT '[]',
        polygons_json TEXT NOT NULL DEFAULT '[]',
        notes TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'pending',
        version INTEGER NOT NULL DEFAULT 1,
        is_ground_truth INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        FOREIGN KEY (image_id) REFERENCES infra_images(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_annotations_image ON annotations(image_id);

      CREATE TABLE IF NOT EXISTS annotation_reviews (
        id TEXT PRIMARY KEY,
        annotation_id TEXT NOT NULL,
        image_id TEXT NOT NULL,
        reviewer_name TEXT NOT NULL,
        decision TEXT NOT NULL,
        disagreement_reason TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        FOREIGN KEY (annotation_id) REFERENCES annotations(id) ON DELETE CASCADE,
        FOREIGN KEY (image_id) REFERENCES infra_images(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS experiments (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        dataset_id TEXT NOT NULL,
        dataset_version INTEGER NOT NULL DEFAULT 1,
        task_version INTEGER NOT NULL DEFAULT 1,
        model_provider TEXT NOT NULL,
        model_id TEXT NOT NULL,
        prompt_version TEXT NOT NULL,
        config_json TEXT NOT NULL,
        metrics_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'completed',
        error_log_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS experiment_results (
        id TEXT PRIMARY KEY,
        experiment_id TEXT NOT NULL,
        task_id TEXT NOT NULL,
        image_id TEXT,
        task_family TEXT NOT NULL,
        category TEXT NOT NULL,
        difficulty TEXT NOT NULL,
        ground_truth_json TEXT NOT NULL,
        prediction_json TEXT NOT NULL,
        is_correct INTEGER NOT NULL,
        iou_score REAL,
        severity_error REAL,
        confidence REAL,
        is_uncertain INTEGER NOT NULL DEFAULT 0,
        error_category TEXT NOT NULL,
        explanation TEXT NOT NULL,
        latency_ms INTEGER NOT NULL,
        FOREIGN KEY (experiment_id) REFERENCES experiments(id) ON DELETE CASCADE
      );
    `);

    // Safe migration for existing SQLite databases missing datasets.version
    const cols = this.db.prepare('PRAGMA table_info(datasets)').all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === 'version')) {
      this.db.exec('ALTER TABLE datasets ADD COLUMN version INTEGER NOT NULL DEFAULT 1;');
    }
  }

  private seedDefaults() {
    const now = new Date().toISOString();
    const settingsCount = this.db.prepare('SELECT COUNT(*) as cnt FROM user_settings').get() as { cnt: number };
    if (settingsCount.cnt === 0) {
      this.db
        .prepare(
          `INSERT INTO user_settings (id, display_name, role, preferred_language, default_model, privacy_save_history, max_upload_mb, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run('default', 'Researcher', 'Principal Investigator', 'en', getDefaultModelId(), 1, 5, now);
    }

    const datasetCount = this.db.prepare('SELECT COUNT(*) as cnt FROM datasets').get() as { cnt: number };
    if (datasetCount.cnt === 0) {
      const dsId = 'ds_core_calibration';
      this.db
        .prepare(
          `INSERT INTO datasets (id, name, description, domain, language, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          dsId,
          'VisualBench Core Calibration Suite',
          'Deterministic multi-category benchmark covering object counting, spatial reasoning, shape recognition, visual patterns, chart interpretation, diagram traversal, containment relationships, and visual sequences.',
          'Multimodal Reasoning',
          'en',
          now,
          now,
        );

      const seedSpecs: Array<{ category: TaskCategory; difficulty: DifficultyLevel; seed: number }> = [
        { category: 'object_counting', difficulty: 'easy', seed: 1011 },
        { category: 'object_counting', difficulty: 'medium', seed: 1022 },
        { category: 'spatial_reasoning', difficulty: 'easy', seed: 2011 },
        { category: 'spatial_reasoning', difficulty: 'medium', seed: 2022 },
        { category: 'shape_recognition', difficulty: 'medium', seed: 3011 },
        { category: 'shape_recognition', difficulty: 'hard', seed: 3022 },
        { category: 'visual_pattern', difficulty: 'easy', seed: 4011 },
        { category: 'chart_interpretation', difficulty: 'easy', seed: 5011 },
        { category: 'chart_interpretation', difficulty: 'medium', seed: 5022 },
        { category: 'diagram_reasoning', difficulty: 'medium', seed: 6011 },
        { category: 'multi_object_relationship', difficulty: 'medium', seed: 7011 },
        { category: 'visual_sequence', difficulty: 'medium', seed: 8011 },
      ];

      const existingHashes = new Set<string>();
      for (const item of seedSpecs) {
        const gen = generateVisualTask(item.category, item.difficulty, item.seed, existingHashes);
        existingHashes.add(gen.specHash);
        this.insertTask({
          datasetId: dsId,
          title: gen.title,
          category: gen.category,
          difficulty: gen.difficulty,
          question: gen.question,
          groundTruth: gen.groundTruth,
          answerType: gen.answerType,
          tolerance: gen.tolerance,
          options: gen.options,
          spec: gen.spec,
          svg: gen.svg,
          specHash: gen.specHash,
          validationStatus: gen.validation.status,
          validationNotes: gen.validation.notes,
          isSample: true,
          validationReport: gen.validation,
        });
      }
    }

    // Seed Road & Pedestrian Infrastructure Dataset if not yet present
    const infraDsRow = this.db.prepare('SELECT COUNT(*) as cnt FROM datasets WHERE id = ?').get('ds_road_pedestrian_infra') as { cnt: number };
    if (infraDsRow.cnt === 0) {
      this.seedInfrastructureSuite(now);
    }
  }

  private seedInfrastructureSuite(now: string) {
    const infraDsId = 'ds_road_pedestrian_infra';
    this.db
      .prepare(
        `INSERT INTO datasets (id, name, description, domain, language, version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
      )
      .run(
        infraDsId,
        'Road & Pedestrian Infrastructure Inspection Suite',
        'Real-world field inspection photographs covering potholes, alligator road cracks, root-heaved sidewalks, obstructed ADA pedestrian ramps, and faded crosswalk markings with human-verified bounding boxes and polygons.',
        'Road & Pedestrian Infrastructure',
        'en',
        now,
        now,
      );

    const seedAssets: Array<{
      id: string;
      file: string;
      title: string;
      category: InfraCategory;
      split: DatasetSplit;
      severity: number;
      blurScore: number;
      tags: string[];
      bboxes: BoundingBox[];
      polygons: PolygonAnnotation[];
      notes: string;
    }> = [
      {
        id: 'img_infra_pothole',
        file: 'infra_pothole_asphalt_1795676095142.jpg',
        title: 'Urban Asphalt Pothole Cavity',
        category: 'potholes',
        split: 'train',
        severity: 4,
        blurScore: 186.4,
        tags: ['asphalt', 'pothole', 'cone', 'urban_street'],
        bboxes: [{ id: 'gt_box_1', label: 'potholes', ymin: 300, xmin: 180, ymax: 820, xmax: 840 }],
        polygons: [
          {
            id: 'gt_poly_1',
            label: 'potholes',
            points: [
              { x: 380, y: 310 },
              { x: 640, y: 315 },
              { x: 830, y: 690 },
              { x: 520, y: 810 },
              { x: 190, y: 695 },
            ],
          },
        ],
        notes: 'Deep asphalt cavity exposing coarse aggregate base; marked by safety cone.',
      },
      {
        id: 'img_infra_cracks',
        file: 'infra_road_cracks_1795676094818.jpg',
        title: 'Alligator Pavement Cracking',
        category: 'road_cracks',
        split: 'train',
        severity: 4,
        blurScore: 214.2,
        tags: ['alligator_cracking', 'asphalt', 'lane_line'],
        bboxes: [{ id: 'gt_box_1', label: 'road_cracks', ymin: 30, xmin: 190, ymax: 980, xmax: 630 }],
        polygons: [
          {
            id: 'gt_poly_1',
            label: 'road_cracks',
            points: [
              { x: 350, y: 30 },
              { x: 570, y: 30 },
              { x: 620, y: 970 },
              { x: 200, y: 970 },
            ],
          },
        ],
        notes: 'Interconnected fatigue cracking parallel to worn yellow center line.',
      },
      {
        id: 'img_infra_sidewalk',
        file: 'infra_damaged_sidewalk_1795676094901.jpg',
        title: 'Tree-Root Heaved Concrete Sidewalk',
        category: 'damaged_sidewalks',
        split: 'val',
        severity: 5,
        blurScore: 178.9,
        tags: ['sidewalk', 'trip_hazard', 'tree_root', 'concrete'],
        bboxes: [{ id: 'gt_box_1', label: 'damaged_sidewalks', ymin: 340, xmin: 295, ymax: 775, xmax: 720 }],
        polygons: [
          {
            id: 'gt_poly_1',
            label: 'damaged_sidewalks',
            points: [
              { x: 540, y: 345 },
              { x: 675, y: 405 },
              { x: 710, y: 635 },
              { x: 310, y: 765 },
            ],
          },
        ],
        notes: 'Severe vertical concrete slab heave >5cm caused by adjacent tree roots.',
      },
      {
        id: 'img_infra_ramp',
        file: 'infra_blocked_ramp_1795676095134.jpg',
        title: 'Obstructed ADA Curb Ramp',
        category: 'blocked_pedestrian_ramps',
        split: 'test',
        severity: 5,
        blurScore: 192.5,
        tags: ['ada_ramp', 'tactile_paving', 'debris', 'obstruction'],
        bboxes: [
          { id: 'gt_box_1', label: 'blocked_pedestrian_ramps', ymin: 425, xmin: 330, ymax: 745, xmax: 890 },
        ],
        polygons: [
          {
            id: 'gt_poly_1',
            label: 'blocked_pedestrian_ramps',
            points: [
              { x: 420, y: 440 },
              { x: 870, y: 430 },
              { x: 880, y: 735 },
              { x: 335, y: 735 },
            ],
          },
        ],
        notes: 'Yellow tactile warning ramp obstructed by broken asphalt rubble and traffic cones.',
      },
      {
        id: 'img_infra_crosswalk',
        file: 'infra_faded_crosswalk_1795676095375.jpg',
        title: 'Faded Zebra Crosswalk Markings',
        category: 'faded_road_markings',
        split: 'test',
        severity: 3,
        blurScore: 199.0,
        tags: ['crosswalk', 'faded_paint', 'intersection'],
        bboxes: [{ id: 'gt_box_1', label: 'faded_road_markings', ymin: 410, xmin: 185, ymax: 935, xmax: 820 }],
        polygons: [
          {
            id: 'gt_poly_1',
            label: 'faded_road_markings',
            points: [
              { x: 200, y: 495 },
              { x: 640, y: 415 },
              { x: 810, y: 660 },
              { x: 485, y: 925 },
            ],
          },
        ],
        notes: 'Peeling and severely abraded white thermoplastic crosswalk bars.',
      },
    ];

    const imgDir = path.resolve(process.cwd(), 'src', 'assets', 'images');
    const createdImages: InfraImageRecord[] = [];
    const createdGtAnnotations: AnnotationRecord[] = [];

    for (const asset of seedAssets) {
      const fullPath = path.join(imgDir, asset.file);
      let dataUrl = '';
      let byteSize = 0;
      let width = 1200;
      let height = 900;
      let sha256Hash = `seed_${asset.id}`;
      let dhash = '0f0f0f0f0f0f0f0f';

      if (fs.existsSync(fullPath)) {
        const buf = fs.readFileSync(fullPath);
        const b64 = buf.toString('base64');
        byteSize = buf.byteLength;
        dataUrl = `data:image/jpeg;base64,${b64}`;
        const meta = analyzeImageBufferMetadata(b64, 'image/jpeg', { blurScore: asset.blurScore, brightness: 132, contrast: 54 });
        width = meta.width || 1200;
        height = meta.height || 900;
        sha256Hash = meta.sha256Hash;
        dhash = meta.dhash;
      }

      const imgRecord = this.insertInfraImage({
        id: asset.id,
        datasetId: infraDsId,
        filename: asset.file,
        title: asset.title,
        category: asset.category,
        split: asset.split,
        width,
        height,
        byteSize,
        mimeType: 'image/jpeg',
        sha256Hash,
        dhash,
        blurScore: asset.blurScore,
        brightness: 132,
        contrast: 54,
        qualityStatus: 'good',
        tags: asset.tags,
        dataUrl,
      });
      createdImages.push(imgRecord);

      const ann = this.createAnnotation({
        imageId: imgRecord.id,
        annotatorName: 'Civil Inspector A',
        source: 'human',
        category: asset.category,
        severity: asset.severity,
        confidence: 1.0,
        bboxes: asset.bboxes,
        polygons: asset.polygons,
        notes: asset.notes,
        status: 'approved',
        isGroundTruth: true,
      });
      createdGtAnnotations.push(ann);

      this.createAnnotationReview({
        annotationId: ann.id,
        imageId: imgRecord.id,
        reviewerName: 'Lead Reviewer B',
        decision: 'approved',
        disagreementReason: '',
      });
    }

    // Generate initial verified Task Factory tasks (A-E) across the seeded infrastructure images
    const existingHashes = this.getExistingSpecHashes();
    for (let i = 0; i < createdImages.length; i++) {
      const img = createdImages[i];
      const gt = createdGtAnnotations[i];
      const nextImg = createdImages[(i + 1) % createdImages.length];
      const nextGt = createdGtAnnotations[(i + 1) % createdGtAnnotations.length];
      const factoryOut = buildInfraTasksFromImage({
        image: img,
        groundTruthAnnotation: gt,
        comparisonImage: nextImg,
        comparisonAnnotation: nextGt,
        families: ['A_classification', 'B_detection', 'C_severity', 'D_spatial', ...(i === 0 ? ['E_comparison' as const] : [])],
        variationIndex: 0,
        existingHashes,
      });
      for (const t of factoryOut.tasks) {
        this.insertTask({
          datasetId: infraDsId,
          title: t.title,
          category: t.category,
          difficulty: t.difficulty,
          question: t.question,
          groundTruth: t.groundTruth,
          answerType: t.answerType,
          tolerance: 0,
          options: t.options,
          spec: t.spec,
          svg: t.svg,
          specHash: t.specHash,
          validationStatus: t.validationStatus,
          validationNotes: t.validationNotes,
          isSample: true,
        });
      }
    }
  }

  getExistingSpecHashes(excludeTaskId?: string): Set<string> {
    const rows = excludeTaskId
      ? (this.db.prepare('SELECT spec_hash FROM tasks WHERE id != ?').all(excludeTaskId) as Array<{ spec_hash: string }>)
      : (this.db.prepare('SELECT spec_hash FROM tasks').all() as Array<{ spec_hash: string }>);
    return new Set(rows.map((r) => r.spec_hash));
  }

  listDatasets(): DatasetRecord[] {
    const rows = this.db
      .prepare(
        `SELECT d.*,
          (SELECT COUNT(*) FROM tasks t WHERE t.dataset_id = d.id) as task_count,
          (SELECT COUNT(*) FROM tasks t WHERE t.dataset_id = d.id AND t.validation_status = 'verified') as verified_count,
          (SELECT COUNT(*) FROM infra_images i WHERE i.dataset_id = d.id) as image_count
         FROM datasets d
         ORDER BY d.updated_at DESC`,
      )
      .all() as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      description: String(r.description),
      domain: String(r.domain),
      language: String(r.language),
      version: Number(r.version || 1),
      taskCount: Number(r.task_count || 0),
      verifiedCount: Number(r.verified_count || 0),
      imageCount: Number(r.image_count || 0),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  createDataset(input: { name: string; description: string; domain: string; language?: string }): DatasetRecord {
    const id = `ds_${randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO datasets (id, name, description, domain, language, version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
      )
      .run(id, input.name, input.description, input.domain, input.language || 'en', now, now);

    return {
      id,
      name: input.name,
      description: input.description,
      domain: input.domain,
      language: input.language || 'en',
      version: 1,
      taskCount: 0,
      verifiedCount: 0,
      imageCount: 0,
      createdAt: now,
      updatedAt: now,
    };
  }

  bumpDatasetVersion(datasetId: string): number {
    const now = new Date().toISOString();
    this.db.prepare('UPDATE datasets SET version = version + 1, updated_at = ? WHERE id = ?').run(now, datasetId);
    const row = this.db.prepare('SELECT version FROM datasets WHERE id = ?').get(datasetId) as { version: number } | undefined;
    return Number(row?.version || 1);
  }

  listTasks(filters?: {
    datasetId?: string;
    category?: string;
    difficulty?: string;
    validationStatus?: string;
    search?: string;
    limit?: number;
    offset?: number;
  }): { tasks: TaskRecord[]; total: number } {
    const where: string[] = [];
    const args: Array<string | number> = [];

    if (filters?.datasetId && filters.datasetId !== 'all') {
      where.push('dataset_id = ?');
      args.push(filters.datasetId);
    }
    if (filters?.category && filters.category !== 'all') {
      where.push('category = ?');
      args.push(filters.category);
    }
    if (filters?.difficulty && filters.difficulty !== 'all') {
      where.push('difficulty = ?');
      args.push(filters.difficulty);
    }
    if (filters?.validationStatus && filters.validationStatus !== 'all') {
      where.push('validation_status = ?');
      args.push(filters.validationStatus);
    }
    if (filters?.search && filters.search.trim()) {
      where.push('(title LIKE ? OR question LIKE ?)');
      const term = `%${filters.search.trim()}%`;
      args.push(term, term);
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const countRow = this.db.prepare(`SELECT COUNT(*) as cnt FROM tasks ${whereSql}`).get(...args) as { cnt: number };

    const limit = Math.min(200, Math.max(1, filters?.limit ?? 50));
    const offset = Math.max(0, filters?.offset ?? 0);

    const rows = this.db
      .prepare(`SELECT * FROM tasks ${whereSql} ORDER BY created_at DESC LIMIT ? OFFSET ?`)
      .all(...args, limit, offset) as Array<Record<string, unknown>>;

    return {
      tasks: rows.map((r) => this.mapTaskRow(r)),
      total: Number(countRow.cnt || 0),
    };
  }

  getTaskById(id: string): TaskRecord | null {
    const row = this.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    return row ? this.mapTaskRow(row) : null;
  }

  insertTask(input: {
    datasetId: string;
    title: string;
    category: TaskCategory;
    difficulty: DifficultyLevel;
    question: string;
    groundTruth: string;
    answerType: AnswerType;
    tolerance: number;
    options: string[];
    spec: TaskSpec;
    svg: string;
    specHash: string;
    validationStatus: ValidationStatus;
    validationNotes: string;
    isSample?: boolean;
    validationReport?: ReturnType<typeof validateTask>;
  }): TaskRecord {
    const id = `tsk_${randomUUID().slice(0, 10)}`;
    const now = new Date().toISOString();

    this.db
      .prepare(
        `INSERT INTO tasks (id, dataset_id, title, category, difficulty, question, ground_truth, answer_type, tolerance, options_json, spec_json, svg, spec_hash, validation_status, validation_notes, version, is_sample, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      )
      .run(
        id,
        input.datasetId,
        input.title,
        input.category,
        input.difficulty,
        input.question,
        input.groundTruth,
        input.answerType,
        input.tolerance,
        JSON.stringify(input.options),
        JSON.stringify(input.spec),
        input.svg,
        input.specHash,
        input.validationStatus,
        input.validationNotes,
        input.isSample ? 1 : 0,
        now,
      );

    this.db
      .prepare(
        `INSERT INTO task_versions (id, task_id, version, question, ground_truth, spec_json, changed_by, created_at)
         VALUES (?, ?, 1, ?, ?, ?, ?, ?)`,
      )
      .run(`ver_${randomUUID().slice(0, 8)}`, id, input.question, input.groundTruth, JSON.stringify(input.spec), 'task_generator', now);

    if (input.validationReport) {
      this.recordValidationLog(id, input.validationReport);
    }

    this.db.prepare('UPDATE datasets SET updated_at = ? WHERE id = ?').run(now, input.datasetId);
    return this.getTaskById(id)!;
  }

  updateTaskAndRevalidate(
    id: string,
    updates: { title?: string; question?: string; groundTruth?: string },
  ): { task: TaskRecord; validation: ReturnType<typeof validateTask> } | null {
    const existing = this.getTaskById(id);
    if (!existing) return null;

    const nextTitle = updates.title?.trim() || existing.title;
    const nextQuestion = updates.question?.trim() || existing.question;
    const nextGroundTruth = updates.groundTruth?.trim() || existing.groundTruth;
    const nextVersion = existing.version + 1;
    const now = new Date().toISOString();

    const hashes = this.getExistingSpecHashes(id);
    const validation = validateTask(
      {
        question: nextQuestion,
        groundTruth: nextGroundTruth,
        answerType: existing.answerType,
        options: existing.options,
        spec: existing.spec,
      },
      hashes,
    );

    this.db
      .prepare(
        `UPDATE tasks SET title = ?, question = ?, ground_truth = ?, validation_status = ?, validation_notes = ?, version = ?
         WHERE id = ?`,
      )
      .run(nextTitle, nextQuestion, nextGroundTruth, validation.status, validation.notes, nextVersion, id);

    this.db
      .prepare(
        `INSERT INTO task_versions (id, task_id, version, question, ground_truth, spec_json, changed_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(`ver_${randomUUID().slice(0, 8)}`, id, nextVersion, nextQuestion, nextGroundTruth, JSON.stringify(existing.spec), 'researcher_edit', now);

    this.recordValidationLog(id, validation);
    return { task: this.getTaskById(id)!, validation };
  }

  getTaskVersions(taskId: string) {
    return this.db
      .prepare('SELECT * FROM task_versions WHERE task_id = ? ORDER BY version DESC')
      .all(taskId) as Array<Record<string, unknown>>;
  }

  recordValidationLog(taskId: string, report: ReturnType<typeof validateTask>) {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO validation_logs (id, task_id, status, computed_answer, ambiguity_score, is_reproducible, checks_json, notes, verified_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        `val_${randomUUID().slice(0, 8)}`,
        taskId,
        report.status,
        report.computedAnswer,
        report.ambiguityScore,
        report.isReproducible ? 1 : 0,
        JSON.stringify(report.checks),
        report.notes,
        now,
      );
  }

  listValidationLogs(limit = 50) {
    const rows = this.db
      .prepare(
        `SELECT v.*, t.title as task_title, t.category as task_category, t.difficulty as task_difficulty
         FROM validation_logs v
         LEFT JOIN tasks t ON v.task_id = t.id
         ORDER BY v.verified_at DESC
         LIMIT ?`,
      )
      .all(limit) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      taskId: String(r.task_id),
      taskTitle: String(r.task_title || r.task_id),
      taskCategory: String(r.task_category || 'unknown'),
      taskDifficulty: String(r.task_difficulty || 'medium'),
      status: String(r.status),
      computedAnswer: r.computed_answer ? String(r.computed_answer) : null,
      ambiguityScore: Number(r.ambiguity_score || 0),
      isReproducible: Boolean(r.is_reproducible),
      checks: JSON.parse(String(r.checks_json || '[]')),
      notes: String(r.notes),
      verifiedAt: String(r.verified_at),
    }));
  }

  saveVisionAnalysis(input: {
    mode: string;
    model: string;
    language: string;
    prompt: string;
    imageCount: number;
    result: unknown;
    latencyMs: number;
    isDemo: boolean;
  }) {
    const id = `vis_${randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO vision_analyses (id, mode, model, language, prompt, image_count, result_json, latency_ms, is_demo, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.mode,
        input.model,
        input.language,
        input.prompt,
        input.imageCount,
        JSON.stringify(input.result),
        input.latencyMs,
        input.isDemo ? 1 : 0,
        now,
      );
    return id;
  }

  listVisionAnalyses(limit = 20) {
    const rows = this.db
      .prepare('SELECT * FROM vision_analyses ORDER BY created_at DESC LIMIT ?')
      .all(limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      mode: String(r.mode),
      model: String(r.model),
      language: String(r.language),
      prompt: String(r.prompt),
      imageCount: Number(r.image_count),
      result: JSON.parse(String(r.result_json || '{}')),
      latencyMs: Number(r.latency_ms),
      isDemo: Boolean(r.is_demo),
      createdAt: String(r.created_at),
    }));
  }

  saveBenchmarkRun(input: {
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
    results: Array<{
      taskId: string;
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
    }>;
  }): BenchmarkRunRecord {
    const runId = `run_${randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();

    this.db
      .prepare(
        `INSERT INTO benchmark_runs (id, name, dataset_id, model, category_filter, difficulty_filter, total_tasks, correct_count, accuracy, avg_latency_ms, is_demo, summary_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        runId,
        input.name,
        input.datasetId,
        input.model,
        input.categoryFilter,
        input.difficultyFilter,
        input.totalTasks,
        input.correctCount,
        input.accuracy,
        input.avgLatencyMs,
        input.isDemo ? 1 : 0,
        JSON.stringify(input.summary),
        now,
      );

    const insertRes = this.db.prepare(
      `INSERT INTO benchmark_results (id, run_id, task_id, category, difficulty, model_answer, normalized_model_answer, ground_truth, is_correct, error_type, explanation, latency_ms, verified_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    for (const r of input.results) {
      insertRes.run(
        `res_${randomUUID().slice(0, 8)}`,
        runId,
        r.taskId,
        r.category,
        r.difficulty,
        r.modelAnswer,
        r.normalizedModelAnswer,
        r.groundTruth,
        r.isCorrect ? 1 : 0,
        r.errorType,
        r.explanation,
        r.latencyMs,
        r.verifiedBy,
      );
    }

    return {
      id: runId,
      name: input.name,
      datasetId: input.datasetId,
      model: input.model,
      categoryFilter: input.categoryFilter,
      difficultyFilter: input.difficultyFilter,
      totalTasks: input.totalTasks,
      correctCount: input.correctCount,
      accuracy: input.accuracy,
      avgLatencyMs: input.avgLatencyMs,
      isDemo: input.isDemo,
      summary: input.summary,
      createdAt: now,
    };
  }

  listBenchmarkRuns(): BenchmarkRunRecord[] {
    const rows = this.db.prepare('SELECT * FROM benchmark_runs ORDER BY created_at DESC').all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      datasetId: String(r.dataset_id),
      model: String(r.model),
      categoryFilter: String(r.category_filter),
      difficultyFilter: String(r.difficulty_filter),
      totalTasks: Number(r.total_tasks),
      correctCount: Number(r.correct_count),
      accuracy: Number(r.accuracy),
      avgLatencyMs: Number(r.avg_latency_ms),
      isDemo: Boolean(r.is_demo),
      summary: JSON.parse(String(r.summary_json || '{}')),
      createdAt: String(r.created_at),
    }));
  }

  getBenchmarkRunDetails(runId: string) {
    const runRow = this.db.prepare('SELECT * FROM benchmark_runs WHERE id = ?').get(runId) as Record<string, unknown> | undefined;
    if (!runRow) return null;
    const resultRows = this.db
      .prepare(
        `SELECT br.*, t.title as task_title, t.question as task_question
         FROM benchmark_results br
         LEFT JOIN tasks t ON br.task_id = t.id
         WHERE br.run_id = ?`,
      )
      .all(runId) as Array<Record<string, unknown>>;

    return {
      run: {
        id: String(runRow.id),
        name: String(runRow.name),
        datasetId: String(runRow.dataset_id),
        model: String(runRow.model),
        categoryFilter: String(runRow.category_filter),
        difficultyFilter: String(runRow.difficulty_filter),
        totalTasks: Number(runRow.total_tasks),
        correctCount: Number(runRow.correct_count),
        accuracy: Number(runRow.accuracy),
        avgLatencyMs: Number(runRow.avg_latency_ms),
        isDemo: Boolean(runRow.is_demo),
        summary: JSON.parse(String(runRow.summary_json || '{}')),
        createdAt: String(runRow.created_at),
      },
      results: resultRows.map((r) => ({
        id: String(r.id),
        taskId: String(r.task_id),
        taskTitle: String(r.task_title || r.task_id),
        taskQuestion: String(r.task_question || ''),
        category: String(r.category),
        difficulty: String(r.difficulty),
        modelAnswer: String(r.model_answer),
        normalizedModelAnswer: String(r.normalized_model_answer),
        groundTruth: String(r.ground_truth),
        isCorrect: Boolean(r.is_correct),
        errorType: String(r.error_type),
        explanation: String(r.explanation),
        latencyMs: Number(r.latency_ms),
        verifiedBy: String(r.verified_by),
      })),
    };
  }

  getAnalyticsSummary() {
    const taskTotal = (this.db.prepare('SELECT COUNT(*) as cnt FROM tasks').get() as { cnt: number }).cnt;
    const datasetTotal = (this.db.prepare('SELECT COUNT(*) as cnt FROM datasets').get() as { cnt: number }).cnt;
    const validationTotal = (this.db.prepare('SELECT COUNT(*) as cnt FROM validation_logs').get() as { cnt: number }).cnt;
    const benchmarkTotal = (this.db.prepare('SELECT COUNT(*) as cnt FROM benchmark_runs').get() as { cnt: number }).cnt;
    const visionTotal = (this.db.prepare('SELECT COUNT(*) as cnt FROM vision_analyses').get() as { cnt: number }).cnt;
    const infraImageTotal = (this.db.prepare('SELECT COUNT(*) as cnt FROM infra_images').get() as { cnt: number }).cnt;
    const verifiedGtImagesTotal = (
      this.db
        .prepare("SELECT COUNT(DISTINCT image_id) as cnt FROM annotations WHERE is_ground_truth = 1 AND status = 'approved' AND source = 'human'")
        .get() as { cnt: number }
    ).cnt;
    const experimentTotal = (this.db.prepare('SELECT COUNT(*) as cnt FROM experiments').get() as { cnt: number }).cnt;

    const tasksByCategory = this.db
      .prepare('SELECT category, COUNT(*) as count FROM tasks GROUP BY category ORDER BY count DESC')
      .all() as Array<{ category: string; count: number }>;

    const tasksByDifficulty = this.db
      .prepare('SELECT difficulty, COUNT(*) as count FROM tasks GROUP BY difficulty')
      .all() as Array<{ difficulty: string; count: number }>;

    const validationBreakdown = this.db
      .prepare('SELECT validation_status as status, COUNT(*) as count FROM tasks GROUP BY validation_status')
      .all() as Array<{ status: string; count: number }>;

    const runs = this.listBenchmarkRuns();
    const measuredRuns = runs.filter((r) => !r.isDemo);

    const accuracyByCategory = this.db
      .prepare(
        `SELECT br.category,
          COUNT(*) as total,
          SUM(br.is_correct) as correct,
          ROUND(AVG(br.is_correct) * 100.0, 1) as accuracy
         FROM benchmark_results br
         JOIN benchmark_runs r ON br.run_id = r.id
         WHERE r.is_demo = 0
         GROUP BY br.category`,
      )
      .all() as Array<{ category: string; total: number; correct: number; accuracy: number }>;

    const accuracyByDifficulty = this.db
      .prepare(
        `SELECT br.difficulty,
          COUNT(*) as total,
          SUM(br.is_correct) as correct,
          ROUND(AVG(br.is_correct) * 100.0, 1) as accuracy
         FROM benchmark_results br
         JOIN benchmark_runs r ON br.run_id = r.id
         WHERE r.is_demo = 0
         GROUP BY br.difficulty`,
      )
      .all() as Array<{ difficulty: string; total: number; correct: number; accuracy: number }>;

    const modelComparison = this.db
      .prepare(
        `SELECT model,
          COUNT(*) as runs,
          SUM(total_tasks) as total_tasks,
          ROUND(AVG(accuracy), 1) as avg_accuracy,
          ROUND(AVG(avg_latency_ms), 0) as avg_latency_ms,
          is_demo as isDemo
         FROM benchmark_runs
         GROUP BY model, is_demo`,
      )
      .all() as Array<{ model: string; runs: number; total_tasks: number; avg_accuracy: number; avg_latency_ms: number; isDemo: number }>;

    const errorDistribution = this.db
      .prepare(
        `SELECT error_type as errorType, COUNT(*) as count
         FROM benchmark_results
         WHERE is_correct = 0
         GROUP BY error_type
         ORDER BY count DESC`,
      )
      .all() as Array<{ errorType: string; count: number }>;

    const expLatencyRow = this.db
      .prepare("SELECT AVG(CAST(json_extract(metrics_json, '$.avgLatencyMs') AS REAL)) as avg_ms, COUNT(*) as cnt FROM experiments WHERE json_extract(metrics_json, '$.avgLatencyMs') IS NOT NULL")
      .get() as { avg_ms: number | null; cnt: number };
    const visionLatencyRow = this.db
      .prepare('SELECT AVG(latency_ms) as avg_ms, COUNT(*) as cnt FROM vision_analyses')
      .get() as { avg_ms: number | null; cnt: number };
    const benchLatencyRow = this.db
      .prepare('SELECT AVG(avg_latency_ms) as avg_ms, COUNT(*) as cnt FROM benchmark_runs')
      .get() as { avg_ms: number | null; cnt: number };

    const latencyParts: Array<{ avg: number; cnt: number }> = [];
    if (expLatencyRow.cnt > 0 && expLatencyRow.avg_ms != null) latencyParts.push({ avg: Number(expLatencyRow.avg_ms), cnt: Number(expLatencyRow.cnt) });
    if (visionLatencyRow.cnt > 0 && visionLatencyRow.avg_ms != null) latencyParts.push({ avg: Number(visionLatencyRow.avg_ms), cnt: Number(visionLatencyRow.cnt) });
    if (benchLatencyRow.cnt > 0 && benchLatencyRow.avg_ms != null) latencyParts.push({ avg: Number(benchLatencyRow.avg_ms), cnt: Number(benchLatencyRow.cnt) });

    const totalLatencyItems = latencyParts.reduce((s, p) => s + p.cnt, 0);
    const avgProcessingTimeMs =
      totalLatencyItems > 0
        ? Math.round(latencyParts.reduce((s, p) => s + p.avg * p.cnt, 0) / totalLatencyItems)
        : null;

    const allDatasets = this.listDatasets();
    const allExperiments = this.listExperiments();
    const datasetPerformance = allDatasets.map((ds) => {
      const dsExps = allExperiments.filter((e) => e.datasetId === ds.id);
      const clsAccs = dsExps
        .map((e) => (e.metrics?.classification as { accuracy?: number } | undefined)?.accuracy)
        .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      const detIous = dsExps
        .map((e) => (e.metrics?.detection as { meanIoU?: number } | undefined)?.meanIoU)
        .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      return {
        datasetId: ds.id,
        name: ds.name,
        domain: ds.domain,
        version: ds.version,
        imageCount: ds.imageCount,
        taskCount: ds.taskCount,
        verifiedCount: ds.verifiedCount,
        experimentCount: dsExps.length,
        avgClassificationAccuracy: clsAccs.length > 0 ? Number((clsAccs.reduce((a, b) => a + b, 0) / clsAccs.length).toFixed(1)) : null,
        avgMeanIoU: detIous.length > 0 ? Number((detIous.reduce((a, b) => a + b, 0) / detIous.length).toFixed(3)) : null,
      };
    });

    const recentExpRows = this.db
      .prepare('SELECT id, name, model_id, status, created_at FROM experiments ORDER BY created_at DESC LIMIT 4')
      .all() as Array<{ id: string; name: string; model_id: string; status: string; created_at: string }>;
    const recentVisionRows = this.db
      .prepare('SELECT id, mode, model, latency_ms, created_at FROM vision_analyses ORDER BY created_at DESC LIMIT 4')
      .all() as Array<{ id: string; mode: string; model: string; latency_ms: number; created_at: string }>;
    const recentImgRows = this.db
      .prepare('SELECT id, title, category, quality_status, created_at FROM infra_images ORDER BY created_at DESC LIMIT 4')
      .all() as Array<{ id: string; title: string; category: string; quality_status: string; created_at: string }>;

    const recentActivity = [
      ...recentExpRows.map((e) => ({
        id: e.id,
        kind: 'experiment' as const,
        title: e.name,
        detail: `Model ${e.model_id} · ${e.status}`,
        timestamp: e.created_at,
      })),
      ...recentVisionRows.map((v) => ({
        id: v.id,
        kind: 'vision' as const,
        title: `Vision Analysis (${v.mode.replace(/_/g, ' ')})`,
        detail: `${v.model} · ${v.latency_ms}ms`,
        timestamp: v.created_at,
      })),
      ...recentImgRows.map((im) => ({
        id: im.id,
        kind: 'image' as const,
        title: im.title,
        detail: `${im.category} · ${im.quality_status}`,
        timestamp: im.created_at,
      })),
    ]
      .sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1))
      .slice(0, 8);

    const availableModelsCount = getSupportedModels().length;

    return {
      counts: {
        tasks: Number(taskTotal),
        datasets: Number(datasetTotal),
        validations: Number(validationTotal),
        benchmarks: Number(benchmarkTotal),
        measuredBenchmarks: measuredRuns.length,
        visionAnalyses: Number(visionTotal),
        infraImages: Number(infraImageTotal),
        verifiedGtImages: Number(verifiedGtImagesTotal),
        experiments: Number(experimentTotal),
        availableModels: availableModelsCount,
      },
      avgProcessingTimeMs,
      tasksByCategory,
      tasksByDifficulty,
      validationBreakdown,
      accuracyTrend: [...runs].reverse().map((r) => ({
        id: r.id,
        name: r.name,
        model: r.model,
        accuracy: r.accuracy,
        totalTasks: r.totalTasks,
        isDemo: r.isDemo,
        createdAt: r.createdAt,
      })),
      accuracyByCategory,
      accuracyByDifficulty,
      modelComparison: modelComparison.map((m) => ({
        ...m,
        isDemo: Boolean(m.isDemo),
      })),
      errorDistribution,
      datasetPerformance,
      recentActivity,
      leaderboard: this.getLeaderboard(),
    };
  }

  getLeaderboard() {
    const exps = this.listExperiments();
    const byModel = new Map<
      string,
      {
        modelId: string;
        provider: string;
        experimentCount: number;
        totalTasksEvaluated: number;
        accuracies: number[];
        macroF1s: number[];
        meanIoUs: number[];
        map50s: number[];
        latencies: number[];
        lastEvaluatedAt: string;
      }
    >();

    for (const exp of exps) {
      const m = exp.metrics as {
        totalTasks?: number;
        avgLatencyMs?: number;
        classification?: { accuracy?: number; macroF1?: number } | null;
        detection?: { meanIoU?: number; mAP50?: number } | null;
      };
      const entry = byModel.get(exp.modelId) || {
        modelId: exp.modelId,
        provider: exp.modelProvider,
        experimentCount: 0,
        totalTasksEvaluated: 0,
        accuracies: [],
        macroF1s: [],
        meanIoUs: [],
        map50s: [],
        latencies: [],
        lastEvaluatedAt: exp.createdAt,
      };
      entry.experimentCount += 1;
      entry.totalTasksEvaluated += Number(m.totalTasks || 0);
      if (typeof m.classification?.accuracy === 'number') entry.accuracies.push(m.classification.accuracy);
      if (typeof m.classification?.macroF1 === 'number') entry.macroF1s.push(m.classification.macroF1);
      if (typeof m.detection?.meanIoU === 'number') entry.meanIoUs.push(m.detection.meanIoU);
      if (typeof m.detection?.mAP50 === 'number') entry.map50s.push(m.detection.mAP50);
      if (typeof m.avgLatencyMs === 'number') entry.latencies.push(m.avgLatencyMs);
      if (exp.createdAt > entry.lastEvaluatedAt) entry.lastEvaluatedAt = exp.createdAt;
      byModel.set(exp.modelId, entry);
    }

    const avg = (arr: number[], digits = 1) =>
      arr.length > 0 ? Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(digits)) : null;

    return Array.from(byModel.values())
      .map((e) => ({
        modelId: e.modelId,
        provider: e.provider,
        experimentCount: e.experimentCount,
        totalTasksEvaluated: e.totalTasksEvaluated,
        avgAccuracy: avg(e.accuracies, 1),
        avgMacroF1: avg(e.macroF1s, 1),
        avgMeanIoU: avg(e.meanIoUs, 3),
        avgMap50: avg(e.map50s, 1),
        avgLatencyMs: Math.round(avg(e.latencies, 0) ?? 0),
        lastEvaluatedAt: e.lastEvaluatedAt,
      }))
      .sort((a, b) => (b.avgAccuracy ?? -1) - (a.avgAccuracy ?? -1) || (b.avgMeanIoU ?? -1) - (a.avgMeanIoU ?? -1));
  }

  saveResearchNote(input: { runId?: string | null; model: string; prompt: string; responseText: string }) {
    const id = `note_${randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO research_notes (id, run_id, model, prompt, response_text, is_ai_generated, created_at)
         VALUES (?, ?, ?, ?, ?, 1, ?)`,
      )
      .run(id, input.runId || null, input.model, input.prompt, input.responseText, now);
    return { id, ...input, isAiGenerated: true, createdAt: now };
  }

  listResearchNotes(limit = 20) {
    const rows = this.db.prepare('SELECT * FROM research_notes ORDER BY created_at DESC LIMIT ?').all(limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      runId: r.run_id ? String(r.run_id) : null,
      model: String(r.model),
      prompt: String(r.prompt),
      responseText: String(r.response_text),
      isAiGenerated: Boolean(r.is_ai_generated),
      createdAt: String(r.created_at),
    }));
  }

  getSettings(): UserSettingsRecord {
    const row = this.db.prepare('SELECT * FROM user_settings WHERE id = ?').get('default') as Record<string, unknown>;
    return {
      id: String(row.id),
      displayName: String(row.display_name),
      role: String(row.role),
      preferredLanguage: String(row.preferred_language),
      defaultModel: String(row.default_model),
      privacySaveHistory: Boolean(row.privacy_save_history),
      maxUploadMb: Number(row.max_upload_mb),
      updatedAt: String(row.updated_at),
    };
  }

  updateSettings(patch: Partial<Omit<UserSettingsRecord, 'id' | 'updatedAt'>>): UserSettingsRecord {
    const current = this.getSettings();
    const next = {
      displayName: patch.displayName ?? current.displayName,
      role: patch.role ?? current.role,
      preferredLanguage: patch.preferredLanguage ?? current.preferredLanguage,
      defaultModel: patch.defaultModel ?? current.defaultModel,
      privacySaveHistory: patch.privacySaveHistory ?? current.privacySaveHistory,
      maxUploadMb: patch.maxUploadMb ?? current.maxUploadMb,
    };
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE user_settings
         SET display_name = ?, role = ?, preferred_language = ?, default_model = ?, privacy_save_history = ?, max_upload_mb = ?, updated_at = ?
         WHERE id = 'default'`,
      )
      .run(
        next.displayName,
        next.role,
        next.preferredLanguage,
        next.defaultModel,
        next.privacySaveHistory ? 1 : 0,
        next.maxUploadMb,
        now,
      );
    return this.getSettings();
  }

  clearUserHistory() {
    this.db.exec(`
      DELETE FROM vision_analyses;
      DELETE FROM benchmark_results;
      DELETE FROM benchmark_runs;
      DELETE FROM research_notes;
      DELETE FROM experiment_results;
      DELETE FROM experiments;
    `);
  }

  // ============================================================================
  // Infrastructure Images, Annotations, Reviews & Experiments Repository
  // ============================================================================

  insertInfraImage(input: {
    id?: string;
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
  }): InfraImageRecord {
    const id = input.id || `img_${randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();

    // Exact SHA-256 or near-duplicate dHash (>=92% bit similarity) check
    const existing = this.db
      .prepare('SELECT id, sha256_hash, dhash FROM infra_images WHERE dataset_id = ?')
      .all(input.datasetId) as Array<{ id: string; sha256_hash: string; dhash: string }>;

    let duplicateOfId: string | null = null;
    for (const row of existing) {
      if (row.sha256_hash === input.sha256Hash || computeHashSimilarityPct(row.dhash, input.dhash) >= 92) {
        duplicateOfId = row.id;
        break;
      }
    }

    this.db
      .prepare(
        `INSERT INTO infra_images (id, dataset_id, filename, title, category, split, width, height, byte_size, mime_type, sha256_hash, dhash, blur_score, brightness, contrast, quality_status, tags_json, data_url, is_duplicate, duplicate_of_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.datasetId,
        input.filename,
        input.title,
        input.category,
        input.split,
        input.width,
        input.height,
        input.byteSize,
        input.mimeType,
        input.sha256Hash,
        input.dhash,
        input.blurScore,
        input.brightness,
        input.contrast,
        input.qualityStatus,
        JSON.stringify(input.tags),
        input.dataUrl,
        duplicateOfId ? 1 : 0,
        duplicateOfId,
        now,
      );

    this.db.prepare('UPDATE datasets SET updated_at = ? WHERE id = ?').run(now, input.datasetId);
    return this.getInfraImageById(id)!;
  }

  listInfraImages(filters?: {
    datasetId?: string;
    category?: string;
    split?: string;
    qualityStatus?: string;
    search?: string;
    sortBy?: string;
    sortDir?: string;
  }): InfraImageRecord[] {
    return this.listInfraImagesPaginated({ ...filters, limit: 1000, offset: 0 }).images;
  }

  listInfraImagesPaginated(filters?: {
    datasetId?: string;
    category?: string;
    split?: string;
    qualityStatus?: string;
    search?: string;
    sortBy?: string;
    sortDir?: string;
    limit?: number;
    offset?: number;
  }): { images: InfraImageRecord[]; total: number; limit: number; offset: number } {
    const where: string[] = [];
    const args: Array<string | number> = [];
    if (filters?.datasetId && filters.datasetId !== 'all') {
      where.push('dataset_id = ?');
      args.push(filters.datasetId);
    }
    if (filters?.category && filters.category !== 'all') {
      where.push('category = ?');
      args.push(filters.category);
    }
    if (filters?.split && filters.split !== 'all') {
      where.push('split = ?');
      args.push(filters.split);
    }
    if (filters?.qualityStatus && filters.qualityStatus !== 'all') {
      where.push('quality_status = ?');
      args.push(filters.qualityStatus);
    }
    if (filters?.search && filters.search.trim()) {
      where.push('(title LIKE ? OR filename LIKE ? OR tags_json LIKE ?)');
      const term = `%${filters.search.trim()}%`;
      args.push(term, term, term);
    }

    const sortColumnMap: Record<string, string> = {
      created_at: 'created_at',
      title: 'title',
      blur_score: 'blur_score',
      category: 'category',
      split: 'split',
    };
    const sortCol = sortColumnMap[filters?.sortBy || ''] || 'created_at';
    const sortDir = filters?.sortDir === 'asc' ? 'ASC' : 'DESC';

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const countRow = this.db.prepare(`SELECT COUNT(*) as cnt FROM infra_images ${whereSql}`).get(...args) as { cnt: number };
    const limit = Math.min(1000, Math.max(1, Number(filters?.limit || 100)));
    const offset = Math.max(0, Number(filters?.offset || 0));

    const rows = this.db
      .prepare(`SELECT * FROM infra_images ${whereSql} ORDER BY ${sortCol} ${sortDir} LIMIT ? OFFSET ?`)
      .all(...args, limit, offset) as Array<Record<string, unknown>>;

    return {
      images: rows.map((r) => this.mapInfraImageRow(r)),
      total: Number(countRow.cnt || 0),
      limit,
      offset,
    };
  }

  getInfraImageById(id: string): InfraImageRecord | null {
    const row = this.db.prepare('SELECT * FROM infra_images WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    return row ? this.mapInfraImageRow(row) : null;
  }

  updateInfraImageMeta(id: string, patch: { split?: DatasetSplit; category?: InfraCategory; tags?: string[]; title?: string }): InfraImageRecord | null {
    const existing = this.getInfraImageById(id);
    if (!existing) return null;
    this.db
      .prepare('UPDATE infra_images SET split = ?, category = ?, tags_json = ?, title = ? WHERE id = ?')
      .run(
        patch.split ?? existing.split,
        patch.category ?? existing.category,
        JSON.stringify(patch.tags ?? existing.tags),
        patch.title ?? existing.title,
        id,
      );
    return this.getInfraImageById(id);
  }

  createAnnotation(input: {
    imageId: string;
    annotatorName: string;
    source: 'human' | 'ai_prediction';
    category: InfraCategory;
    severity: number;
    confidence: number;
    bboxes: BoundingBox[];
    polygons: PolygonAnnotation[];
    notes: string;
    status?: 'pending' | 'approved' | 'disputed' | 'superseded';
    isGroundTruth?: boolean;
  }): AnnotationRecord {
    const id = `ann_${randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const versionRow = this.db
      .prepare('SELECT MAX(version) as max_v FROM annotations WHERE image_id = ?')
      .get(input.imageId) as { max_v: number | null };
    const nextVersion = (versionRow.max_v || 0) + 1;

    // Never allow AI predictions to become verified ground truth directly
    const isGt = input.source === 'human' && Boolean(input.isGroundTruth) && input.status === 'approved';
    if (isGt) {
      this.db
        .prepare("UPDATE annotations SET is_ground_truth = 0, status = CASE WHEN is_ground_truth = 1 THEN 'superseded' ELSE status END WHERE image_id = ?")
        .run(input.imageId);
    }

    this.db
      .prepare(
        `INSERT INTO annotations (id, image_id, annotator_name, source, category, severity, confidence, bboxes_json, polygons_json, notes, status, version, is_ground_truth, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.imageId,
        input.annotatorName,
        input.source,
        input.category,
        input.severity,
        input.confidence,
        JSON.stringify(input.bboxes),
        JSON.stringify(input.polygons),
        input.notes,
        input.status || 'pending',
        nextVersion,
        isGt ? 1 : 0,
        now,
      );

    return this.getAnnotationById(id)!;
  }

  getAnnotationById(id: string): AnnotationRecord | null {
    const row = this.db.prepare('SELECT * FROM annotations WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    return row ? this.mapAnnotationRow(row) : null;
  }

  listAnnotationsForImage(imageId: string): AnnotationRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM annotations WHERE image_id = ? ORDER BY version DESC, created_at DESC')
      .all(imageId) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapAnnotationRow(r));
  }

  listAllAnnotations(limit = 200): AnnotationRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM annotations ORDER BY created_at DESC LIMIT ?')
      .all(limit) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapAnnotationRow(r));
  }

  getApprovedGroundTruthForImage(imageId: string): AnnotationRecord | null {
    const row = this.db
      .prepare("SELECT * FROM annotations WHERE image_id = ? AND is_ground_truth = 1 AND status = 'approved' AND source = 'human' ORDER BY version DESC LIMIT 1")
      .get(imageId) as Record<string, unknown> | undefined;
    return row ? this.mapAnnotationRow(row) : null;
  }

  createAnnotationReview(input: {
    annotationId: string;
    imageId: string;
    reviewerName: string;
    decision: 'approved' | 'rejected' | 'disagreement_flagged';
    disagreementReason: string;
  }): AnnotationReviewRecord {
    const ann = this.getAnnotationById(input.annotationId);
    if (!ann) throw new Error('Annotation not found.');
    if (input.decision === 'approved' && ann.source !== 'human') {
      throw new Error('Policy enforcement: AI-generated predictions cannot be approved as verified ground truth directly. Convert or correct as a human annotation first.');
    }

    const id = `rev_${randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();

    this.db
      .prepare(
        `INSERT INTO annotation_reviews (id, annotation_id, image_id, reviewer_name, decision, disagreement_reason, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, input.annotationId, input.imageId, input.reviewerName, input.decision, input.disagreementReason, now);

    if (input.decision === 'approved') {
      this.db
        .prepare("UPDATE annotations SET is_ground_truth = 0, status = CASE WHEN is_ground_truth = 1 THEN 'superseded' ELSE status END WHERE image_id = ? AND id != ?")
        .run(input.imageId, input.annotationId);
      this.db
        .prepare("UPDATE annotations SET status = 'approved', is_ground_truth = 1 WHERE id = ?")
        .run(input.annotationId);
    } else if (input.decision === 'disagreement_flagged') {
      this.db.prepare("UPDATE annotations SET status = 'disputed', is_ground_truth = 0 WHERE id = ?").run(input.annotationId);
    } else {
      this.db.prepare("UPDATE annotations SET status = 'superseded', is_ground_truth = 0 WHERE id = ?").run(input.annotationId);
    }

    return {
      id,
      annotationId: input.annotationId,
      imageId: input.imageId,
      reviewerName: input.reviewerName,
      decision: input.decision,
      disagreementReason: input.disagreementReason,
      createdAt: now,
    };
  }

  listAnnotationReviews(imageId?: string): AnnotationReviewRecord[] {
    const rows = imageId
      ? (this.db.prepare('SELECT * FROM annotation_reviews WHERE image_id = ? ORDER BY created_at DESC').all(imageId) as Array<Record<string, unknown>>)
      : (this.db.prepare('SELECT * FROM annotation_reviews ORDER BY created_at DESC LIMIT 100').all() as Array<Record<string, unknown>>);
    return rows.map((r) => ({
      id: String(r.id),
      annotationId: String(r.annotation_id),
      imageId: String(r.image_id),
      reviewerName: String(r.reviewer_name),
      decision: String(r.decision) as AnnotationReviewRecord['decision'],
      disagreementReason: String(r.disagreement_reason),
      createdAt: String(r.created_at),
    }));
  }

  saveExperiment(input: {
    name: string;
    datasetId: string;
    datasetVersion: number;
    taskVersion: number;
    modelProvider: string;
    modelId: string;
    promptVersion: string;
    config: Record<string, unknown>;
    metrics: Record<string, unknown>;
    status: 'completed' | 'failed';
    errorLog: string[];
    results: Array<{
      taskId: string;
      imageId: string | null;
      taskFamily: string;
      category: string;
      difficulty: string;
      groundTruth: Record<string, unknown>;
      prediction: Record<string, unknown>;
      isCorrect: boolean;
      iouScore: number | null;
      severityError: number | null;
      confidence: number | null;
      isUncertain: boolean;
      errorCategory: string;
      explanation: string;
      latencyMs: number;
    }>;
  }): ExperimentRecord {
    const id = `exp_${randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();

    this.db
      .prepare(
        `INSERT INTO experiments (id, name, dataset_id, dataset_version, task_version, model_provider, model_id, prompt_version, config_json, metrics_json, status, error_log_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.name,
        input.datasetId,
        input.datasetVersion,
        input.taskVersion,
        input.modelProvider,
        input.modelId,
        input.promptVersion,
        JSON.stringify(input.config),
        JSON.stringify(input.metrics),
        input.status,
        JSON.stringify(input.errorLog),
        now,
      );

    const stmt = this.db.prepare(
      `INSERT INTO experiment_results (id, experiment_id, task_id, image_id, task_family, category, difficulty, ground_truth_json, prediction_json, is_correct, iou_score, severity_error, confidence, is_uncertain, error_category, explanation, latency_ms)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    for (const r of input.results) {
      stmt.run(
        `eres_${randomUUID().slice(0, 8)}`,
        id,
        r.taskId,
        r.imageId,
        r.taskFamily,
        r.category,
        r.difficulty,
        JSON.stringify(r.groundTruth),
        JSON.stringify(r.prediction),
        r.isCorrect ? 1 : 0,
        r.iouScore,
        r.severityError,
        r.confidence,
        r.isUncertain ? 1 : 0,
        r.errorCategory,
        r.explanation,
        r.latencyMs,
      );
    }

    return this.getExperimentById(id)!.experiment;
  }

  listExperiments(): ExperimentRecord[] {
    const rows = this.db.prepare('SELECT * FROM experiments ORDER BY created_at DESC').all() as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapExperimentRow(r));
  }

  getExperimentById(id: string): { experiment: ExperimentRecord; results: ExperimentResultRecord[] } | null {
    const row = this.db.prepare('SELECT * FROM experiments WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    const resRows = this.db
      .prepare('SELECT * FROM experiment_results WHERE experiment_id = ?')
      .all(id) as Array<Record<string, unknown>>;

    return {
      experiment: this.mapExperimentRow(row),
      results: resRows.map((r) => ({
        id: String(r.id),
        experimentId: String(r.experiment_id),
        taskId: String(r.task_id),
        imageId: r.image_id ? String(r.image_id) : null,
        taskFamily: String(r.task_family),
        category: String(r.category),
        difficulty: String(r.difficulty),
        groundTruth: JSON.parse(String(r.ground_truth_json || '{}')),
        prediction: JSON.parse(String(r.prediction_json || '{}')),
        isCorrect: Boolean(r.is_correct),
        iouScore: r.iou_score != null ? Number(r.iou_score) : null,
        severityError: r.severity_error != null ? Number(r.severity_error) : null,
        confidence: r.confidence != null ? Number(r.confidence) : null,
        isUncertain: Boolean(r.is_uncertain),
        errorCategory: String(r.error_category),
        explanation: String(r.explanation),
        latencyMs: Number(r.latency_ms),
      })),
    };
  }

  private mapInfraImageRow(r: Record<string, unknown>): InfraImageRecord {
    return {
      id: String(r.id),
      datasetId: String(r.dataset_id),
      filename: String(r.filename),
      title: String(r.title),
      category: String(r.category) as InfraCategory,
      split: String(r.split) as DatasetSplit,
      width: Number(r.width || 0),
      height: Number(r.height || 0),
      byteSize: Number(r.byte_size || 0),
      mimeType: String(r.mime_type),
      sha256Hash: String(r.sha256_hash),
      dhash: String(r.dhash),
      blurScore: Number(r.blur_score || 0),
      brightness: Number(r.brightness || 0),
      contrast: Number(r.contrast || 0),
      qualityStatus: String(r.quality_status) as InfraImageRecord['qualityStatus'],
      tags: JSON.parse(String(r.tags_json || '[]')) as string[],
      dataUrl: String(r.data_url),
      isDuplicate: Boolean(r.is_duplicate),
      duplicateOfId: r.duplicate_of_id ? String(r.duplicate_of_id) : null,
      createdAt: String(r.created_at),
    };
  }

  private mapAnnotationRow(r: Record<string, unknown>): AnnotationRecord {
    return {
      id: String(r.id),
      imageId: String(r.image_id),
      annotatorName: String(r.annotator_name),
      source: String(r.source) as 'human' | 'ai_prediction',
      category: String(r.category) as InfraCategory,
      severity: Number(r.severity || 3),
      confidence: Number(r.confidence ?? 1),
      bboxes: JSON.parse(String(r.bboxes_json || '[]')) as BoundingBox[],
      polygons: JSON.parse(String(r.polygons_json || '[]')) as PolygonAnnotation[],
      notes: String(r.notes || ''),
      status: String(r.status) as AnnotationRecord['status'],
      version: Number(r.version || 1),
      isGroundTruth: Boolean(r.is_ground_truth),
      createdAt: String(r.created_at),
    };
  }

  private mapExperimentRow(r: Record<string, unknown>): ExperimentRecord {
    return {
      id: String(r.id),
      name: String(r.name),
      datasetId: String(r.dataset_id),
      datasetVersion: Number(r.dataset_version || 1),
      taskVersion: Number(r.task_version || 1),
      modelProvider: String(r.model_provider),
      modelId: String(r.model_id),
      promptVersion: String(r.prompt_version),
      config: JSON.parse(String(r.config_json || '{}')),
      metrics: JSON.parse(String(r.metrics_json || '{}')),
      status: String(r.status) as 'completed' | 'failed',
      errorLog: JSON.parse(String(r.error_log_json || '[]')),
      createdAt: String(r.created_at),
    };
  }

  private mapTaskRow(r: Record<string, unknown>): TaskRecord {
    return {
      id: String(r.id),
      datasetId: String(r.dataset_id),
      title: String(r.title),
      category: String(r.category) as TaskCategory,
      difficulty: String(r.difficulty) as DifficultyLevel,
      question: String(r.question),
      groundTruth: String(r.ground_truth),
      answerType: String(r.answer_type) as AnswerType,
      tolerance: Number(r.tolerance || 0),
      options: JSON.parse(String(r.options_json || '[]')) as string[],
      spec: JSON.parse(String(r.spec_json || '{}')) as TaskSpec,
      svg: String(r.svg),
      specHash: String(r.spec_hash),
      validationStatus: String(r.validation_status) as ValidationStatus,
      validationNotes: String(r.validation_notes),
      version: Number(r.version || 1),
      isSample: Boolean(r.is_sample),
      createdAt: String(r.created_at),
    };
  }
}
