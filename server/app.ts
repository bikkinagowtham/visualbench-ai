import express, { type Express, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { getDefaultModelId, getExternalProviders, getSupportedModels, isGeminiConfigured, SERVER_CONFIG } from './config.ts';
import { analyzeDatasetBiasAndCoverage } from './datasetAnalyzer.ts';
import { VisualBenchDatabase } from './db.ts';
import {
  analyzeVisionImages,
  askResearchAssistant,
  evaluateTaskWithGemini,
  GeminiApiError,
  type VisionAnalysisMode,
} from './geminiService.ts';
import { analyzeImageBufferMetadata, computeHashSimilarityPct } from './imageAnalysis.ts';
import {
  classifyEvaluationError,
  computeExperimentMetrics,
  type EvalSampleInput,
  type ExperimentMetricsSummary,
} from './metricsEngine.ts';
import { evaluateInfraTaskWithAdapter, inspectInfrastructureImages } from './modelAdapters.ts';
import { generateResearchReportPdf, type ResearchReportData } from './reportGenerator.ts';
import { createRateLimiter, resolveSafeAssetPath, sanitizeText, validateImageDataUrlOrBase64 } from './security.ts';
import { renderSpecToPngBase64, renderSpecToSvg } from './svgAndPng.ts';
import { buildInfraTasksFromImage, INFRA_CATEGORY_DESCRIPTIONS } from './taskFactory.ts';
import { generateVisualTask } from './taskGenerator.ts';
import type {
  AnnotationRecord,
  AnswerType,
  BoundingBox,
  DatasetSplit,
  DifficultyLevel,
  InfraCategory,
  PolygonAnnotation,
  TaskCategory,
  TaskSpec,
} from './types.ts';
import { computeSpecHash, gradeModelAnswer, solveTaskDeterministically, validateTask } from './validator.ts';

const VALID_CATEGORIES = new Set<TaskCategory>([
  'object_counting',
  'spatial_reasoning',
  'shape_recognition',
  'visual_pattern',
  'chart_interpretation',
  'diagram_reasoning',
  'multi_object_relationship',
  'visual_sequence',
  'infra_classification',
  'infra_detection',
  'infra_severity',
  'infra_spatial',
  'infra_comparison',
]);

const VALID_PARAMETRIC_CATEGORIES = new Set<TaskCategory>([
  'object_counting',
  'spatial_reasoning',
  'shape_recognition',
  'visual_pattern',
  'chart_interpretation',
  'diagram_reasoning',
  'multi_object_relationship',
  'visual_sequence',
]);

const VALID_INFRA_CATEGORIES = new Set<InfraCategory>([
  'potholes',
  'road_cracks',
  'damaged_sidewalks',
  'blocked_pedestrian_ramps',
  'faded_road_markings',
  'surface_deterioration',
  'damaged_pedestrian_infrastructure',
]);

const VALID_SPLITS = new Set<DatasetSplit>(['train', 'val', 'test']);
const VALID_DIFFICULTIES = new Set<DifficultyLevel>(['easy', 'medium', 'hard']);

const VALID_MODES = new Set<VisionAnalysisMode>([
  'image_understanding',
  'object_identification',
  'visual_qa',
  'relationship_analysis',
  'chart_interpretation',
  'diagram_explanation',
  'document_understanding',
  'pattern_recognition',
  'image_comparison',
  'image_summarization',
]);

const SAMPLE_GALLERY_FILES: Record<string, string> = {
  chart_telemetry: 'sample_chart_telemetry_1795674409461.jpg',
  diagram_optics: 'sample_diagram_optics_1795674411084.jpg',
  spatial_blocks: 'sample_spatial_blocks_1795674409926.jpg',
  infra_pothole: 'infra_pothole_asphalt_1795676095142.jpg',
  infra_cracks: 'infra_road_cracks_1795676094818.jpg',
  infra_sidewalk: 'infra_damaged_sidewalk_1795676094901.jpg',
  infra_ramp: 'infra_blocked_ramp_1795676095134.jpg',
  infra_crosswalk: 'infra_faded_crosswalk_1795676095375.jpg',
};

function parseDataUrlParts(dataUrl: string): { mimeType: 'image/png' | 'image/jpeg' | 'image/webp'; base64Data: string } | null {
  const m = dataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,(.+)$/s);
  if (!m) return null;
  return { mimeType: m[1] as 'image/png' | 'image/jpeg' | 'image/webp', base64Data: m[2] };
}

function clamp1000(val: unknown): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1000, Math.round(n)));
}

function buildResearchReportData(db: VisualBenchDatabase): ResearchReportData {
  const datasets = db.listDatasets();
  const infraImages = db.listInfraImages();
  const allAnns = db.listAllAnnotations(1000);
  const reviews = db.listAnnotationReviews();
  const { total: totalTasks } = db.listTasks({ limit: 1 });
  const experiments = db.listExperiments();

  const annsByImg = new Map<string, AnnotationRecord[]>();
  for (const a of allAnns) {
    const arr = annsByImg.get(a.imageId) || [];
    arr.push(a);
    annsByImg.set(a.imageId, arr);
  }

  const combinedBias = analyzeDatasetBiasAndCoverage('all_datasets', infraImages, annsByImg);
  const humanVerifiedAnnotations = allAnns.filter((a) => a.source === 'human' && a.isGroundTruth && a.status === 'approved').length;
  const disputedAnnotations = reviews.filter((r) => r.decision === 'disagreement_flagged').length;

  const failureExamples: ResearchReportData['failureExamples'] = [];
  const latestMetrics: ResearchReportData['evaluationSummary']['latestMetrics'] = [];
  const evaluatedModels = new Set<string>();

  for (const exp of experiments.slice(0, 10)) {
    evaluatedModels.add(exp.modelId);
    const m = exp.metrics as Partial<ExperimentMetricsSummary>;
    latestMetrics.push({
      experimentId: exp.id,
      name: exp.name,
      model: exp.modelId,
      accuracy: m.classification?.accuracy ?? null,
      f1: m.classification?.macroF1 ?? null,
      meanIoU: m.detection?.meanIoU ?? null,
      mAP50: m.detection?.mAP50 ?? null,
      avgLatencyMs: Number(m.avgLatencyMs || 0),
    });

    const details = db.getExperimentById(exp.id);
    if (details) {
      for (const r of details.results) {
        if (!r.isCorrect && failureExamples.length < 12) {
          failureExamples.push({
            experimentName: exp.name,
            model: exp.modelId,
            errorCategory: r.errorCategory,
            explanation: r.explanation,
          });
        }
      }
    }
  }

  const strengths: string[] = [];
  const weaknesses: string[] = [];

  if (experiments.length === 0) {
    strengths.push('Human-verified ground-truth pipeline and Task Families A-E are active; execute an experiment in the Evaluation Arena to record live model strengths.');
    weaknesses.push('No evaluation experiments have been recorded yet in this database.');
  } else {
    const withCls = latestMetrics.filter((m) => m.accuracy != null);
    if (withCls.length > 0) {
      const best = [...withCls].sort((a, b) => (b.accuracy || 0) - (a.accuracy || 0))[0];
      strengths.push(`Highest observed classification accuracy: ${best.accuracy}% (${best.model} in "${best.name}").`);
    }
    const withDet = latestMetrics.filter((m) => m.meanIoU != null);
    if (withDet.length > 0) {
      const bestDet = [...withDet].sort((a, b) => (b.meanIoU || 0) - (a.meanIoU || 0))[0];
      strengths.push(`Best localization alignment: Mean IoU ${bestDet.meanIoU} and mAP@0.5 ${bestDet.mAP50 ?? 'N/A'}% (${bestDet.model}).`);
    }
    if (failureExamples.length > 0) {
      const counts = new Map<string, number>();
      for (const f of failureExamples) counts.set(f.errorCategory, (counts.get(f.errorCategory) || 0) + 1);
      const top = Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0];
      weaknesses.push(`Primary failure mode observed across logged errors: ${top[0]} (${top[1]} sampled instances).`);
    } else {
      weaknesses.push('No failing predictions recorded in sampled experiment logs.');
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    title: 'VISUALBENCH AI Research & Evaluation Report',
    subtitle: 'Real-World Visual Intelligence & Model Evaluation Lab',
    problemStatement:
      'Evaluating multimodal vision-language models on real-world road and pedestrian infrastructure inspection requires human-verified ground truth, reproducible task families, and independent deterministic grading to prevent model self-grading bias.',
    imageFamilyDescription:
      'Primary domain covers road and pedestrian infrastructure defects: potholes, road cracks, damaged sidewalks, blocked pedestrian ramps, faded road markings, surface deterioration, and damaged pedestrian infrastructure.',
    datasetMethodology: {
      totalDatasets: datasets.length,
      totalImages: infraImages.length,
      verifiedGroundTruthImages: infraImages.length - combinedBias.missingGroundTruthCount,
      categoryDistribution: combinedBias.classDistribution.map((c) => ({ category: c.category, count: c.count })),
      limitations: combinedBias.coverageLimitations,
    },
    taskGenerationMethodology: {
      totalTasks,
      taskFamilies: [
        'Task A: Defect Classification',
        'Task B: Bounding-Box Localization',
        'Task C: 1-5 Severity Estimation',
        'Task D: Spatial Quadrant & Multi-Defect Reasoning',
        'Task E: Pairwise Visual Comparison',
      ],
      duplicatePrevention: 'SHA-256 canonical spec hashing + 64-bit dHash near-duplicate image screening (>=92% bit similarity).',
    },
    groundTruthVerification: {
      humanVerifiedAnnotations,
      disputedAnnotations,
      policy: 'AI predictions are strictly stored with source="ai_prediction" and blocked at database/API layers from direct approval as ground truth.',
    },
    evaluationSummary: {
      totalExperiments: experiments.length,
      evaluatedModels: Array.from(evaluatedModels),
      latestMetrics,
    },
    strengths,
    weaknesses,
    failureExamples,
    futureImprovements: [
      'Expand dataset coverage across underrepresented categories (surface_deterioration, damaged_pedestrian_infrastructure) and degraded-visibility (low-light, motion blur) captures.',
      'Increase multi-annotator consensus rounds on severity levels 3-5 to reduce ordinal rating boundary variance.',
    ],
  };
}

export function createApp(database?: VisualBenchDatabase): { app: Express; db: VisualBenchDatabase } {
  const db = database || new VisualBenchDatabase();
  const app = express();

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '24mb' }));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  const aiRateLimiter = createRateLimiter(
    SERVER_CONFIG.aiRateLimitWindowMs,
    SERVER_CONFIG.aiRateLimitMaxRequests,
  );

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      geminiConfigured: isGeminiConfigured(),
      externalProvidersCount: getExternalProviders().length,
      defaultModel: getDefaultModelId(),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/config/models', (_req, res) => {
    res.json({
      models: getSupportedModels(),
      defaultModel: getDefaultModelId(),
      geminiConfigured: isGeminiConfigured(),
      externalProvidersCount: getExternalProviders().length,
      maxUploadBytes: SERVER_CONFIG.maxUploadBytes,
      allowedMimeTypes: SERVER_CONFIG.allowedMimeTypes,
    });
  });

  app.get('/api/sample-image/:key', (req, res) => {
    const key = sanitizeText(req.params.key, 64);
    const filename = SAMPLE_GALLERY_FILES[key];
    if (!filename) {
      res.status(404).json({ error: 'Sample image not found.' });
      return;
    }
    const baseDir = path.resolve(process.cwd(), 'src', 'assets', 'images');
    const resolved = resolveSafeAssetPath(baseDir, filename);
    if (!resolved || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Sample image file missing.' });
      return;
    }
    const buffer = fs.readFileSync(resolved);
    res.json({
      key,
      mimeType: 'image/jpeg',
      dataUrl: `data:image/jpeg;base64,${buffer.toString('base64')}`,
    });
  });

  // ============================================================================
  // INFRASTRUCTURE IMAGE INTELLIGENCE ENGINE
  // ============================================================================

  app.get('/api/infra/images', (req, res) => {
    const paginated = db.listInfraImagesPaginated({
      datasetId: sanitizeText(String(req.query.datasetId || 'all'), 64),
      category: sanitizeText(String(req.query.category || 'all'), 48),
      split: sanitizeText(String(req.query.split || 'all'), 16),
      qualityStatus: sanitizeText(String(req.query.qualityStatus || 'all'), 20),
      search: sanitizeText(String(req.query.search || ''), 120),
      sortBy: sanitizeText(String(req.query.sortBy || 'created_at'), 32),
      sortDir: sanitizeText(String(req.query.sortDir || 'desc'), 8),
      limit: req.query.limit ? Number(req.query.limit) : 1000,
      offset: req.query.offset ? Number(req.query.offset) : 0,
    });

    const enriched = paginated.images.map((img) => {
      const anns = db.listAnnotationsForImage(img.id);
      const gt = anns.find((a) => a.isGroundTruth && a.status === 'approved' && a.source === 'human') || null;
      const latestAi = anns.find((a) => a.source === 'ai_prediction') || null;
      return {
        ...img,
        hasGroundTruth: Boolean(gt),
        groundTruthAnnotation: gt,
        latestAiPrediction: latestAi,
        annotationCount: anns.length,
      };
    });

    res.json({
      images: enriched,
      total: paginated.total,
      limit: paginated.limit,
      offset: paginated.offset,
    });
  });

  app.post('/api/infra/images', (req, res) => {
    try {
      const datasetId = sanitizeText(req.body?.datasetId || 'ds_road_pedestrian_infra', 64);
      const items = req.body?.images;
      if (!Array.isArray(items) || items.length === 0 || items.length > 20) {
        res.status(400).json({ error: 'Provide between 1 and 20 images per upload batch.' });
        return;
      }

      const settings = db.getSettings();
      const maxBytes = Math.min(SERVER_CONFIG.maxUploadBytes, settings.maxUploadMb * 1024 * 1024);
      const saved = [];

      for (const raw of items) {
        const check = validateImageDataUrlOrBase64(raw?.dataUrl, raw?.mimeType, maxBytes);
        if (!check.ok) {
          res.status(400).json({ error: check.error });
          return;
        }
        const meta = analyzeImageBufferMetadata(check.image.base64Data, check.image.mimeType, raw?.clientMetrics);
        const category: InfraCategory = VALID_INFRA_CATEGORIES.has(raw?.category)
          ? (raw.category as InfraCategory)
          : 'surface_deterioration';
        const split: DatasetSplit = VALID_SPLITS.has(raw?.split) ? (raw.split as DatasetSplit) : 'train';
        const tags = Array.isArray(raw?.tags) ? raw.tags.map((t: unknown) => sanitizeText(t, 40)).filter(Boolean) : [];
        const filename = sanitizeText(raw?.filename || 'upload.jpg', 120);
        const title = sanitizeText(raw?.title || filename.replace(/\.[^.]+$/, ''), 120);

        const rec = db.insertInfraImage({
          datasetId,
          filename,
          title,
          category,
          split,
          width: meta.width,
          height: meta.height,
          byteSize: check.image.byteLength,
          mimeType: check.image.mimeType,
          sha256Hash: meta.sha256Hash,
          dhash: meta.dhash,
          blurScore: meta.blurScore,
          brightness: meta.brightness,
          contrast: meta.contrast,
          qualityStatus: meta.qualityStatus,
          tags,
          dataUrl: `data:${check.image.mimeType};base64,${check.image.base64Data}`,
        });
        saved.push(rec);
      }

      res.status(201).json({
        uploadedCount: saved.length,
        duplicatesCount: saved.filter((i) => i.isDuplicate).length,
        images: saved,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Image upload failed.' });
    }
  });

  app.patch('/api/infra/images/:id', (req, res) => {
    const id = sanitizeText(req.params.id, 64);
    const patch: { split?: DatasetSplit; category?: InfraCategory; tags?: string[]; title?: string } = {};
    if (VALID_SPLITS.has(req.body?.split)) patch.split = req.body.split;
    if (VALID_INFRA_CATEGORIES.has(req.body?.category)) patch.category = req.body.category;
    if (Array.isArray(req.body?.tags)) patch.tags = req.body.tags.map((t: unknown) => sanitizeText(t, 40)).filter(Boolean);
    if (req.body?.title !== undefined) patch.title = sanitizeText(req.body.title, 120);

    const updated = db.updateInfraImageMeta(id, patch);
    if (!updated) {
      res.status(404).json({ error: 'Infrastructure image not found.' });
      return;
    }
    res.json({ image: updated });
  });

  app.post('/api/infra/similarity', (req, res) => {
    const imageAId = sanitizeText(req.body?.imageAId || '', 64);
    const imageBId = sanitizeText(req.body?.imageBId || '', 64);

    if (imageAId && imageBId) {
      const imgA = db.getInfraImageById(imageAId);
      const imgB = db.getInfraImageById(imageBId);
      if (!imgA || !imgB) {
        res.status(404).json({ error: 'One or both comparison images were not found.' });
        return;
      }
      const dhashSimilarityPct = computeHashSimilarityPct(imgA.dhash, imgB.dhash);
      const exactShaMatch = imgA.sha256Hash === imgB.sha256Hash;
      res.json({
        imageAId,
        imageBId,
        exactShaMatch,
        dhashSimilarityPct,
        isNearDuplicate: exactShaMatch || dhashSimilarityPct >= 92,
      });
      return;
    }

    const datasetId = sanitizeText(req.body?.datasetId || 'all', 64);
    const targetId = sanitizeText(req.body?.targetImageId || '', 64);
    const target = db.getInfraImageById(targetId);
    if (!target) {
      res.status(404).json({ error: 'Target image not found.' });
      return;
    }
    const candidates = db.listInfraImages({ datasetId }).filter((i) => i.id !== target.id);
    const matches = candidates
      .map((c) => ({
        imageId: c.id,
        title: c.title,
        category: c.category,
        exactShaMatch: c.sha256Hash === target.sha256Hash,
        similarityPct: computeHashSimilarityPct(target.dhash, c.dhash),
      }))
      .sort((a, b) => b.similarityPct - a.similarityPct);

    res.json({ targetImageId: target.id, matches });
  });

  app.post('/api/infra/inspect', aiRateLimiter, async (req, res) => {
    try {
      const imageIds = Array.isArray(req.body?.imageIds) ? req.body.imageIds.map((id: unknown) => sanitizeText(id, 64)) : [];
      const settings = db.getSettings();
      const maxBytes = Math.min(SERVER_CONFIG.maxUploadBytes, settings.maxUploadMb * 1024 * 1024);
      const validatedImages: Array<{ mimeType: string; base64Data: string }> = [];

      if (imageIds.length > 0) {
        for (const id of imageIds.slice(0, 2)) {
          const img = db.getInfraImageById(id);
          if (!img) {
            res.status(404).json({ error: `Image "${id}" not found.` });
            return;
          }
          const parsed = parseDataUrlParts(img.dataUrl);
          if (!parsed) {
            res.status(400).json({ error: `Stored image "${id}" has invalid data payload.` });
            return;
          }
          validatedImages.push(parsed);
        }
      } else if (Array.isArray(req.body?.images) && req.body.images.length > 0) {
        for (const item of req.body.images.slice(0, 2)) {
          const check = validateImageDataUrlOrBase64(item?.dataUrl, item?.mimeType, maxBytes);
          if (!check.ok) {
            res.status(400).json({ error: check.error });
            return;
          }
          validatedImages.push({ mimeType: check.image.mimeType, base64Data: check.image.base64Data });
        }
      } else {
        res.status(400).json({ error: 'Provide imageIds or uploaded images to inspect.' });
        return;
      }

      const model = sanitizeText(req.body?.model || settings.defaultModel, 100);
      const prompt = sanitizeText(req.body?.prompt || '', 1500);
      const language = sanitizeText(req.body?.language || settings.preferredLanguage, 10);

      let clientClosed = false;
      req.on('close', () => {
        if (!res.writableEnded) clientClosed = true;
      });

      const inspection = await inspectInfrastructureImages({
        images: validatedImages,
        model,
        prompt,
        language,
      });

      if (clientClosed || res.writableEnded) {
        return;
      }

      let savedAnnotation: AnnotationRecord | null = null;
      if (imageIds[0] && req.body?.saveAnnotation !== false) {
        savedAnnotation = db.createAnnotation({
          imageId: imageIds[0],
          annotatorName: `AI Model (${inspection.model})`,
          source: 'ai_prediction',
          category: inspection.category,
          severity: inspection.severity,
          confidence: inspection.confidence,
          bboxes: inspection.bboxes,
          polygons: inspection.polygons,
          notes: inspection.summary,
          status: 'pending',
          isGroundTruth: false, // Strictly forbidden for AI predictions
        });
      }

      res.json({ inspection, savedAnnotation });
    } catch (err) {
      if (res.writableEnded) return;
      if (err instanceof GeminiApiError) {
        res.status(err.statusCode).json({ error: err.message, code: err.code });
        return;
      }
      res.status(500).json({ error: err instanceof Error ? err.message : 'Infrastructure inspection failed.' });
    }
  });

  // ============================================================================
  // GROUND TRUTH & HUMAN-IN-THE-LOOP ANNOTATION ENGINE
  // ============================================================================

  app.get('/api/annotations', (req, res) => {
    const imageId = sanitizeText(String(req.query.imageId || ''), 64);
    const list = imageId ? db.listAnnotationsForImage(imageId) : db.listAllAnnotations(250);
    res.json({ annotations: list });
  });

  app.get('/api/infra/images/:id/annotations', (req, res) => {
    const id = sanitizeText(req.params.id, 64);
    const image = db.getInfraImageById(id);
    if (!image) {
      res.status(404).json({ error: 'Image not found.' });
      return;
    }
    res.json({
      image,
      annotations: db.listAnnotationsForImage(id),
      reviews: db.listAnnotationReviews(id),
    });
  });

  app.post('/api/annotations', (req, res) => {
    try {
      const imageId = sanitizeText(req.body?.imageId || '', 64);
      const image = db.getInfraImageById(imageId);
      if (!image) {
        res.status(404).json({ error: 'Target image not found.' });
        return;
      }
      const source = req.body?.source === 'ai_prediction' ? 'ai_prediction' : 'human';
      const annotatorName = sanitizeText(req.body?.annotatorName || db.getSettings().displayName || 'Human Inspector', 80);
      const category: InfraCategory = VALID_INFRA_CATEGORIES.has(req.body?.category) ? req.body.category : image.category;
      const severity = Math.max(1, Math.min(5, Math.round(Number(req.body?.severity || 3))));
      const confidence = source === 'human' ? 1.0 : Math.max(0, Math.min(1, Number(req.body?.confidence ?? 0.5)));

      const bboxes: BoundingBox[] = Array.isArray(req.body?.bboxes)
        ? req.body.bboxes.map((b: Partial<BoundingBox>, i: number) => ({
            id: sanitizeText(b.id || `box_${i + 1}`, 40),
            label: VALID_INFRA_CATEGORIES.has(b.label as InfraCategory) ? (b.label as InfraCategory) : category,
            ymin: clamp1000(b.ymin),
            xmin: clamp1000(b.xmin),
            ymax: clamp1000(b.ymax),
            xmax: clamp1000(b.xmax),
            confidence: b.confidence != null ? Number(b.confidence) : undefined,
          }))
        : [];

      const polygons: PolygonAnnotation[] = Array.isArray(req.body?.polygons)
        ? req.body.polygons
            .filter((p: Partial<PolygonAnnotation>) => Array.isArray(p.points) && p.points.length >= 3)
            .map((p: Partial<PolygonAnnotation>, i: number) => ({
              id: sanitizeText(p.id || `poly_${i + 1}`, 40),
              label: VALID_INFRA_CATEGORIES.has(p.label as InfraCategory) ? (p.label as InfraCategory) : category,
              points: p.points!.map((pt) => ({ x: clamp1000(pt.x), y: clamp1000(pt.y) })),
            }))
        : [];

      const notes = sanitizeText(req.body?.notes || '', 800);
      const approveImmediately = source === 'human' && Boolean(req.body?.approveAsGroundTruth);

      const annotation = db.createAnnotation({
        imageId,
        annotatorName,
        source,
        category,
        severity,
        confidence,
        bboxes,
        polygons,
        notes,
        status: approveImmediately ? 'approved' : 'pending',
        isGroundTruth: approveImmediately,
      });

      res.status(201).json({ annotation });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save annotation.' });
    }
  });

  app.post('/api/annotations/:id/review', (req, res) => {
    try {
      const annotationId = sanitizeText(req.params.id, 64);
      const ann = db.getAnnotationById(annotationId);
      if (!ann) {
        res.status(404).json({ error: 'Annotation not found.' });
        return;
      }
      const decisionRaw = req.body?.decision;
      if (!['approved', 'rejected', 'disagreement_flagged'].includes(decisionRaw)) {
        res.status(400).json({ error: 'Decision must be approved, rejected, or disagreement_flagged.' });
        return;
      }
      const reviewerName = sanitizeText(req.body?.reviewerName || db.getSettings().displayName || 'Lead Reviewer', 80);
      const disagreementReason = sanitizeText(req.body?.disagreementReason || '', 500);

      const review = db.createAnnotationReview({
        annotationId,
        imageId: ann.imageId,
        reviewerName,
        decision: decisionRaw,
        disagreementReason,
      });

      res.status(201).json({
        review,
        annotation: db.getAnnotationById(annotationId),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Annotation review failed.' });
    }
  });

  app.get('/api/annotation-reviews', (req, res) => {
    const imageId = sanitizeText(String(req.query.imageId || ''), 64);
    res.json({ reviews: db.listAnnotationReviews(imageId || undefined) });
  });

  // ============================================================================
  // VISUAL TASK FACTORY (TASK FAMILIES A-E)
  // ============================================================================

  app.post('/api/task-factory/generate', (req, res) => {
    const datasetId = sanitizeText(req.body?.datasetId || 'ds_road_pedestrian_infra', 64);
    const imageIds: string[] = Array.isArray(req.body?.imageIds)
      ? req.body.imageIds.map((id: unknown) => sanitizeText(id, 64)).filter(Boolean)
      : [];
    const families = Array.isArray(req.body?.families)
      ? req.body.families.filter((f: string) =>
          ['A_classification', 'B_detection', 'C_severity', 'D_spatial', 'E_comparison'].includes(f),
        )
      : ['A_classification', 'B_detection', 'C_severity', 'D_spatial', 'E_comparison'];
    const variationIndex = Math.max(0, Number(req.body?.variationIndex || 0));

    const allImages = db.listInfraImages({ datasetId });
    const targetImages = imageIds.length > 0 ? allImages.filter((i) => imageIds.includes(i.id)) : allImages;

    if (targetImages.length === 0) {
      res.status(400).json({ error: 'No infrastructure images found for the selected dataset.' });
      return;
    }

    const existingHashes = db.getExistingSpecHashes();
    const createdTasks = [];
    const rejectedReasons: string[] = [];
    let skippedDuplicates = 0;

    // Gather verified images for pairwise E_comparison pairing
    const verifiedPool = allImages
      .map((img) => ({ img, gt: db.getApprovedGroundTruthForImage(img.id) }))
      .filter((item) => Boolean(item.gt));

    for (let idx = 0; idx < targetImages.length; idx++) {
      const img = targetImages[idx];
      const gt = db.getApprovedGroundTruthForImage(img.id);
      const compCandidate = verifiedPool.find((v) => v.img.id !== img.id) || null;

      const out = buildInfraTasksFromImage({
        image: img,
        groundTruthAnnotation: gt,
        comparisonImage: compCandidate?.img || null,
        comparisonAnnotation: compCandidate?.gt || null,
        families,
        variationIndex,
        existingHashes,
      });

      skippedDuplicates += out.skippedDuplicates;
      rejectedReasons.push(...out.rejectedReasons);

      for (const t of out.tasks) {
        const saved = db.insertTask({
          datasetId,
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
          isSample: false,
        });
        createdTasks.push(saved);
      }
    }

    res.status(201).json({
      createdCount: createdTasks.length,
      skippedDuplicates,
      rejectedReasons,
      tasks: createdTasks,
      categoryDescriptions: INFRA_CATEGORY_DESCRIPTIONS,
    });
  });

  // ============================================================================
  // MULTI-MODEL EVALUATION ARENA, ERROR DETECTIVE & REPRODUCIBLE EXPERIMENTS
  // ============================================================================

  app.get('/api/experiments', (_req, res) => {
    res.json({ experiments: db.listExperiments() });
  });

  app.get('/api/experiments/:id', (req, res) => {
    const details = db.getExperimentById(sanitizeText(req.params.id, 64));
    if (!details) {
      res.status(404).json({ error: 'Experiment not found.' });
      return;
    }
    res.json(details);
  });

  async function executeExperimentRun(params: {
    name: string;
    datasetId: string;
    modelId: string;
    promptVersion: string;
    taskFamilies: string[];
    limit: number;
    mode: 'live' | 'deterministic_baseline';
    reproducedFromId?: string;
  }) {
    const dataset = db.listDatasets().find((d) => d.id === params.datasetId);
    if (!dataset) {
      throw new GeminiApiError(`Dataset "${params.datasetId}" not found.`, 404, 'DATASET_NOT_FOUND');
    }

    const { tasks: allVerified } = db.listTasks({
      datasetId: params.datasetId,
      validationStatus: 'verified',
      limit: 200,
    });

    const filtered = allVerified
      .filter((t) => {
        if (params.taskFamilies.length === 0) return true;
        const fam = t.spec.taskFamily || 'parametric';
        return params.taskFamilies.includes(fam) || params.taskFamilies.includes(t.category);
      })
      .slice(0, params.limit);

    if (filtered.length === 0) {
      throw new GeminiApiError('No verified evaluation tasks matched the selected dataset and task families.', 400, 'NO_TASKS');
    }

    const supported = getSupportedModels();
    const modelMeta = supported.find((m) => m.id === params.modelId) || supported[0];

    if (params.mode === 'live' && modelMeta.adapterType === 'gemini' && !isGeminiConfigured()) {
      throw new GeminiApiError(
        'GEMINI_API_KEY is not configured for live model evaluation. Add a key in Settings > Secrets or run the Local Deterministic Baseline mode.',
        400,
        'API_KEY_MISSING',
      );
    }

    const samples: EvalSampleInput[] = [];
    const decisions = [];
    const errorLog: string[] = [];
    const storedResults = [];
    let maxTaskVersion = 1;

    for (const task of filtered) {
      if (task.version > maxTaskVersion) maxTaskVersion = task.version;
      const isInfra = task.category.startsWith('infra_');
      const taskFamily = task.spec.taskFamily || (isInfra ? 'A_classification' : 'parametric');

      let sample: EvalSampleInput;

      if (params.mode === 'deterministic_baseline') {
        const t0 = Date.now();
        if (!isInfra) {
          const solved = solveTaskDeterministically(task.spec);
          sample = {
            taskId: task.id,
            taskFamily,
            category: task.category,
            difficulty: task.difficulty,
            groundTruthCategory: task.groundTruth,
            predictedCategory: solved.answer || '',
            groundTruthText: task.groundTruth,
            predictedText: solved.answer || '',
            confidence: 1.0,
            isValidStructuredOutput: solved.answer !== null,
            apiFailed: false,
            latencyMs: Math.max(1, Date.now() - t0),
          };
        } else {
          // Local deterministic baseline on real-world infra tasks (matches category from stored filename heuristic / fixed prior)
          const srcImg = task.spec.sourceImageId ? db.getInfraImageById(task.spec.sourceImageId) : null;
          const compImg = task.spec.comparisonImageId ? db.getInfraImageById(task.spec.comparisonImageId) : null;
          const fname = (compImg || srcImg)?.filename.toLowerCase() || '';
          let guessCat: InfraCategory = 'surface_deterioration';
          if (fname.includes('pothole')) guessCat = 'potholes';
          else if (fname.includes('crack')) guessCat = 'road_cracks';
          else if (fname.includes('sidewalk')) guessCat = 'damaged_sidewalks';
          else if (fname.includes('ramp')) guessCat = 'blocked_pedestrian_ramps';
          else if (fname.includes('crosswalk')) guessCat = 'faded_road_markings';

          sample = {
            taskId: task.id,
            taskFamily,
            category: task.category,
            difficulty: task.difficulty,
            groundTruthCategory: task.spec.expectedCategory || (taskFamily === 'D_spatial' ? task.groundTruth : null),
            predictedCategory: taskFamily === 'D_spatial' ? 'center region' : guessCat,
            groundTruthSeverity: task.spec.expectedSeverity ?? null,
            predictedSeverity: taskFamily === 'C_severity' ? 4 : null,
            groundTruthBboxes: task.spec.expectedBboxes,
            predictedBboxes:
              taskFamily === 'B_detection'
                ? [{ id: 'base_1', label: guessCat, ymin: 260, xmin: 200, ymax: 820, xmax: 820, confidence: 0.58 }]
                : [],
            groundTruthText: task.groundTruth,
            predictedText: taskFamily === 'D_spatial' ? 'center region' : guessCat,
            confidence: 0.58,
            isValidStructuredOutput: true,
            apiFailed: false,
            latencyMs: Math.max(2, Date.now() - t0),
          };
        }
      } else if (isInfra) {
        const imgs: Array<{ mimeType: string; base64Data: string }> = [];
        if (task.spec.sourceImageId) {
          const src = db.getInfraImageById(task.spec.sourceImageId);
          const parsed = src ? parseDataUrlParts(src.dataUrl) : null;
          if (parsed) imgs.push(parsed);
        }
        if (task.spec.comparisonImageId) {
          const cmp = db.getInfraImageById(task.spec.comparisonImageId);
          const parsed = cmp ? parseDataUrlParts(cmp.dataUrl) : null;
          if (parsed) imgs.push(parsed);
        }
        if (imgs.length === 0) {
          errorLog.push(`Task ${task.id} missing source image binary.`);
          sample = {
            taskId: task.id,
            taskFamily,
            category: task.category,
            difficulty: task.difficulty,
            groundTruthCategory: task.spec.expectedCategory ?? null,
            groundTruthSeverity: task.spec.expectedSeverity ?? null,
            groundTruthBboxes: task.spec.expectedBboxes,
            groundTruthText: task.groundTruth,
            isValidStructuredOutput: false,
            apiFailed: true,
            latencyMs: 0,
          };
        } else {
          const pred = await evaluateInfraTaskWithAdapter({
            images: imgs,
            taskFamily,
            question: task.question,
            options: task.options,
            modelId: modelMeta.id,
            promptVersion: params.promptVersion,
          });
          if (pred.apiFailed) errorLog.push(`Task ${task.id}: ${pred.reasoningBrief}`);
          sample = {
            taskId: task.id,
            taskFamily,
            category: task.category,
            difficulty: task.difficulty,
            groundTruthCategory: task.spec.expectedCategory ?? null,
            predictedCategory: pred.predictedCategory || pred.predictedText,
            groundTruthSeverity: task.spec.expectedSeverity ?? null,
            predictedSeverity: pred.predictedSeverity,
            groundTruthBboxes: task.spec.expectedBboxes,
            predictedBboxes: pred.predictedBboxes,
            groundTruthText: task.groundTruth,
            predictedText: pred.predictedText,
            confidence: pred.confidence,
            isValidStructuredOutput: pred.isValidStructuredOutput,
            apiFailed: pred.apiFailed,
            latencyMs: pred.latencyMs,
          };
        }
      } else {
        const pngBase64 = renderSpecToPngBase64(task.spec);
        const evalRes = await evaluateTaskWithGemini({
          imageBase64Png: pngBase64,
          question: task.question,
          options: task.options,
          model: modelMeta.id,
        });
        const graded = gradeModelAnswer(evalRes.answer, task.groundTruth, task.answerType, task.tolerance, task.category);
        sample = {
          taskId: task.id,
          taskFamily,
          category: task.category,
          difficulty: task.difficulty,
          groundTruthCategory: task.groundTruth,
          predictedCategory: graded.isCorrect ? task.groundTruth : graded.normalizedModelAnswer || evalRes.answer,
          groundTruthText: task.groundTruth,
          predictedText: evalRes.answer,
          confidence: 0.9,
          isValidStructuredOutput: Boolean(evalRes.answer),
          apiFailed: false,
          latencyMs: evalRes.latencyMs,
        };
      }

      const decision = classifyEvaluationError(sample);
      samples.push(sample);
      decisions.push(decision);

      storedResults.push({
        taskId: task.id,
        imageId: task.spec.sourceImageId || null,
        taskFamily,
        category: task.category,
        difficulty: task.difficulty,
        groundTruth: {
          text: task.groundTruth,
          category: task.spec.expectedCategory ?? null,
          severity: task.spec.expectedSeverity ?? null,
          bboxes: task.spec.expectedBboxes ?? [],
          spatialRegion: task.spec.expectedSpatialRegion ?? null,
        },
        prediction: {
          text: sample.predictedText ?? null,
          category: sample.predictedCategory ?? null,
          severity: sample.predictedSeverity ?? null,
          bboxes: sample.predictedBboxes ?? [],
        },
        isCorrect: decision.isCorrect,
        iouScore: decision.iouScore,
        severityError: decision.severityError,
        confidence: sample.confidence ?? null,
        isUncertain: decision.isUncertain,
        errorCategory: decision.errorCategory,
        explanation: decision.explanation,
        latencyMs: sample.latencyMs,
      });
    }

    const metrics = computeExperimentMetrics(samples, decisions);

    const experiment = db.saveExperiment({
      name: params.name,
      datasetId: params.datasetId,
      datasetVersion: dataset.version,
      taskVersion: maxTaskVersion,
      modelProvider: params.mode === 'deterministic_baseline' ? 'Local Baseline' : modelMeta.provider,
      modelId: params.mode === 'deterministic_baseline' ? 'deterministic-baseline' : modelMeta.id,
      promptVersion: params.promptVersion,
      config: {
        mode: params.mode,
        taskFamilies: params.taskFamilies,
        limit: params.limit,
        reproducedFromId: params.reproducedFromId || null,
      },
      metrics: metrics as unknown as Record<string, unknown>,
      status: errorLog.length === filtered.length ? 'failed' : 'completed',
      errorLog,
      results: storedResults,
    });

    return db.getExperimentById(experiment.id)!;
  }

  app.post('/api/experiments/run', aiRateLimiter, async (req, res) => {
    try {
      const name = sanitizeText(req.body?.name || 'Infrastructure Model Evaluation', 120);
      const datasetId = sanitizeText(req.body?.datasetId || 'ds_road_pedestrian_infra', 64);
      const modelId = sanitizeText(req.body?.modelId || getDefaultModelId(), 100);
      const promptVersion = sanitizeText(req.body?.promptVersion || 'v2.0-infra-strict', 40);
      const taskFamilies = Array.isArray(req.body?.taskFamilies)
        ? req.body.taskFamilies.map((f: unknown) => sanitizeText(f, 40)).filter(Boolean)
        : [];
      const limit = Math.min(30, Math.max(1, Number(req.body?.limit || 12)));
      const mode = req.body?.mode === 'deterministic_baseline' ? 'deterministic_baseline' : 'live';

      const out = await executeExperimentRun({
        name,
        datasetId,
        modelId,
        promptVersion,
        taskFamilies,
        limit,
        mode,
      });
      res.status(201).json(out);
    } catch (err) {
      if (err instanceof GeminiApiError) {
        res.status(err.statusCode).json({ error: err.message, code: err.code });
        return;
      }
      res.status(500).json({ error: err instanceof Error ? err.message : 'Experiment run failed.' });
    }
  });

  app.post('/api/experiments/:id/reproduce', aiRateLimiter, async (req, res) => {
    try {
      const id = sanitizeText(req.params.id, 64);
      const existing = db.getExperimentById(id);
      if (!existing) {
        res.status(404).json({ error: 'Source experiment not found.' });
        return;
      }
      const exp = existing.experiment;
      const cfg = exp.config as { mode?: 'live' | 'deterministic_baseline'; taskFamilies?: string[]; limit?: number };
      const out = await executeExperimentRun({
        name: `${exp.name} (Reproduced)`,
        datasetId: exp.datasetId,
        modelId: exp.modelId === 'deterministic-baseline' ? getDefaultModelId() : exp.modelId,
        promptVersion: exp.promptVersion,
        taskFamilies: Array.isArray(cfg.taskFamilies) ? cfg.taskFamilies : [],
        limit: Number(cfg.limit || 12),
        mode: cfg.mode === 'deterministic_baseline' || exp.modelId === 'deterministic-baseline' ? 'deterministic_baseline' : 'live',
        reproducedFromId: exp.id,
      });
      res.status(201).json(out);
    } catch (err) {
      if (err instanceof GeminiApiError) {
        res.status(err.statusCode).json({ error: err.message, code: err.code });
        return;
      }
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to reproduce experiment.' });
    }
  });

  // ============================================================================
  // DATASET INTELLIGENCE & RESEARCH REPORTS (PDF / CSV / JSON)
  // ============================================================================

  app.get('/api/datasets/:id/bias', (req, res) => {
    const datasetId = sanitizeText(req.params.id, 64);
    const images = db.listInfraImages({ datasetId });
    const annsByImg = new Map<string, AnnotationRecord[]>();
    for (const img of images) {
      annsByImg.set(img.id, db.listAnnotationsForImage(img.id));
    }
    const biasReport = analyzeDatasetBiasAndCoverage(datasetId, images, annsByImg);
    res.json({ biasReport });
  });

  app.post('/api/datasets/:id/version', (req, res) => {
    const datasetId = sanitizeText(req.params.id, 64);
    const ds = db.listDatasets().find((d) => d.id === datasetId);
    if (!ds) {
      res.status(404).json({ error: 'Dataset not found.' });
      return;
    }
    const version = db.bumpDatasetVersion(datasetId);
    res.json({ datasetId, version });
  });

  app.get('/api/reports/research', (_req, res) => {
    res.json({ report: buildResearchReportData(db) });
  });

  app.get('/api/reports/export', (req, res) => {
    const format = sanitizeText(String(req.query.format || 'json'), 10).toLowerCase();
    const report = buildResearchReportData(db);

    if (format === 'pdf') {
      const pdfBuf = generateResearchReportPdf(report);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="visualbench_research_report.pdf"');
      res.send(pdfBuf);
      return;
    }

    if (format === 'csv') {
      const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const headers = ['experimentId', 'name', 'model', 'accuracyPct', 'macroF1Pct', 'meanIoU', 'mAP50Pct', 'avgLatencyMs'];
      const lines = [
        headers.join(','),
        ...report.evaluationSummary.latestMetrics.map((m) =>
          [m.experimentId, m.name, m.model, m.accuracy ?? 'N/A', m.f1 ?? 'N/A', m.meanIoU ?? 'N/A', m.mAP50 ?? 'N/A', m.avgLatencyMs]
            .map(esc)
            .join(','),
        ),
      ];
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="visualbench_research_report.csv"');
      res.send(lines.join('\n'));
      return;
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="visualbench_research_report.json"');
    res.json(report);
  });

  // ============================================================================
  // PRESERVED LEGACY ROUTES (VISION LAB, DATASETS, TASKS, VALIDATION, BENCHMARKS, ANALYTICS, ASSISTANT, SETTINGS)
  // ============================================================================

  app.post('/api/vision/analyze', aiRateLimiter, async (req: Request, res: Response) => {
    try {
      const body = req.body as {
        images?: Array<{ dataUrl?: string; mimeType?: string }>;
        mode?: string;
        prompt?: string;
        model?: string;
        language?: string;
      };

      const settings = db.getSettings();
      const maxBytes = Math.min(SERVER_CONFIG.maxUploadBytes, settings.maxUploadMb * 1024 * 1024);

      if (!Array.isArray(body.images) || body.images.length === 0 || body.images.length > 2) {
        res.status(400).json({ error: 'Provide 1 or 2 valid images for analysis.' });
        return;
      }

      const validatedImages = [];
      for (const item of body.images) {
        const check = validateImageDataUrlOrBase64(item?.dataUrl, item?.mimeType, maxBytes);
        if (!check.ok) {
          res.status(400).json({ error: check.error });
          return;
        }
        validatedImages.push(check.image);
      }

      const mode = VALID_MODES.has(body.mode as VisionAnalysisMode)
        ? (body.mode as VisionAnalysisMode)
        : 'image_understanding';
      if (mode === 'image_comparison' && validatedImages.length < 2) {
        res.status(400).json({ error: 'Image Comparison mode requires 2 images.' });
        return;
      }

      const prompt = sanitizeText(body.prompt || '', 1500);
      const model = sanitizeText(body.model || settings.defaultModel, 100);
      const language = sanitizeText(body.language || settings.preferredLanguage, 10);

      let clientClosed = false;
      req.on('close', () => {
        if (!res.writableEnded) clientClosed = true;
      });

      const analysis = await analyzeVisionImages({
        images: validatedImages,
        mode,
        prompt,
        model,
        language,
      });

      if (clientClosed || res.writableEnded) {
        return;
      }

      if (settings.privacySaveHistory) {
        db.saveVisionAnalysis({
          mode: analysis.mode,
          model: analysis.model,
          language: analysis.language,
          prompt: prompt || mode,
          imageCount: validatedImages.length,
          result: analysis,
          latencyMs: analysis.latencyMs,
          isDemo: false,
        });
      }

      res.json({ analysis });
    } catch (err) {
      if (res.writableEnded) return;
      if (err instanceof GeminiApiError) {
        res.status(err.statusCode).json({ error: err.message, code: err.code });
        return;
      }
      const message = err instanceof Error ? err.message : 'Vision analysis failed.';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/vision/history', (_req, res) => {
    res.json({ history: db.listVisionAnalyses(25) });
  });

  app.get('/api/datasets', (_req, res) => {
    res.json({ datasets: db.listDatasets() });
  });

  app.post('/api/datasets', (req, res) => {
    const name = sanitizeText(req.body?.name, 120);
    const description = sanitizeText(req.body?.description || '', 600);
    const domain = sanitizeText(req.body?.domain || 'Road & Pedestrian Infrastructure', 80);
    const language = sanitizeText(req.body?.language || 'en', 10);
    if (name.length < 2) {
      res.status(400).json({ error: 'Dataset name must be at least 2 characters.' });
      return;
    }
    const dataset = db.createDataset({ name, description, domain, language });
    res.status(201).json({ dataset });
  });

  app.post('/api/datasets/import', (req, res) => {
    try {
      const datasetId = sanitizeText(req.body?.datasetId, 64);
      const tasksInput = req.body?.tasks;
      if (!datasetId || !Array.isArray(tasksInput) || tasksInput.length === 0) {
        res.status(400).json({ error: 'Provide target datasetId and a non-empty tasks array.' });
        return;
      }
      if (tasksInput.length > 100) {
        res.status(400).json({ error: 'Maximum 100 tasks per import batch.' });
        return;
      }

      const existingHashes = db.getExistingSpecHashes();
      const imported = [];
      const skippedDuplicates: string[] = [];
      const rejected: Array<{ title: string; reason: string }> = [];

      for (const raw of tasksInput) {
        const title = sanitizeText(raw?.title || 'Imported Task', 120);
        const category = raw?.category as TaskCategory;
        const difficulty = (VALID_DIFFICULTIES.has(raw?.difficulty) ? raw.difficulty : 'medium') as DifficultyLevel;
        const question = sanitizeText(raw?.question, 500);
        const groundTruth = sanitizeText(String(raw?.groundTruth ?? ''), 1200);
        const answerType = (['number', 'string', 'choice', 'bbox_list', 'json'].includes(raw?.answerType)
          ? raw.answerType
          : 'string') as AnswerType;
        const options = Array.isArray(raw?.options) ? raw.options.map((o: unknown) => sanitizeText(o, 120)) : [];
        const spec = raw?.spec as TaskSpec;

        if (!VALID_CATEGORIES.has(category) || !spec) {
          rejected.push({ title, reason: 'Invalid category or missing scene spec.' });
          continue;
        }

        const specHash = computeSpecHash(spec);
        if (existingHashes.has(specHash)) {
          skippedDuplicates.push(title);
          continue;
        }

        const report = validateTask({ question, groundTruth, answerType, options, spec }, existingHashes);
        if (report.status === 'rejected') {
          rejected.push({ title, reason: report.notes });
          continue;
        }

        existingHashes.add(specHash);
        const svg = category.startsWith('infra_') ? '' : renderSpecToSvg(spec);
        const saved = db.insertTask({
          datasetId,
          title,
          category,
          difficulty,
          question,
          groundTruth,
          answerType,
          tolerance: Number(raw?.tolerance || 0),
          options,
          spec,
          svg,
          specHash,
          validationStatus: report.status,
          validationNotes: report.notes,
          isSample: false,
          validationReport: report,
        });
        imported.push(saved);
      }

      res.status(201).json({
        importedCount: imported.length,
        skippedDuplicates,
        rejected,
        tasks: imported,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Dataset import failed.' });
    }
  });

  app.get('/api/datasets/:id/export', (req, res) => {
    const datasetId = sanitizeText(req.params.id, 64);
    const format = sanitizeText(String(req.query.format || 'json'), 10).toLowerCase();
    const { tasks } = db.listTasks({ datasetId, limit: 200 });
    const images = db.listInfraImages({ datasetId }).map((img) => ({
      id: img.id,
      filename: img.filename,
      title: img.title,
      category: img.category,
      split: img.split,
      width: img.width,
      height: img.height,
      qualityStatus: img.qualityStatus,
      blurScore: img.blurScore,
      sha256Hash: img.sha256Hash,
      dhash: img.dhash,
      tags: img.tags,
    }));

    if (format === 'csv') {
      const headers = ['id', 'title', 'category', 'difficulty', 'question', 'groundTruth', 'answerType', 'validationStatus', 'specHash', 'version'];
      const csvEscape = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const lines = [
        headers.join(','),
        ...tasks.map((t) =>
          [t.id, t.title, t.category, t.difficulty, t.question, t.groundTruth, t.answerType, t.validationStatus, t.specHash, t.version]
            .map(csvEscape)
            .join(','),
        ),
      ];
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="visualbench_${datasetId}.csv"`);
      res.send(lines.join('\n'));
      return;
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="visualbench_${datasetId}.json"`);
    res.json({ datasetId, exportedAt: new Date().toISOString(), count: tasks.length, tasks, images });
  });

  app.get('/api/tasks', (req, res) => {
    const result = db.listTasks({
      datasetId: sanitizeText(String(req.query.datasetId || 'all'), 64),
      category: sanitizeText(String(req.query.category || 'all'), 48),
      difficulty: sanitizeText(String(req.query.difficulty || 'all'), 20),
      validationStatus: sanitizeText(String(req.query.validationStatus || 'all'), 20),
      search: sanitizeText(String(req.query.search || ''), 120),
      limit: Number(req.query.limit || 50),
      offset: Number(req.query.offset || 0),
    });
    res.json(result);
  });

  app.post('/api/tasks/generate', (req, res) => {
    const category = req.body?.category as TaskCategory;
    const difficulty = (VALID_DIFFICULTIES.has(req.body?.difficulty) ? req.body.difficulty : 'medium') as DifficultyLevel;
    const count = Math.min(8, Math.max(1, Number(req.body?.count || 1)));
    const datasetId = sanitizeText(req.body?.datasetId || 'ds_core_calibration', 64);
    const saveToDb = req.body?.save !== false;
    const baseSeed = Number.isFinite(Number(req.body?.seed)) ? Number(req.body.seed) : Math.floor(Date.now() % 1_000_000);

    if (!VALID_PARAMETRIC_CATEGORIES.has(category)) {
      res.status(400).json({ error: 'Invalid parametric task category. Use /api/task-factory/generate for infrastructure tasks.' });
      return;
    }

    const existingHashes = db.getExistingSpecHashes();
    const generated = [];
    let skippedDuplicates = 0;

    for (let i = 0; i < count; i++) {
      let attemptSeed = baseSeed + i * 97;
      let taskPayload = generateVisualTask(category, difficulty, attemptSeed, existingHashes);
      let retries = 0;
      while ((taskPayload.validation.isDuplicate || taskPayload.validation.status !== 'verified') && retries < 6) {
        retries++;
        attemptSeed += 131;
        taskPayload = generateVisualTask(category, difficulty, attemptSeed, existingHashes);
      }

      if (taskPayload.validation.isDuplicate) {
        skippedDuplicates++;
        continue;
      }

      existingHashes.add(taskPayload.specHash);
      if (saveToDb) {
        const saved = db.insertTask({
          datasetId,
          title: taskPayload.title,
          category: taskPayload.category,
          difficulty: taskPayload.difficulty,
          question: taskPayload.question,
          groundTruth: taskPayload.groundTruth,
          answerType: taskPayload.answerType,
          tolerance: taskPayload.tolerance,
          options: taskPayload.options,
          spec: taskPayload.spec,
          svg: taskPayload.svg,
          specHash: taskPayload.specHash,
          validationStatus: taskPayload.validation.status,
          validationNotes: taskPayload.validation.notes,
          isSample: false,
          validationReport: taskPayload.validation,
        });
        generated.push({ task: saved, validation: taskPayload.validation });
      } else {
        generated.push({ task: taskPayload, validation: taskPayload.validation });
      }
    }

    res.status(201).json({ generated, skippedDuplicates });
  });

  app.patch('/api/tasks/:id', (req, res) => {
    const id = sanitizeText(req.params.id, 64);
    const title = req.body?.title !== undefined ? sanitizeText(req.body.title, 120) : undefined;
    const question = req.body?.question !== undefined ? sanitizeText(req.body.question, 500) : undefined;
    const groundTruth = req.body?.groundTruth !== undefined ? sanitizeText(req.body.groundTruth, 1200) : undefined;

    const updated = db.updateTaskAndRevalidate(id, { title, question, groundTruth });
    if (!updated) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }
    res.json(updated);
  });

  app.get('/api/tasks/:id/versions', (req, res) => {
    const id = sanitizeText(req.params.id, 64);
    res.json({ versions: db.getTaskVersions(id) });
  });

  app.post('/api/validate', (req, res) => {
    const taskId = sanitizeText(req.body?.taskId || '', 64);
    if (taskId) {
      const task = db.getTaskById(taskId);
      if (!task) {
        res.status(404).json({ error: 'Task not found.' });
        return;
      }
      const hashes = db.getExistingSpecHashes(task.id);
      const report = validateTask(
        {
          question: task.question,
          groundTruth: task.groundTruth,
          answerType: task.answerType,
          options: task.options,
          spec: task.spec,
        },
        hashes,
      );
      db.db
        .prepare('UPDATE tasks SET validation_status = ?, validation_notes = ? WHERE id = ?')
        .run(report.status, report.notes, task.id);
      db.recordValidationLog(task.id, report);
      res.json({ taskId: task.id, report });
      return;
    }

    const spec = req.body?.spec as TaskSpec;
    const question = sanitizeText(req.body?.question || '', 500);
    const groundTruth = sanitizeText(String(req.body?.groundTruth ?? ''), 1200);
    const answerType = (['number', 'string', 'choice', 'bbox_list', 'json'].includes(req.body?.answerType)
      ? req.body.answerType
      : 'string') as AnswerType;
    const options = Array.isArray(req.body?.options) ? req.body.options.map((o: unknown) => sanitizeText(o, 120)) : [];

    if (!spec || !spec.category) {
      res.status(400).json({ error: 'Provide either taskId or a valid spec object.' });
      return;
    }

    const report = validateTask({ question, groundTruth, answerType, options, spec }, db.getExistingSpecHashes());
    res.json({ report });
  });

  app.get('/api/validation-logs', (_req, res) => {
    res.json({ logs: db.listValidationLogs(60) });
  });

  app.get('/api/benchmarks', (_req, res) => {
    res.json({ runs: db.listBenchmarkRuns() });
  });

  app.get('/api/benchmarks/leaderboard', (_req, res) => {
    res.json({
      leaderboard: db.getLeaderboard(),
      models: getSupportedModels(),
      defaultModel: getDefaultModelId(),
    });
  });

  app.get('/api/benchmarks/:id', (req, res) => {
    const details = db.getBenchmarkRunDetails(sanitizeText(req.params.id, 64));
    if (!details) {
      res.status(404).json({ error: 'Benchmark run not found.' });
      return;
    }
    res.json(details);
  });

  app.post('/api/benchmarks/run', aiRateLimiter, async (req, res) => {
    try {
      const name = sanitizeText(req.body?.name || 'Benchmark Evaluation', 120);
      const datasetId = sanitizeText(req.body?.datasetId || 'ds_core_calibration', 64);
      const categoryFilter = sanitizeText(req.body?.categoryFilter || 'all', 48);
      const difficultyFilter = sanitizeText(req.body?.difficultyFilter || 'all', 20);
      const limit = Math.min(20, Math.max(1, Number(req.body?.limit || 8)));
      const requestedModel = sanitizeText(req.body?.model || getDefaultModelId(), 100);
      const useDeterministicDemo = req.body?.mode === 'deterministic_demo';

      const { tasks } = db.listTasks({
        datasetId,
        category: categoryFilter,
        difficulty: difficultyFilter,
        validationStatus: 'verified',
        limit,
      });

      if (tasks.length === 0) {
        res.status(400).json({ error: 'No verified tasks matched the selected dataset and filters.' });
        return;
      }

      if (!useDeterministicDemo && !isGeminiConfigured()) {
        res.status(400).json({
          error: 'GEMINI_API_KEY is not configured for live model benchmarking. Add a key in Settings > Secrets or run the clearly labeled Deterministic Baseline Demonstration.',
          code: 'API_KEY_MISSING',
        });
        return;
      }

      const results = [];
      let correctCount = 0;
      let totalLatency = 0;

      for (const task of tasks) {
        let modelAnswer = '';
        let latencyMs = 0;
        let modelReason = '';

        if (useDeterministicDemo) {
          const t0 = Date.now();
          const solved = solveTaskDeterministically(task.spec);
          modelAnswer = solved.answer ?? '';
          latencyMs = Math.max(1, Date.now() - t0);
          modelReason = 'Computed by local deterministic baseline demonstration solver.';
        } else {
          const pngBase64 = renderSpecToPngBase64(task.spec);
          const evalRes = await evaluateTaskWithGemini({
            imageBase64Png: pngBase64,
            question: task.question,
            options: task.options,
            model: requestedModel,
          });
          modelAnswer = evalRes.answer;
          latencyMs = evalRes.latencyMs;
          modelReason = evalRes.reasoningBrief;
        }

        const graded = gradeModelAnswer(
          modelAnswer,
          task.groundTruth,
          task.answerType,
          task.tolerance,
          task.category,
        );

        if (graded.isCorrect) correctCount++;
        totalLatency += latencyMs;

        results.push({
          taskId: task.id,
          category: task.category,
          difficulty: task.difficulty,
          modelAnswer,
          normalizedModelAnswer: graded.normalizedModelAnswer,
          groundTruth: task.groundTruth,
          isCorrect: graded.isCorrect,
          errorType: graded.errorType,
          explanation: `${graded.explanation}${modelReason ? ` Model note: ${modelReason}` : ''}`,
          latencyMs,
          verifiedBy: 'independent_deterministic_verifier',
        });
      }

      const accuracy = Number(((correctCount / tasks.length) * 100).toFixed(1));
      const avgLatencyMs = Math.round(totalLatency / tasks.length);

      const categoryStats: Record<string, { total: number; correct: number }> = {};
      for (const r of results) {
        if (!categoryStats[r.category]) categoryStats[r.category] = { total: 0, correct: 0 };
        categoryStats[r.category].total++;
        if (r.isCorrect) categoryStats[r.category].correct++;
      }

      const run = db.saveBenchmarkRun({
        name: useDeterministicDemo ? `${name} (Local Demo Baseline)` : name,
        datasetId,
        model: useDeterministicDemo ? 'deterministic-baseline-demo' : requestedModel,
        categoryFilter,
        difficultyFilter,
        totalTasks: tasks.length,
        correctCount,
        accuracy,
        avgLatencyMs,
        isDemo: useDeterministicDemo,
        summary: { categoryStats },
        results,
      });

      res.status(201).json({ run, results });
    } catch (err) {
      if (err instanceof GeminiApiError) {
        res.status(err.statusCode).json({ error: err.message, code: err.code });
        return;
      }
      res.status(500).json({ error: err instanceof Error ? err.message : 'Benchmark execution failed.' });
    }
  });

  app.get('/api/analytics', (_req, res) => {
    res.json(db.getAnalyticsSummary());
  });

  app.get('/api/analytics/report', (req, res) => {
    const format = sanitizeText(String(req.query.format || 'json'), 10).toLowerCase();
    const summary = db.getAnalyticsSummary();
    const runs = db.listBenchmarkRuns();

    if (format === 'csv') {
      const headers = ['runId', 'name', 'model', 'datasetId', 'totalTasks', 'correctCount', 'accuracyPct', 'avgLatencyMs', 'isDemo', 'createdAt'];
      const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const lines = [
        headers.join(','),
        ...runs.map((r) =>
          [r.id, r.name, r.model, r.datasetId, r.totalTasks, r.correctCount, r.accuracy, r.avgLatencyMs, r.isDemo, r.createdAt]
            .map(esc)
            .join(','),
        ),
      ];
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="visualbench_analytics_report.csv"');
      res.send(lines.join('\n'));
      return;
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="visualbench_analytics_report.json"');
    res.json({ generatedAt: new Date().toISOString(), summary, runs });
  });

  app.get('/api/assistant/notes', (_req, res) => {
    res.json({ notes: db.listResearchNotes(20) });
  });

  app.post('/api/assistant/ask', aiRateLimiter, async (req, res) => {
    try {
      const prompt = sanitizeText(req.body?.prompt || '', 1500);
      const runId = sanitizeText(req.body?.runId || '', 64);
      const experimentId = sanitizeText(req.body?.experimentId || '', 64);
      const settings = db.getSettings();
      const model = sanitizeText(req.body?.model || settings.defaultModel, 100);
      const language = sanitizeText(req.body?.language || settings.preferredLanguage, 10);

      if (prompt.length < 3) {
        res.status(400).json({ error: 'Please enter a research question (at least 3 characters).' });
        return;
      }

      const analytics = db.getAnalyticsSummary();
      const runDetails = runId ? db.getBenchmarkRunDetails(runId) : null;
      const expDetails = experimentId ? db.getExperimentById(experimentId) : null;
      const recentExperiments = db.listExperiments().slice(0, 6);

      const contextSummary = JSON.stringify(
        {
          databaseCounts: analytics.counts,
          validationBreakdown: analytics.validationBreakdown,
          measuredAccuracyByCategory: analytics.accuracyByCategory,
          errorDistribution: analytics.errorDistribution,
          recentRuns: analytics.accuracyTrend.slice(-5),
          recentExperiments: recentExperiments.map((e) => ({
            id: e.id,
            name: e.name,
            modelId: e.modelId,
            datasetVersion: e.datasetVersion,
            promptVersion: e.promptVersion,
            metrics: e.metrics,
          })),
          focusedRun: runDetails
            ? {
                run: runDetails.run,
                sampleFailures: runDetails.results.filter((r) => !r.isCorrect).slice(0, 8),
              }
            : null,
          focusedExperiment: expDetails
            ? {
                experiment: expDetails.experiment,
                sampleFailures: expDetails.results.filter((r) => !r.isCorrect).slice(0, 8),
              }
            : null,
        },
        null,
        2,
      );

      const aiRes = await askResearchAssistant({
        prompt,
        contextSummary,
        model,
        language,
      });

      const savedNote = settings.privacySaveHistory
        ? db.saveResearchNote({
            runId: experimentId || runId || null,
            model: aiRes.model,
            prompt,
            responseText: aiRes.responseText,
          })
        : {
            id: 'ephemeral',
            runId: experimentId || runId || null,
            model: aiRes.model,
            prompt,
            responseText: aiRes.responseText,
            isAiGenerated: true,
            createdAt: new Date().toISOString(),
          };

      res.json({ note: savedNote, latencyMs: aiRes.latencyMs });
    } catch (err) {
      if (err instanceof GeminiApiError) {
        res.status(err.statusCode).json({ error: err.message, code: err.code });
        return;
      }
      res.status(500).json({ error: err instanceof Error ? err.message : 'Research assistant request failed.' });
    }
  });

  app.get('/api/settings', (_req, res) => {
    res.json({ settings: db.getSettings() });
  });

  app.patch('/api/settings', (req, res) => {
    const patch: Record<string, unknown> = {};
    if (req.body?.displayName !== undefined) patch.displayName = sanitizeText(req.body.displayName, 80);
    if (req.body?.role !== undefined) patch.role = sanitizeText(req.body.role, 80);
    if (req.body?.preferredLanguage !== undefined) patch.preferredLanguage = sanitizeText(req.body.preferredLanguage, 10);
    if (req.body?.defaultModel !== undefined) patch.defaultModel = sanitizeText(req.body.defaultModel, 80);
    if (req.body?.privacySaveHistory !== undefined) patch.privacySaveHistory = Boolean(req.body.privacySaveHistory);
    if (req.body?.maxUploadMb !== undefined) {
      patch.maxUploadMb = Math.min(5, Math.max(1, Number(req.body.maxUploadMb || 5)));
    }
    const settings = db.updateSettings(patch);
    res.json({ settings });
  });

  app.post('/api/privacy/clear-history', (_req, res) => {
    db.clearUserHistory();
    res.json({ cleared: true });
  });

  return { app, db };
}
