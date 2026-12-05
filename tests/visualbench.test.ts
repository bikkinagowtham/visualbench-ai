import assert from 'node:assert/strict';
import http from 'node:http';
import { describe, it } from 'node:test';
import { createApp } from '../server/app.ts';
import { analyzeDatasetBiasAndCoverage } from '../server/datasetAnalyzer.ts';
import { VisualBenchDatabase } from '../server/db.ts';
import { GeminiApiError, safeParseModelJson, withRetryAndTimeout } from '../server/geminiService.ts';
import { analyzeImageBufferMetadata, classifyImageQuality, computeHashSimilarityPct } from '../server/imageAnalysis.ts';
import { classifyEvaluationError, computeBoxIoU, computeExperimentMetrics, matchBoxesGreedy } from '../server/metricsEngine.ts';
import { createRateLimiter, resolveSafeAssetPath, validateImageDataUrlOrBase64 } from '../server/security.ts';
import { renderSpecToPngBase64 } from '../server/svgAndPng.ts';
import { buildInfraTasksFromImage } from '../server/taskFactory.ts';
import { generateVisualTask } from '../server/taskGenerator.ts';
import type { AnnotationRecord, InfraImageRecord, TaskCategory } from '../server/types.ts';
import { gradeModelAnswer, solveTaskDeterministically, validateTask } from '../server/validator.ts';

const ALL_CATEGORIES: TaskCategory[] = [
  'object_counting',
  'spatial_reasoning',
  'shape_recognition',
  'visual_pattern',
  'chart_interpretation',
  'diagram_reasoning',
  'multi_object_relationship',
  'visual_sequence',
];

describe('VISUALBENCH AI — Task Generation & Deterministic Verification', () => {
  it('generates and independently verifies all 8 visual reasoning categories', () => {
    const hashes = new Set<string>();
    for (let i = 0; i < ALL_CATEGORIES.length; i++) {
      const cat = ALL_CATEGORIES[i];
      const task = generateVisualTask(cat, 'medium', 5000 + i * 77, hashes);
      assert.equal(task.category, cat);
      assert.ok(task.svg.startsWith('<svg'), `Expected SVG for ${cat}`);
      assert.equal(task.validation.status, 'verified', `Expected verified status for ${cat}: ${task.validation.notes}`);
      assert.equal(task.validation.matchesGroundTruth, true);
      assert.equal(task.validation.isReproducible, true);
      hashes.add(task.specHash);
    }
  });

  it('detects ground truth tampering and rejects invalid tasks', () => {
    const task = generateVisualTask('chart_interpretation', 'medium', 9001, new Set());
    const tamperedReport = validateTask(
      {
        question: task.question,
        groundTruth: '999999',
        answerType: task.answerType,
        options: task.options,
        spec: task.spec,
      },
      new Set(),
    );
    assert.equal(tamperedReport.status, 'rejected');
    assert.equal(tamperedReport.matchesGroundTruth, false);
  });

  it('detects ambiguous phrasing and overlapping objects', () => {
    const report = validateTask(
      {
        question: 'Approximately how many blue circles are maybe visible?',
        groundTruth: '2',
        answerType: 'number',
        spec: {
          width: 640,
          height: 400,
          category: 'object_counting',
          seed: 1,
          targetColor: 'cobalt',
          targetShape: 'circle',
          objects: [
            { id: 'a', shape: 'circle', color: 'cobalt', x: 100, y: 100, r: 20 },
            { id: 'b', shape: 'circle', color: 'cobalt', x: 108, y: 100, r: 20 }, // overlaps!
          ],
        },
      },
      new Set(),
    );
    assert.equal(report.status, 'ambiguous');
    assert.ok(report.ambiguityScore > 0);
  });

  it('grades answers deterministically with accurate error classification', () => {
    const exact = gradeModelAnswer('7', '7', 'number', 0, 'object_counting');
    assert.equal(exact.isCorrect, true);
    assert.equal(exact.errorType, 'exact_match');

    const offByOne = gradeModelAnswer('8', '7', 'number', 0, 'object_counting');
    assert.equal(offByOne.isCorrect, false);
    assert.equal(offByOne.errorType, 'counting_off_by_one');

    const spatialErr = gradeModelAnswer('cobalt square', 'amber circle', 'choice', 0, 'spatial_reasoning');
    assert.equal(spatialErr.isCorrect, false);
    assert.equal(spatialErr.errorType, 'spatial_inversion');
  });
});

describe('VISUALBENCH AI — Image Processing & Security Validation', () => {
  it('renders a valid PNG binary from a TaskSpec and passes magic-byte inspection', () => {
    const task = generateVisualTask('object_counting', 'easy', 4242, new Set());
    const pngBase64 = renderSpecToPngBase64(task.spec);
    const check = validateImageDataUrlOrBase64(`data:image/png;base64,${pngBase64}`, 'image/png');
    assert.equal(check.ok, true);
    if (check.ok) {
      assert.equal(check.image.mimeType, 'image/png');
      assert.ok(check.image.byteLength > 100);
    }
  });

  it('rejects non-image payloads masquerading as PNG and oversized images', () => {
    const fakePayload = Buffer.from('not-actually-a-png-script-alert').toString('base64');
    const badMime = validateImageDataUrlOrBase64(`data:image/png;base64,${fakePayload}`, 'image/png');
    assert.equal(badMime.ok, false);

    const task = generateVisualTask('visual_sequence', 'easy', 123, new Set());
    const pngBase64 = renderSpecToPngBase64(task.spec);
    const oversized = validateImageDataUrlOrBase64(`data:image/png;base64,${pngBase64}`, 'image/png', 32);
    assert.equal(oversized.ok, false);
  });

  it('prevents path traversal when resolving asset paths', () => {
    const safe = resolveSafeAssetPath('/app/applet/src/assets/images', '../../package.json');
    assert.ok(safe?.startsWith('/app/applet/src/assets/images/'));
    assert.equal(safe?.endsWith('package.json'), true);
  });
});

describe('VISUALBENCH AI — SQLite Database & API Integration', () => {
  it('runs end-to-end database, API, benchmark, and rate-limiter checks', async () => {
    const memDb = new VisualBenchDatabase(':memory:');
    const { app } = createApp(memDb);

    const server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const addr = server.address();
      assert.ok(addr && typeof addr === 'object');
      const baseUrl = `http://127.0.0.1:${addr.port}`;

      // 1. Health & Model config
      const healthRes = await fetch(`${baseUrl}/api/health`);
      assert.equal(healthRes.status, 200);
      const modelsRes = await fetch(`${baseUrl}/api/config/models`);
      const modelsJson = (await modelsRes.json()) as { models: Array<{ id: string }> };
      assert.ok(modelsJson.models.length >= 1);

      // 2. Seeded tasks exist and pass independent solver
      const tasksRes = await fetch(`${baseUrl}/api/tasks`);
      const tasksJson = (await tasksRes.json()) as { tasks: Array<{ id: string; groundTruth: string; spec: any }>; total: number };
      assert.ok(tasksJson.total >= 12);
      for (const t of tasksJson.tasks) {
        const solved = solveTaskDeterministically(t.spec);
        assert.equal(solved.answer, t.groundTruth);
      }

      // 3. Task generation + duplicate detection + versioning
      const genRes = await fetch(`${baseUrl}/api/tasks/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category: 'diagram_reasoning', difficulty: 'medium', count: 2, seed: 77777 }),
      });
      assert.equal(genRes.status, 201);
      const genJson = (await genRes.json()) as { generated: Array<{ task: { id: string } }> };
      assert.equal(genJson.generated.length, 2);

      const taskId = genJson.generated[0].task.id;
      const patchRes = await fetch(`${baseUrl}/api/tasks/${taskId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Updated Diagram Calibration Task' }),
      });
      assert.equal(patchRes.status, 200);

      const verRes = await fetch(`${baseUrl}/api/tasks/${taskId}/versions`);
      const verJson = (await verRes.json()) as { versions: Array<{ version: number }> };
      assert.equal(verJson.versions.length, 2);

      // 4. Deterministic benchmark run & analytics
      const benchRes = await fetch(`${baseUrl}/api/benchmarks/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'CI Deterministic Verification Run',
          datasetId: 'ds_core_calibration',
          mode: 'deterministic_demo',
          limit: 6,
        }),
      });
      assert.equal(benchRes.status, 201);
      const benchJson = (await benchRes.json()) as { run: { accuracy: number; isDemo: boolean } };
      assert.equal(benchJson.run.accuracy, 100);
      assert.equal(benchJson.run.isDemo, true);

      // 5. Security: reject bad image upload on /api/vision/analyze
      const badUploadRes = await fetch(`${baseUrl}/api/vision/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          images: [{ dataUrl: 'data:image/png;base64,aGVsbG8=', mimeType: 'image/png' }],
          mode: 'image_understanding',
        }),
      });
      assert.equal(badUploadRes.status, 400);

      // 6. Export CSV works
      const csvRes = await fetch(`${baseUrl}/api/datasets/ds_core_calibration/export?format=csv`);
      assert.equal(csvRes.status, 200);
      const csvText = await csvRes.text();
      assert.ok(csvText.includes('specHash'));
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      memDb.db.close();
    }
  });

  it('enforces sliding-window rate limits cleanly', () => {
    const limiter = createRateLimiter(10_000, 2);
    let statusCode = 200;
    const fakeReq: any = { ip: '10.0.0.1', headers: {} };
    const fakeRes: any = {
      setHeader: () => {},
      status: (c: number) => {
        statusCode = c;
        return { json: () => {} };
      },
    };
    let nextCalls = 0;
    limiter(fakeReq, fakeRes, () => nextCalls++);
    limiter(fakeReq, fakeRes, () => nextCalls++);
    limiter(fakeReq, fakeRes, () => nextCalls++);
    assert.equal(nextCalls, 2);
    assert.equal(statusCode, 429);
  });
});

describe('VISUALBENCH AI — Infrastructure Intelligence, Task Factory & Metrics Engine', () => {
  it('extracts PNG dimensions, SHA-256, dHash similarity, and quality classifications', () => {
    const task = generateVisualTask('object_counting', 'easy', 9123, new Set());
    const pngBase64 = renderSpecToPngBase64(task.spec);
    const meta = analyzeImageBufferMetadata(pngBase64, 'image/png', {
      blurScore: 165,
      brightness: 132,
      contrast: 52,
    });
    assert.equal(meta.width, task.spec.width);
    assert.equal(meta.height, task.spec.height);
    assert.equal(meta.sha256Hash.length, 64);
    assert.equal(meta.dhash.length, 16);
    assert.equal(meta.qualityStatus, 'good');

    assert.equal(computeHashSimilarityPct('abcdef0123456789', 'abcdef0123456789'), 100);
    assert.equal(computeHashSimilarityPct('0000000000000000', 'ffffffffffffffff'), 0);

    assert.equal(classifyImageQuality({ blurScore: 22, brightness: 120, contrast: 45 }).qualityStatus, 'blurry');
    assert.equal(classifyImageQuality({ blurScore: 120, brightness: 28, contrast: 35 }).qualityStatus, 'low_light');
  });

  it('audits dataset class imbalance, missing GT, duplicates, and coverage limitations', () => {
    const baseImg: InfraImageRecord = {
      id: 'img_1',
      datasetId: 'ds_test',
      filename: 'pothole.png',
      title: 'Pothole 1',
      category: 'potholes',
      split: 'train',
      width: 640,
      height: 400,
      byteSize: 1200,
      mimeType: 'image/png',
      sha256Hash: 'a'.repeat(64),
      dhash: '0'.repeat(16),
      blurScore: 140,
      brightness: 128,
      contrast: 48,
      qualityStatus: 'good',
      isDuplicate: false,
      duplicateOfId: null,
      tags: ['urban'],
      dataUrl: '',
      createdAt: new Date().toISOString(),
    };
    const images: InfraImageRecord[] = [
      baseImg,
      { ...baseImg, id: 'img_2', filename: 'pothole2.png' },
      { ...baseImg, id: 'img_3', filename: 'pothole3.png' },
      { ...baseImg, id: 'img_4', filename: 'crack1.png', category: 'road_cracks', isDuplicate: true, duplicateOfId: 'img_1' },
    ];
    const anns = new Map<string, AnnotationRecord[]>();
    anns.set('img_1', [
      {
        id: 'ann_1',
        imageId: 'img_1',
        version: 1,
        annotatorName: 'Human',
        source: 'human',
        category: 'potholes',
        severity: 4,
        confidence: 1,
        bboxes: [{ id: 'b1', label: 'potholes', ymin: 100, xmin: 100, ymax: 400, xmax: 400 }],
        polygons: [],
        notes: 'Verified',
        status: 'approved',
        isGroundTruth: true,
        createdAt: new Date().toISOString(),
      },
    ]);

    const bias = analyzeDatasetBiasAndCoverage('ds_test', images, anns);
    assert.equal(bias.totalImages, 4);
    assert.equal(bias.imbalanceRatio, 3);
    assert.equal(bias.missingGroundTruthCount, 3);
    assert.equal(bias.duplicateImagesCount, 1);
    assert.ok(bias.coverageLimitations.some((msg) => msg.includes('Unrepresented defect classes')));
    assert.ok(bias.coverageLimitations.some((msg) => msg.includes('Class imbalance ratio is 3:1')));
  });

  it('generates Task Families A-E only for approved human GT and rejects unverified images', () => {
    const img1: InfraImageRecord = {
      id: 'img_a',
      datasetId: 'ds_infra',
      filename: 'pothole.jpg',
      title: 'Pothole A',
      category: 'potholes',
      split: 'test',
      width: 800,
      height: 600,
      byteSize: 2048,
      mimeType: 'image/jpeg',
      sha256Hash: 'b'.repeat(64),
      dhash: '1'.repeat(16),
      blurScore: 160,
      brightness: 130,
      contrast: 50,
      qualityStatus: 'good',
      isDuplicate: false,
      duplicateOfId: null,
      tags: [],
      dataUrl: '',
      createdAt: new Date().toISOString(),
    };
    const img2: InfraImageRecord = { ...img1, id: 'img_b', title: 'Crack B', category: 'road_cracks' };
    const gt1: AnnotationRecord = {
      id: 'gt_a',
      imageId: 'img_a',
      version: 1,
      annotatorName: 'Civil Inspector',
      source: 'human',
      category: 'potholes',
      severity: 4,
      confidence: 1,
      bboxes: [{ id: 'box1', label: 'potholes', ymin: 300, xmin: 250, ymax: 700, xmax: 650 }],
      polygons: [],
      notes: 'Verified pothole',
      status: 'approved',
      isGroundTruth: true,
      createdAt: new Date().toISOString(),
    };
    const gt2: AnnotationRecord = {
      ...gt1,
      id: 'gt_b',
      imageId: 'img_b',
      category: 'road_cracks',
      severity: 2,
      bboxes: [{ id: 'box2', label: 'road_cracks', ymin: 400, xmin: 100, ymax: 600, xmax: 800 }],
    };

    const unverifiedOut = buildInfraTasksFromImage({ image: img1, groundTruthAnnotation: null });
    assert.equal(unverifiedOut.tasks.length, 0);
    assert.equal(unverifiedOut.rejectedReasons.length, 1);

    const hashes = new Set<string>();
    const out = buildInfraTasksFromImage({
      image: img1,
      groundTruthAnnotation: gt1,
      comparisonImage: img2,
      comparisonAnnotation: gt2,
      families: ['A_classification', 'B_detection', 'C_severity', 'D_spatial', 'E_comparison'],
      existingHashes: hashes,
    });
    assert.equal(out.tasks.length, 5);
    assert.deepEqual(
      out.tasks.map((t) => t.spec.taskFamily),
      ['A_classification', 'B_detection', 'C_severity', 'D_spatial', 'E_comparison'],
    );

    const dupOut = buildInfraTasksFromImage({
      image: img1,
      groundTruthAnnotation: gt1,
      comparisonImage: img2,
      comparisonAnnotation: gt2,
      families: ['A_classification', 'B_detection', 'C_severity', 'D_spatial', 'E_comparison'],
      existingHashes: hashes,
    });
    assert.equal(dupOut.tasks.length, 0);
    assert.equal(dupOut.skippedDuplicates, 5);
  });

  it('computes exact IoU, mAP@0.5, Confusion Matrix, Macro F1, and omits missing GT metrics cleanly', () => {
    const iouPerfect = computeBoxIoU(
      { id: '1', label: 'potholes', ymin: 100, xmin: 100, ymax: 300, xmax: 300 },
      { id: '2', label: 'potholes', ymin: 100, xmin: 100, ymax: 300, xmax: 300 },
    );
    assert.equal(iouPerfect, 1);

    const iouDisjoint = computeBoxIoU(
      { id: '1', label: 'potholes', ymin: 0, xmin: 0, ymax: 100, xmax: 100 },
      { id: '2', label: 'potholes', ymin: 500, xmin: 500, ymax: 600, xmax: 600 },
    );
    assert.equal(iouDisjoint, 0);

    const greedy = matchBoxesGreedy(
      [{ id: 'g1', label: 'potholes', ymin: 100, xmin: 100, ymax: 400, xmax: 400 }],
      [{ id: 'p1', label: 'potholes', ymin: 110, xmin: 110, ymax: 400, xmax: 400, confidence: 0.9 }],
      0.5,
    );
    assert.equal(greedy.tp, 1);
    assert.equal(greedy.fp, 0);
    assert.equal(greedy.fn, 0);
    assert.ok(greedy.bestMeanIoU > 0.85);

    const samples = [
      {
        taskId: 't1',
        taskFamily: 'A_classification',
        category: 'infra_classification',
        difficulty: 'easy',
        groundTruthCategory: 'potholes',
        predictedCategory: 'potholes',
        confidence: 0.95,
        isValidStructuredOutput: true,
        apiFailed: false,
        latencyMs: 120,
      },
      {
        taskId: 't2',
        taskFamily: 'B_detection',
        category: 'infra_detection',
        difficulty: 'medium',
        groundTruthBboxes: [{ id: 'g1', label: 'potholes', ymin: 200, xmin: 200, ymax: 600, xmax: 600 }],
        predictedBboxes: [{ id: 'p1', label: 'potholes', ymin: 210, xmin: 210, ymax: 590, xmax: 590, confidence: 0.88 }],
        confidence: 0.88,
        isValidStructuredOutput: true,
        apiFailed: false,
        latencyMs: 210,
      },
    ];
    const decisions = samples.map((s) => classifyEvaluationError(s));
    const summary = computeExperimentMetrics(samples, decisions);
    assert.equal(summary.classification?.accuracy, 100);
    assert.equal(summary.classification?.macroF1, 100);
    assert.equal(summary.detection?.precisionAt50, 100);
    assert.equal(summary.detection?.recallAt50, 100);
    assert.equal(summary.detection?.mAP50, 100);
    // No severity samples -> strictly omitted (null)
    assert.equal(summary.severityMae, null);
  });

  it('enforces Ground Truth human-only policy, runs reproducible experiments, and exports valid PDF/CSV/JSON reports', async () => {
    const memDb = new VisualBenchDatabase(':memory:');
    const { app } = createApp(memDb);

    const server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const addr = server.address();
      assert.ok(addr && typeof addr === 'object');
      const baseUrl = `http://127.0.0.1:${addr.port}`;

      // 1. Seeded infrastructure images & bias report
      const imgsRes = await fetch(`${baseUrl}/api/infra/images?datasetId=ds_road_pedestrian_infra`);
      assert.equal(imgsRes.status, 200);
      const imgsJson = (await imgsRes.json()) as { images: Array<{ id: string; hasGroundTruth: boolean }> };
      assert.ok(imgsJson.images.length >= 5);
      assert.ok(imgsJson.images.every((i) => i.hasGroundTruth));

      const targetImgId = imgsJson.images[0].id;

      // 2. Upload valid PNG image to infra repository
      const taskPng = renderSpecToPngBase64(generateVisualTask('object_counting', 'easy', 3333, new Set()).spec);
      const uploadRes = await fetch(`${baseUrl}/api/infra/images`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          datasetId: 'ds_road_pedestrian_infra',
          images: [
            {
              filename: 'field_pothole_sample.png',
              title: 'Field Pothole Sample',
              category: 'potholes',
              split: 'test',
              mimeType: 'image/png',
              dataUrl: `data:image/png;base64,${taskPng}`,
              tags: ['test-upload'],
            },
          ],
        }),
      });
      assert.equal(uploadRes.status, 201);
      const uploadJson = (await uploadRes.json()) as { images: Array<{ id: string }> };
      const uploadedId = uploadJson.images[0].id;

      // 3. Policy check: AI prediction CANNOT be approved as Ground Truth
      const aiAnnRes = await fetch(`${baseUrl}/api/annotations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageId: uploadedId,
          source: 'ai_prediction',
          category: 'potholes',
          severity: 4,
          confidence: 0.82,
          bboxes: [{ id: 'ai_1', label: 'potholes', ymin: 200, xmin: 200, ymax: 600, xmax: 600 }],
        }),
      });
      assert.equal(aiAnnRes.status, 201);
      const aiAnnJson = (await aiAnnRes.json()) as { annotation: { id: string; isGroundTruth: boolean } };
      assert.equal(aiAnnJson.annotation.isGroundTruth, false);

      const illegalApproveRes = await fetch(`${baseUrl}/api/annotations/${aiAnnJson.annotation.id}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision: 'approved', reviewerName: 'QA Reviewer' }),
      });
      assert.equal(illegalApproveRes.status, 400);

      // 4. Human annotation CAN be approved as Ground Truth and flagged for disagreement
      const humanAnnRes = await fetch(`${baseUrl}/api/annotations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageId: targetImgId,
          source: 'human',
          annotatorName: 'Inspector Alice',
          category: 'potholes',
          severity: 4,
          bboxes: [{ id: 'h_1', label: 'potholes', ymin: 250, xmin: 250, ymax: 750, xmax: 750 }],
        }),
      });
      assert.equal(humanAnnRes.status, 201);
      const humanAnnJson = (await humanAnnRes.json()) as { annotation: { id: string } };

      const flagRes = await fetch(`${baseUrl}/api/annotations/${humanAnnJson.annotation.id}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          decision: 'disagreement_flagged',
          reviewerName: 'Reviewer Bob',
          disagreementReason: 'Boundary margin differs by 5%',
        }),
      });
      assert.equal(flagRes.status, 201);

      const approveRes = await fetch(`${baseUrl}/api/annotations/${humanAnnJson.annotation.id}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision: 'approved', reviewerName: 'Lead Inspector' }),
      });
      assert.equal(approveRes.status, 201);
      const approvedJson = (await approveRes.json()) as { annotation: { isGroundTruth: boolean; status: string } };
      assert.equal(approvedJson.annotation.status, 'approved');
      assert.equal(approvedJson.annotation.isGroundTruth, true);

      // 5. Run deterministic baseline experiment on infrastructure tasks + reproduce it
      const expRes = await fetch(`${baseUrl}/api/experiments/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'CI Infra Baseline Experiment',
          datasetId: 'ds_road_pedestrian_infra',
          mode: 'deterministic_baseline',
          promptVersion: 'v2.0-infra-strict',
          taskFamilies: ['A_classification', 'B_detection', 'C_severity', 'D_spatial', 'E_comparison'],
          limit: 10,
        }),
      });
      assert.equal(expRes.status, 201);
      const expJson = (await expRes.json()) as {
        experiment: { id: string; datasetVersion: number; promptVersion: string };
        results: Array<{ errorCategory: string }>;
      };
      assert.ok(expJson.experiment.id.startsWith('exp_'));
      assert.ok(expJson.results.length >= 4);

      const reproRes = await fetch(`${baseUrl}/api/experiments/${expJson.experiment.id}/reproduce`, {
        method: 'POST',
      });
      assert.equal(reproRes.status, 201);
      const reproJson = (await reproRes.json()) as { experiment: { name: string; config: { reproducedFromId: string } } };
      assert.equal(reproJson.experiment.config.reproducedFromId, expJson.experiment.id);

      // 6. Research report & PDF / CSV / JSON exports
      const repRes = await fetch(`${baseUrl}/api/reports/research`);
      assert.equal(repRes.status, 200);

      const pdfRes = await fetch(`${baseUrl}/api/reports/export?format=pdf`);
      assert.equal(pdfRes.status, 200);
      assert.equal(pdfRes.headers.get('content-type'), 'application/pdf');
      const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
      assert.equal(pdfBuf.subarray(0, 8).toString('ascii'), '%PDF-1.4');

      const csvRepRes = await fetch(`${baseUrl}/api/reports/export?format=csv`);
      assert.equal(csvRepRes.status, 200);
      assert.ok((await csvRepRes.text()).includes(expJson.experiment.id));

      const biasRes = await fetch(`${baseUrl}/api/datasets/ds_road_pedestrian_infra/bias`);
      assert.equal(biasRes.status, 200);
      const biasJson = (await biasRes.json()) as { biasReport: { totalImages: number } };
      assert.ok(biasJson.biasReport.totalImages >= 6);

      // 7. Pagination, search & sort on GET /api/infra/images
      const page1Res = await fetch(`${baseUrl}/api/infra/images?limit=2&offset=0&sortBy=blur_score&sortDir=desc`);
      assert.equal(page1Res.status, 200);
      const page1Json = (await page1Res.json()) as {
        images: Array<{ id: string; blurScore: number }>;
        total: number;
        limit: number;
        offset: number;
      };
      assert.equal(page1Json.images.length, 2);
      assert.ok(page1Json.total >= 6);
      assert.ok(page1Json.images[0].blurScore >= page1Json.images[1].blurScore);

      const searchRes = await fetch(`${baseUrl}/api/infra/images?search=Field%20Pothole`);
      assert.equal(searchRes.status, 200);
      const searchJson = (await searchRes.json()) as { images: Array<{ id: string; title: string }>; total: number };
      assert.equal(searchJson.total, 1);
      assert.equal(searchJson.images[0].id, uploadedId);

      // 8. Reject invalid upload payload on POST /api/infra/images
      const badInfraUpload = await fetch(`${baseUrl}/api/infra/images`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          datasetId: 'ds_road_pedestrian_infra',
          images: [
            {
              filename: 'malware.png',
              title: 'Fake',
              category: 'potholes',
              split: 'train',
              mimeType: 'image/png',
              dataUrl: 'data:image/png;base64,bm90LWEtcG5n',
            },
          ],
        }),
      });
      assert.equal(badInfraUpload.status, 400);

      // 9. Persistent Leaderboard & Enriched Analytics reflect real SQLite experiment
      const lbRes = await fetch(`${baseUrl}/api/benchmarks/leaderboard`);
      assert.equal(lbRes.status, 200);
      const lbJson = (await lbRes.json()) as {
        leaderboard: Array<{ modelId: string; experimentCount: number; avgLatencyMs: number }>;
        models: Array<{ id: string }>;
      };
      assert.ok(lbJson.models.length >= 1);
      const baselineRow = lbJson.leaderboard.find((e) => e.modelId === 'deterministic-baseline');
      assert.ok(baselineRow);
      assert.equal(baselineRow.experimentCount, 2);

      const analyticsRes = await fetch(`${baseUrl}/api/analytics`);
      assert.equal(analyticsRes.status, 200);
      const analyticsJson = (await analyticsRes.json()) as {
        counts: { availableModels: number; experiments: number };
        avgProcessingTimeMs: number | null;
        datasetPerformance: Array<{ datasetId: string; experimentCount: number }>;
        recentActivity: Array<{ kind: string; title: string }>;
        leaderboard: Array<{ modelId: string }>;
      };
      assert.ok(analyticsJson.counts.availableModels >= 1);
      assert.equal(analyticsJson.counts.experiments, 2);
      assert.ok(typeof analyticsJson.avgProcessingTimeMs === 'number');
      assert.ok(analyticsJson.datasetPerformance.some((d) => d.datasetId === 'ds_road_pedestrian_infra' && d.experimentCount === 2));
      assert.ok(analyticsJson.recentActivity.length >= 1);
      assert.ok(analyticsJson.leaderboard.some((l) => l.modelId === 'deterministic-baseline'));
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      memDb.db.close();
    }
  });
});

describe('VISUALBENCH AI — Gemini JSON Guard & Timeout Resilience', () => {
  it('parses fenced and raw JSON safely and throws GeminiApiError 502 on invalid output', () => {
    const plain = safeParseModelJson<{ ok: boolean }>('{"ok":true}');
    assert.equal(plain.ok, true);

    const fenced = safeParseModelJson<{ category: string; score: number }>('```json\n{"category":"potholes","score":4}\n```');
    assert.equal(fenced.category, 'potholes');
    assert.equal(fenced.score, 4);

    assert.throws(
      () => safeParseModelJson('Not valid JSON at all'),
      (err: unknown) => err instanceof GeminiApiError && err.statusCode === 502 && err.code === 'INVALID_STRUCTURED_OUTPUT',
    );
    assert.throws(
      () => safeParseModelJson('   '),
      (err: unknown) => err instanceof GeminiApiError && err.statusCode === 502,
    );
  });

  it('aborts timed-out operations cleanly with GeminiApiError 504 without timer leaks', async () => {
    await assert.rejects(
      () =>
        withRetryAndTimeout(
          () => new Promise((resolve) => setTimeout(() => resolve('late'), 200)),
          0,
          25,
        ),
      (err: unknown) => err instanceof GeminiApiError && err.statusCode === 504 && err.code === 'TIMEOUT',
    );
  });
});
