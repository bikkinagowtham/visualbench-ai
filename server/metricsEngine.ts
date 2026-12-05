import type { BoundingBox } from './types.ts';

export interface EvalSampleInput {
  taskId: string;
  taskFamily: string;
  category: string;
  difficulty: string;
  groundTruthCategory?: string | null;
  predictedCategory?: string | null;
  groundTruthSeverity?: number | null;
  predictedSeverity?: number | null;
  groundTruthBboxes?: BoundingBox[];
  predictedBboxes?: BoundingBox[];
  groundTruthText?: string | null;
  predictedText?: string | null;
  confidence?: number | null;
  isValidStructuredOutput: boolean;
  apiFailed: boolean;
  latencyMs: number;
}

export interface ConfusionMatrixResult {
  labels: string[];
  matrix: number[][];
}

export interface DetectionMetricsResult {
  meanIoU: number;
  precisionAt50: number;
  recallAt50: number;
  f1At50: number;
  mAP50: number;
  evaluatedImages: number;
}

export interface ClassificationMetricsResult {
  accuracy: number;
  macroPrecision: number;
  macroRecall: number;
  macroF1: number;
  evaluatedSamples: number;
  confusionMatrix: ConfusionMatrixResult;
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
  classification: ClassificationMetricsResult | null;
  detection: DetectionMetricsResult | null;
  severityMae: number | null;
  categoryBreakdown: Array<{ category: string; total: number; correct: number; accuracy: number }>;
  difficultyBreakdown: Array<{ difficulty: string; total: number; correct: number; accuracy: number }>;
  errorDistribution: Array<{ errorCategory: string; count: number }>;
  methodologyNotes: Record<string, string>;
}

export interface ErrorDetectiveDecision {
  isCorrect: boolean;
  iouScore: number | null;
  severityError: number | null;
  isUncertain: boolean;
  errorCategory:
    | 'verified_match'
    | 'false_positive'
    | 'false_negative'
    | 'incorrect_classification'
    | 'localization_error'
    | 'missed_defect'
    | 'incorrect_severity'
    | 'invalid_structured_output'
    | 'low_confidence_prediction';
  explanation: string;
}

export function computeBoxIoU(a: BoundingBox, b: BoundingBox): number {
  const interYMin = Math.max(a.ymin, b.ymin);
  const interXMin = Math.max(a.xmin, b.xmin);
  const interYMax = Math.min(a.ymax, b.ymax);
  const interXMax = Math.min(a.xmax, b.xmax);

  const interH = Math.max(0, interYMax - interYMin);
  const interW = Math.max(0, interXMax - interXMin);
  const interArea = interH * interW;
  if (interArea <= 0) return 0;

  const areaA = Math.max(0, a.ymax - a.ymin) * Math.max(0, a.xmax - a.xmin);
  const areaB = Math.max(0, b.ymax - b.ymin) * Math.max(0, b.xmax - b.xmin);
  const union = areaA + areaB - interArea;
  if (union <= 0) return 0;
  return Number((interArea / union).toFixed(4));
}

export function matchBoxesGreedy(
  gtBoxes: BoundingBox[],
  predBoxes: BoundingBox[],
  iouThreshold = 0.5,
): { tp: number; fp: number; fn: number; matchedIoUs: number[]; bestMeanIoU: number } {
  if (gtBoxes.length === 0 && predBoxes.length === 0) {
    return { tp: 0, fp: 0, fn: 0, matchedIoUs: [], bestMeanIoU: 1 };
  }
  if (gtBoxes.length === 0) {
    return { tp: 0, fp: predBoxes.length, fn: 0, matchedIoUs: [], bestMeanIoU: 0 };
  }
  if (predBoxes.length === 0) {
    return { tp: 0, fp: 0, fn: gtBoxes.length, matchedIoUs: [], bestMeanIoU: 0 };
  }

  const sortedPreds = [...predBoxes].sort((a, b) => (b.confidence ?? 0.5) - (a.confidence ?? 0.5));
  const usedGt = new Set<number>();
  const matchedIoUs: number[] = [];
  const allBestIoUs: number[] = [];
  let tp = 0;
  let fp = 0;

  for (const pred of sortedPreds) {
    let bestIdx = -1;
    let bestIoU = 0;
    for (let i = 0; i < gtBoxes.length; i++) {
      if (usedGt.has(i)) continue;
      const iou = computeBoxIoU(pred, gtBoxes[i]);
      if (iou > bestIoU) {
        bestIoU = iou;
        bestIdx = i;
      }
    }
    allBestIoUs.push(bestIoU);
    if (bestIdx !== -1 && bestIoU >= iouThreshold) {
      usedGt.add(bestIdx);
      tp++;
      matchedIoUs.push(bestIoU);
    } else {
      fp++;
    }
  }

  const fn = gtBoxes.length - usedGt.size;
  const bestMeanIoU =
    allBestIoUs.length > 0 ? Number((allBestIoUs.reduce((s, v) => s + v, 0) / allBestIoUs.length).toFixed(4)) : 0;

  return { tp, fp, fn, matchedIoUs, bestMeanIoU };
}

export function classifyEvaluationError(
  sample: EvalSampleInput,
  uncertaintyThreshold = 0.6,
): ErrorDetectiveDecision {
  const conf = sample.confidence ?? null;
  const isUncertain = conf !== null && conf < uncertaintyThreshold;

  if (sample.apiFailed || !sample.isValidStructuredOutput) {
    return {
      isCorrect: false,
      iouScore: null,
      severityError: null,
      isUncertain: true,
      errorCategory: 'invalid_structured_output',
      explanation: sample.apiFailed
        ? 'Provider API call failed or timed out before returning a valid prediction.'
        : 'Model output failed structured schema validation or omitted required prediction fields.',
    };
  }

  // Detection evaluation
  if (sample.taskFamily === 'B_detection' && sample.groundTruthBboxes) {
    const gtBoxes = sample.groundTruthBboxes;
    const predBoxes = sample.predictedBboxes || [];
    const match = matchBoxesGreedy(gtBoxes, predBoxes, 0.5);

    if (gtBoxes.length > 0 && predBoxes.length === 0) {
      return {
        isCorrect: false,
        iouScore: 0,
        severityError: null,
        isUncertain,
        errorCategory: 'missed_defect',
        explanation: `Ground truth contains ${gtBoxes.length} defect box(es), but the model returned 0 detections.`,
      };
    }
    if (gtBoxes.length === 0 && predBoxes.length > 0) {
      return {
        isCorrect: false,
        iouScore: 0,
        severityError: null,
        isUncertain,
        errorCategory: 'false_positive',
        explanation: `Ground truth contains 0 defects, but the model predicted ${predBoxes.length} bounding box(es).`,
      };
    }
    if (match.fn > 0 && match.tp === 0) {
      return {
        isCorrect: false,
        iouScore: match.bestMeanIoU,
        severityError: null,
        isUncertain,
        errorCategory: 'localization_error',
        explanation: `Predicted ${predBoxes.length} box(es), but mean IoU (${match.bestMeanIoU}) fell below the 0.50 match threshold.`,
      };
    }
    if (match.fn > 0) {
      return {
        isCorrect: false,
        iouScore: match.bestMeanIoU,
        severityError: null,
        isUncertain,
        errorCategory: 'false_negative',
        explanation: `Matched ${match.tp}/${gtBoxes.length} defect boxes at IoU >= 0.50; missed ${match.fn} verified defect region(s).`,
      };
    }
    if (match.fp > 0) {
      return {
        isCorrect: false,
        iouScore: match.bestMeanIoU,
        severityError: null,
        isUncertain,
        errorCategory: 'false_positive',
        explanation: `Matched all ${match.tp} ground-truth defects but produced ${match.fp} unmatched false-positive box(es).`,
      };
    }
    if (isUncertain) {
      return {
        isCorrect: true,
        iouScore: match.bestMeanIoU,
        severityError: null,
        isUncertain: true,
        errorCategory: 'low_confidence_prediction',
        explanation: `Localization matched (mean IoU ${match.bestMeanIoU}), flagged uncertain because confidence (${conf?.toFixed(2)}) < ${uncertaintyThreshold}.`,
      };
    }
    return {
      isCorrect: true,
      iouScore: match.bestMeanIoU,
      severityError: null,
      isUncertain: false,
      errorCategory: 'verified_match',
      explanation: `Matched ${match.tp}/${gtBoxes.length} ground-truth bounding boxes with mean IoU ${match.bestMeanIoU}.`,
    };
  }

  // Severity evaluation
  if (sample.taskFamily === 'C_severity' && sample.groundTruthSeverity != null) {
    const predSev = sample.predictedSeverity;
    if (predSev == null || !Number.isFinite(predSev)) {
      return {
        isCorrect: false,
        iouScore: null,
        severityError: null,
        isUncertain: true,
        errorCategory: 'invalid_structured_output',
        explanation: 'Model did not supply a numeric severity rating (1-5).',
      };
    }
    const delta = Math.abs(predSev - sample.groundTruthSeverity);
    if (delta > 0) {
      return {
        isCorrect: false,
        iouScore: null,
        severityError: delta,
        isUncertain,
        errorCategory: 'incorrect_severity',
        explanation: `Predicted severity ${predSev}/5 differs from human-verified severity ${sample.groundTruthSeverity}/5 (absolute error ${delta}).`,
      };
    }
    return {
      isCorrect: true,
      iouScore: null,
      severityError: 0,
      isUncertain,
      errorCategory: isUncertain ? 'low_confidence_prediction' : 'verified_match',
      explanation: `Exact severity match (${predSev}/5).`,
    };
  }

  // Classification or Spatial / Comparison canonical evaluation
  if (sample.groundTruthCategory) {
    const gt = sample.groundTruthCategory.trim().toLowerCase();
    const pred = (sample.predictedCategory || '').trim().toLowerCase();
    if (!pred) {
      return {
        isCorrect: false,
        iouScore: null,
        severityError: null,
        isUncertain: true,
        errorCategory: 'false_negative',
        explanation: `No predicted category returned for verified ground truth "${gt}".`,
      };
    }
    if (pred !== gt) {
      return {
        isCorrect: false,
        iouScore: null,
        severityError: null,
        isUncertain,
        errorCategory: 'incorrect_classification',
        explanation: `Predicted category "${pred}" instead of human-verified "${gt}".`,
      };
    }
    if (isUncertain) {
      return {
        isCorrect: true,
        iouScore: null,
        severityError: null,
        isUncertain: true,
        errorCategory: 'low_confidence_prediction',
        explanation: `Correct category "${gt}", flagged uncertain (confidence ${conf?.toFixed(2)} < ${uncertaintyThreshold}).`,
      };
    }
    return {
      isCorrect: true,
      iouScore: null,
      severityError: null,
      isUncertain: false,
      errorCategory: 'verified_match',
      explanation: `Exact category match "${gt}" (confidence ${(conf ?? 1).toFixed(2)}).`,
    };
  }

  // Generic text/spatial match
  const gtText = (sample.groundTruthText || '').trim().toLowerCase();
  const predText = (sample.predictedText || '').trim().toLowerCase();
  const exact = Boolean(gtText && predText && (predText === gtText || predText.includes(gtText)));
  return {
    isCorrect: exact,
    iouScore: null,
    severityError: null,
    isUncertain,
    errorCategory: exact ? (isUncertain ? 'low_confidence_prediction' : 'verified_match') : 'incorrect_classification',
    explanation: exact
      ? `Prediction matched verified reference "${sample.groundTruthText}".`
      : `Predicted "${sample.predictedText || 'empty'}" vs verified reference "${sample.groundTruthText || 'missing'}".`,
  };
}

export function computeExperimentMetrics(
  samples: EvalSampleInput[],
  decisions: ErrorDetectiveDecision[],
): ExperimentMetricsSummary {
  const totalTasks = samples.length;
  const completedTasks = samples.filter((s) => !s.apiFailed && s.isValidStructuredOutput).length;
  const invalidCount = samples.filter((s) => !s.isValidStructuredOutput).length;
  const apiFailCount = samples.filter((s) => s.apiFailed).length;
  const uncertainCount = decisions.filter((d) => d.isUncertain).length;

  const latencies = samples.map((s) => s.latencyMs).sort((a, b) => a - b);
  const avgLatencyMs = totalTasks > 0 ? Math.round(latencies.reduce((s, v) => s + v, 0) / totalTasks) : 0;
  const p95LatencyMs = totalTasks > 0 ? latencies[Math.min(totalTasks - 1, Math.floor(totalTasks * 0.95))] : 0;

  // Classification metrics (only if groundTruthCategory exists)
  const clsSamples = samples.filter((s) => Boolean(s.groundTruthCategory));
  let classification: ClassificationMetricsResult | null = null;
  if (clsSamples.length > 0) {
    const labelSet = new Set<string>();
    for (const s of clsSamples) {
      if (s.groundTruthCategory) labelSet.add(s.groundTruthCategory);
      if (s.predictedCategory) labelSet.add(s.predictedCategory);
    }
    const labels = Array.from(labelSet).sort();
    const labelIndex = new Map(labels.map((l, idx) => [l, idx]));
    const matrix = Array.from({ length: labels.length }, () => Array(labels.length).fill(0) as number[]);

    let correct = 0;
    for (const s of clsSamples) {
      const gt = s.groundTruthCategory!;
      const pred = s.predictedCategory || '';
      const r = labelIndex.get(gt)!;
      const c = labelIndex.get(pred);
      if (c !== undefined) {
        matrix[r][c]++;
      }
      if (pred === gt) correct++;
    }

    let precisionSum = 0;
    let recallSum = 0;
    let f1Sum = 0;
    const gtLabelsPresent = labels.filter((l) => clsSamples.some((s) => s.groundTruthCategory === l));

    for (const lbl of gtLabelsPresent) {
      const idx = labelIndex.get(lbl)!;
      const tp = matrix[idx][idx];
      let fp = 0;
      let fn = 0;
      for (let r = 0; r < labels.length; r++) {
        if (r !== idx) fp += matrix[r][idx];
      }
      for (let c = 0; c < labels.length; c++) {
        if (c !== idx) fn += matrix[idx][c];
      }
      const prec = tp + fp > 0 ? tp / (tp + fp) : 0;
      const rec = tp + fn > 0 ? tp / (tp + fn) : 0;
      const f1 = prec + rec > 0 ? (2 * prec * rec) / (prec + rec) : 0;
      precisionSum += prec;
      recallSum += rec;
      f1Sum += f1;
    }

    const denom = Math.max(1, gtLabelsPresent.length);
    classification = {
      accuracy: Number(((correct / clsSamples.length) * 100).toFixed(1)),
      macroPrecision: Number(((precisionSum / denom) * 100).toFixed(1)),
      macroRecall: Number(((recallSum / denom) * 100).toFixed(1)),
      macroF1: Number(((f1Sum / denom) * 100).toFixed(1)),
      evaluatedSamples: clsSamples.length,
      confusionMatrix: { labels, matrix },
    };
  }

  // Object Detection metrics (only if groundTruthBboxes exist on detection tasks)
  const detSamples = samples.filter((s) => s.taskFamily === 'B_detection' && Array.isArray(s.groundTruthBboxes));
  let detection: DetectionMetricsResult | null = null;
  if (detSamples.length > 0) {
    let totalTp = 0;
    let totalFp = 0;
    let totalFn = 0;
    const sampleIoUs: number[] = [];
    const perClassApInputs = new Map<string, Array<{ conf: number; tp: boolean }>>();
    const perClassGtCounts = new Map<string, number>();

    for (const s of detSamples) {
      const gtBoxes = s.groundTruthBboxes || [];
      const predBoxes = s.predictedBboxes || [];
      const m = matchBoxesGreedy(gtBoxes, predBoxes, 0.5);
      totalTp += m.tp;
      totalFp += m.fp;
      totalFn += m.fn;
      sampleIoUs.push(m.bestMeanIoU);

      for (const gb of gtBoxes) {
        perClassGtCounts.set(gb.label, (perClassGtCounts.get(gb.label) || 0) + 1);
      }
      const usedGt = new Set<number>();
      for (const pb of [...predBoxes].sort((a, b) => (b.confidence ?? 0.5) - (a.confidence ?? 0.5))) {
        let bestIdx = -1;
        let bestIoU = 0;
        for (let i = 0; i < gtBoxes.length; i++) {
          if (usedGt.has(i)) continue;
          const iou = computeBoxIoU(pb, gtBoxes[i]);
          if (iou > bestIoU) {
            bestIoU = iou;
            bestIdx = i;
          }
        }
        const matched = bestIdx !== -1 && bestIoU >= 0.5 && gtBoxes[bestIdx].label === pb.label;
        if (matched) usedGt.add(bestIdx);
        const list = perClassApInputs.get(pb.label) || [];
        list.push({ conf: pb.confidence ?? 0.5, tp: matched });
        perClassApInputs.set(pb.label, list);
      }
    }

    const precisionAt50 = totalTp + totalFp > 0 ? Number(((totalTp / (totalTp + totalFp)) * 100).toFixed(1)) : 0;
    const recallAt50 = totalTp + totalFn > 0 ? Number(((totalTp / (totalTp + totalFn)) * 100).toFixed(1)) : 0;
    const f1At50 =
      precisionAt50 + recallAt50 > 0
        ? Number(((2 * precisionAt50 * recallAt50) / (precisionAt50 + recallAt50)).toFixed(1))
        : 0;
    const meanIoU = Number((sampleIoUs.reduce((s, v) => s + v, 0) / detSamples.length).toFixed(3));

    // Compute per-class AP@0.5 (11-point / interpolated precision-recall area)
    const apValues: number[] = [];
    for (const [cls, gtTotal] of perClassGtCounts.entries()) {
      if (gtTotal === 0) continue;
      const preds = (perClassApInputs.get(cls) || []).sort((a, b) => b.conf - a.conf);
      let cumTp = 0;
      let cumFp = 0;
      const prPoints: Array<{ r: number; p: number }> = [];
      for (const p of preds) {
        if (p.tp) cumTp++;
        else cumFp++;
        prPoints.push({ r: cumTp / gtTotal, p: cumTp / (cumTp + cumFp) });
      }
      let ap = 0;
      for (let t = 0; t <= 10; t++) {
        const rThresh = t / 10;
        const maxP = prPoints.filter((pt) => pt.r >= rThresh).reduce((mx, pt) => Math.max(mx, pt.p), 0);
        ap += maxP / 11;
      }
      apValues.push(ap);
    }
    const mAP50 = apValues.length > 0 ? Number(((apValues.reduce((s, v) => s + v, 0) / apValues.length) * 100).toFixed(1)) : 0;

    detection = {
      meanIoU,
      precisionAt50,
      recallAt50,
      f1At50,
      mAP50,
      evaluatedImages: detSamples.length,
    };
  }

  // Severity MAE
  const sevErrors = decisions.map((d) => d.severityError).filter((v): v is number => v !== null);
  const severityMae = sevErrors.length > 0 ? Number((sevErrors.reduce((s, v) => s + v, 0) / sevErrors.length).toFixed(2)) : null;

  // Breakdowns
  const catMap = new Map<string, { total: number; correct: number }>();
  const diffMap = new Map<string, { total: number; correct: number }>();
  const errMap = new Map<string, number>();

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const d = decisions[i];
    const cEntry = catMap.get(s.category) || { total: 0, correct: 0 };
    cEntry.total++;
    if (d.isCorrect) cEntry.correct++;
    catMap.set(s.category, cEntry);

    const dEntry = diffMap.get(s.difficulty) || { total: 0, correct: 0 };
    dEntry.total++;
    if (d.isCorrect) dEntry.correct++;
    diffMap.set(s.difficulty, dEntry);

    if (d.errorCategory !== 'verified_match') {
      errMap.set(d.errorCategory, (errMap.get(d.errorCategory) || 0) + 1);
    }
  }

  return {
    totalTasks,
    completedTasks,
    taskCompletionRate: totalTasks > 0 ? Number(((completedTasks / totalTasks) * 100).toFixed(1)) : 0,
    invalidResponseRate: totalTasks > 0 ? Number(((invalidCount / totalTasks) * 100).toFixed(1)) : 0,
    uncertaintyRate: totalTasks > 0 ? Number(((uncertainCount / totalTasks) * 100).toFixed(1)) : 0,
    apiFailureRate: totalTasks > 0 ? Number(((apiFailCount / totalTasks) * 100).toFixed(1)) : 0,
    avgLatencyMs,
    p95LatencyMs,
    classification,
    detection,
    severityMae,
    categoryBreakdown: Array.from(catMap.entries()).map(([category, v]) => ({
      category,
      total: v.total,
      correct: v.correct,
      accuracy: Number(((v.correct / v.total) * 100).toFixed(1)),
    })),
    difficultyBreakdown: Array.from(diffMap.entries()).map(([difficulty, v]) => ({
      difficulty,
      total: v.total,
      correct: v.correct,
      accuracy: Number(((v.correct / v.total) * 100).toFixed(1)),
    })),
    errorDistribution: Array.from(errMap.entries()).map(([errorCategory, count]) => ({ errorCategory, count })),
    methodologyNotes: {
      classification: 'Accuracy = TP+TN / N; Macro Precision, Recall & F1 averaged equally across ground-truth classes present.',
      detection: 'IoU = IntersectionArea / UnionArea on normalized [0..1000] coordinates; TP threshold IoU >= 0.50; mAP@0.5 via 11-point interpolated PR curve.',
      uncertainty: 'Predictions with model confidence < 0.60 or schema omissions are flagged as uncertain.',
      groundTruthRule: 'Metrics are strictly omitted (null) whenever human-verified annotations are absent for that metric family.',
    },
  };
}
