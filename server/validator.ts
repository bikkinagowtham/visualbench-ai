import { createHash } from 'node:crypto';
import type { AnswerType, ShapeKind, TaskCategory, TaskSpec, ValidationStatus } from './types.ts';

export interface ValidationCheck {
  name: string;
  passed: boolean;
  detail: string;
}

export interface ValidationReport {
  status: ValidationStatus;
  computedAnswer: string | null;
  matchesGroundTruth: boolean;
  ambiguityScore: number; // 0.0 (unambiguous) to 1.0 (ambiguous)
  isDuplicate: boolean;
  isReproducible: boolean;
  checks: ValidationCheck[];
  notes: string;
}

export interface GradingResult {
  isCorrect: boolean;
  normalizedModelAnswer: string;
  normalizedGroundTruth: string;
  errorType: string;
  explanation: string;
}

const SHAPE_VERTICES: Record<ShapeKind, number> = {
  circle: 0,
  triangle: 3,
  square: 4,
  diamond: 4,
  pentagon: 5,
  hexagon: 6,
};

export function computeSpecHash(spec: TaskSpec): string {
  const canonical = JSON.stringify(spec, Object.keys(spec).sort());
  return createHash('sha256').update(canonical).digest('hex').slice(0, 24);
}

/**
 * Pure deterministic solver that computes ground-truth answers directly from geometric/mathematical specs.
 * Never invokes any LLM or relies on the task's stored groundTruth string.
 */
export function solveTaskDeterministically(spec: TaskSpec): {
  answer: string | null;
  ambiguityIssues: string[];
} {
  const ambiguityIssues: string[] = [];

  switch (spec.category) {
    case 'object_counting': {
      const objects = spec.objects || [];
      if (objects.length === 0) {
        return { answer: null, ambiguityIssues: ['Scene contains zero objects.'] };
      }
      // Check overlaps
      for (let i = 0; i < objects.length; i++) {
        for (let j = i + 1; j < objects.length; j++) {
          const dist = Math.hypot(objects[i].x - objects[j].x, objects[i].y - objects[j].y);
          if (dist < objects[i].r + objects[j].r + 4) {
            ambiguityIssues.push(`Objects ${objects[i].id} and ${objects[j].id} overlap or touch.`);
          }
        }
      }
      const count = objects.filter((o) => {
        const matchShape = !spec.targetShape || spec.targetShape === 'all' || o.shape === spec.targetShape;
        const matchColor = !spec.targetColor || spec.targetColor === 'all' || o.color === spec.targetColor;
        return matchShape && matchColor;
      }).length;
      return { answer: String(count), ambiguityIssues };
    }

    case 'spatial_reasoning': {
      const objects = spec.objects || [];
      const query = spec.spatialQuery;
      if (!query || objects.length < 2) {
        return { answer: null, ambiguityIssues: ['Spatial task requires at least 2 objects and a spatial query.'] };
      }

      // Ensure clear horizontal/vertical separation
      for (let i = 0; i < objects.length; i++) {
        for (let j = i + 1; j < objects.length; j++) {
          const dist = Math.hypot(objects[i].x - objects[j].x, objects[i].y - objects[j].y);
          if (dist < objects[i].r + objects[j].r + 8) {
            ambiguityIssues.push(`Spatial objects ${objects[i].id} and ${objects[j].id} are too close.`);
          }
        }
      }

      if (query.type === 'furthest_right') {
        const sorted = [...objects].sort((a, b) => b.x - a.x);
        if (sorted.length > 1 && Math.abs(sorted[0].x - sorted[1].x) < 15) {
          ambiguityIssues.push('Tie or near-tie in rightmost x-coordinate.');
        }
        return { answer: `${sorted[0].color} ${sorted[0].shape}`, ambiguityIssues };
      }

      if (query.type === 'topmost') {
        const sorted = [...objects].sort((a, b) => a.y - b.y);
        if (sorted.length > 1 && Math.abs(sorted[0].y - sorted[1].y) < 15) {
          ambiguityIssues.push('Tie or near-tie in topmost y-coordinate.');
        }
        return { answer: `${sorted[0].color} ${sorted[0].shape}`, ambiguityIssues };
      }

      const anchors = objects.filter(
        (o) =>
          (!query.anchorColor || o.color === query.anchorColor) &&
          (!query.anchorShape || o.shape === query.anchorShape),
      );
      if (anchors.length !== 1) {
        ambiguityIssues.push(`Anchor reference matched ${anchors.length} objects instead of exactly 1.`);
        return { answer: null, ambiguityIssues };
      }
      const anchor = anchors[0];
      const matches = objects.filter((o) => {
        if (o.id === anchor.id) return false;
        if (query.type === 'right_of') return o.x > anchor.x + 12;
        if (query.type === 'left_of') return o.x < anchor.x - 12;
        if (query.type === 'above') return o.y < anchor.y - 12;
        if (query.type === 'below') return o.y > anchor.y + 12;
        return false;
      });
      return { answer: String(matches.length), ambiguityIssues };
    }

    case 'shape_recognition': {
      const objects = spec.objects || [];
      const query = spec.shapeQuery;
      if (!query || objects.length === 0) {
        return { answer: null, ambiguityIssues: ['Missing shape objects or shape query.'] };
      }
      if (query.type === 'total_vertices') {
        const total = objects.reduce((acc, o) => acc + SHAPE_VERTICES[o.shape], 0);
        return { answer: String(total), ambiguityIssues };
      }
      if (query.type === 'count_polygons_over_4_sides') {
        const count = objects.filter((o) => SHAPE_VERTICES[o.shape] > 4).length;
        return { answer: String(count), ambiguityIssues };
      }
      const counts = new Map<ShapeKind, number>();
      for (const o of objects) {
        counts.set(o.shape, (counts.get(o.shape) || 0) + 1);
      }
      const ranked = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
      if (ranked.length > 1 && ranked[0][1] === ranked[1][1]) {
        ambiguityIssues.push('Multiple shapes tie for dominant count.');
      }
      return { answer: ranked[0]?.[0] || null, ambiguityIssues };
    }

    case 'visual_pattern': {
      const p = spec.pattern;
      if (!p || p.cells.length !== p.rows * p.cols) {
        return { answer: null, ambiguityIssues: ['Pattern grid is incomplete.'] };
      }
      const missingCells = p.cells.filter((c) => c.missing);
      if (missingCells.length !== 1) {
        ambiguityIssues.push(`Pattern must have exactly 1 missing cell, found ${missingCells.length}.`);
        return { answer: null, ambiguityIssues };
      }
      const target = missingCells[0];
      if (p.rule === 'row_color_col_shape') {
        const rowNeighbor = p.cells.find((c) => c.row === target.row && !c.missing);
        const colNeighbor = p.cells.find((c) => c.col === target.col && !c.missing);
        if (!rowNeighbor || !colNeighbor) {
          ambiguityIssues.push('Insufficient neighbors to uniquely deduce pattern.');
          return { answer: null, ambiguityIssues };
        }
        return { answer: `${rowNeighbor.color} ${colNeighbor.shape}`, ambiguityIssues };
      }
      // latin_square_shape_color: each row contains every shape and color once
      const rowCells = p.cells.filter((c) => c.row === target.row && !c.missing);
      const allShapes = Array.from(new Set(p.cells.filter((c) => !c.missing).map((c) => c.shape)));
      const allColors = Array.from(new Set(p.cells.filter((c) => !c.missing).map((c) => c.color)));
      const missingShape = allShapes.find((s) => !rowCells.some((c) => c.shape === s));
      const missingColor = allColors.find((col) => !rowCells.some((c) => c.color === col));
      if (!missingShape || !missingColor) {
        ambiguityIssues.push('Latin square rule does not uniquely identify missing token.');
        return { answer: null, ambiguityIssues };
      }
      return { answer: `${missingColor} ${missingShape}`, ambiguityIssues };
    }

    case 'chart_interpretation': {
      const ch = spec.chart;
      if (!ch || ch.bars.length < 2) {
        return { answer: null, ambiguityIssues: ['Chart requires at least 2 bars.'] };
      }
      const sortedDesc = [...ch.bars].sort((a, b) => b.value - a.value);
      const sortedAsc = [...ch.bars].sort((a, b) => a.value - b.value);

      if (ch.queryType === 'highest_label') {
        if (sortedDesc[0].value === sortedDesc[1].value) {
          ambiguityIssues.push('Tie for highest bar value.');
        }
        return { answer: sortedDesc[0].label, ambiguityIssues };
      }
      if (ch.queryType === 'lowest_label') {
        if (sortedAsc[0].value === sortedAsc[1].value) {
          ambiguityIssues.push('Tie for lowest bar value.');
        }
        return { answer: sortedAsc[0].label, ambiguityIssues };
      }
      if (ch.queryType === 'value_of') {
        const bar = ch.bars.find((b) => b.label === ch.targetLabel);
        if (!bar) {
          ambiguityIssues.push(`Target bar label "${ch.targetLabel}" not found.`);
          return { answer: null, ambiguityIssues };
        }
        return { answer: String(bar.value), ambiguityIssues };
      }
      if (ch.queryType === 'difference_top_two') {
        return { answer: String(sortedDesc[0].value - sortedDesc[1].value), ambiguityIssues };
      }
      if (ch.queryType === 'sum_all') {
        const sum = ch.bars.reduce((acc, b) => acc + b.value, 0);
        return { answer: String(sum), ambiguityIssues };
      }
      return { answer: null, ambiguityIssues: ['Unsupported chart query type.'] };
    }

    case 'diagram_reasoning': {
      const d = spec.diagram;
      if (!d || d.nodes.length < 2) {
        return { answer: null, ambiguityIssues: ['Diagram requires nodes and edges.'] };
      }
      if (d.queryType === 'enabled_edge_count') {
        return { answer: String(d.edges.filter((e) => e.enabled).length), ambiguityIssues };
      }
      if (d.queryType === 'reachable_sink_count') {
        const visited = new Set<string>([d.sourceId]);
        const queue = [d.sourceId];
        while (queue.length > 0) {
          const curr = queue.shift()!;
          for (const edge of d.edges) {
            if (edge.enabled && edge.from === curr && !visited.has(edge.to)) {
              visited.add(edge.to);
              queue.push(edge.to);
            }
          }
        }
        const sinkCount = d.nodes.filter((n) => n.role === 'sink' && visited.has(n.id)).length;
        return { answer: String(sinkCount), ambiguityIssues };
      }
      // Dijkstra shortest enabled path
      const dist = new Map<string, number>();
      for (const n of d.nodes) dist.set(n.id, Infinity);
      dist.set(d.sourceId, 0);
      const unvisited = new Set(d.nodes.map((n) => n.id));
      while (unvisited.size > 0) {
        let bestNode: string | null = null;
        let bestDist = Infinity;
        for (const id of unvisited) {
          const val = dist.get(id) ?? Infinity;
          if (val < bestDist) {
            bestDist = val;
            bestNode = id;
          }
        }
        if (!bestNode || bestDist === Infinity) break;
        unvisited.delete(bestNode);
        for (const edge of d.edges) {
          if (!edge.enabled || edge.from !== bestNode) continue;
          const alt = bestDist + edge.weight;
          if (alt < (dist.get(edge.to) ?? Infinity)) {
            dist.set(edge.to, alt);
          }
        }
      }
      const shortest = dist.get(d.sinkId) ?? Infinity;
      if (!Number.isFinite(shortest)) {
        ambiguityIssues.push('No enabled path connects source to sink.');
        return { answer: '0', ambiguityIssues };
      }
      return { answer: String(shortest), ambiguityIssues };
    }

    case 'multi_object_relationship': {
      const rel = spec.relationship;
      if (!rel || rel.containers.length === 0 || rel.items.length === 0) {
        return { answer: null, ambiguityIssues: ['Relationship scene requires containers and items.'] };
      }
      const isInside = (item: { id: string; x: number; y: number; r: number }, c: (typeof rel.containers)[number]) => {
        if (c.shape === 'square') {
          const dx = Math.abs(item.x - c.x);
          const dy = Math.abs(item.y - c.y);
          const limit = c.halfSize - item.r - 2;
          if (Math.abs(dx - (c.halfSize - item.r)) < 4 || Math.abs(dy - (c.halfSize - item.r)) < 4) {
            ambiguityIssues.push(`Item ${item.id} sits near container ${c.id} border.`);
          }
          return dx <= limit && dy <= limit;
        }
        const dist = Math.hypot(item.x - c.x, item.y - c.y);
        if (Math.abs(dist - (c.halfSize - item.r)) < 5) {
          ambiguityIssues.push(`Item ${item.id} sits near circular container ${c.id} boundary.`);
        }
        return dist <= c.halfSize - item.r - 2;
      };

      if (rel.queryType === 'count_inside_any') {
        const count = rel.items.filter((item) => rel.containers.some((c) => isInside(item, c))).length;
        return { answer: String(count), ambiguityIssues };
      }
      if (rel.queryType === 'count_outside_all') {
        const count = rel.items.filter((item) => !rel.containers.some((c) => isInside(item, c))).length;
        return { answer: String(count), ambiguityIssues };
      }
      const count = rel.items.filter((item) => {
        if (rel.targetColor && item.color !== rel.targetColor) return false;
        return rel.containers.some(
          (c) => (!rel.targetContainerShape || c.shape === rel.targetContainerShape) && isInside(item, c),
        );
      }).length;
      return { answer: String(count), ambiguityIssues };
    }

    case 'visual_sequence': {
      const seq = spec.sequence;
      if (!seq || seq.frames.length < 4) {
        return { answer: null, ambiguityIssues: ['Visual sequence requires at least 4 frames.'] };
      }
      const known = seq.frames.filter((f) => !f.missing);
      if (known.length < 3 || seq.frames.filter((f) => f.missing).length !== 1) {
        ambiguityIssues.push('Sequence must have 3 known frames and 1 missing frame.');
        return { answer: null, ambiguityIssues };
      }
      const d1 = known[1].count - known[0].count;
      const d2 = known[2].count - known[1].count;
      if (d1 !== d2) {
        ambiguityIssues.push('Sequence progression step is not constant.');
        return { answer: null, ambiguityIssues };
      }
      return { answer: String(known[2].count + d1), ambiguityIssues };
    }

    case 'infra_classification':
    case 'infra_comparison': {
      if (!spec.expectedCategory) {
        return { answer: null, ambiguityIssues: ['Infrastructure task lacks expectedCategory from verified human GT.'] };
      }
      return { answer: spec.expectedCategory, ambiguityIssues };
    }

    case 'infra_detection': {
      if (!spec.expectedBboxes || spec.expectedBboxes.length === 0) {
        return { answer: null, ambiguityIssues: ['Infrastructure detection task lacks verified expectedBboxes.'] };
      }
      return { answer: JSON.stringify(spec.expectedBboxes), ambiguityIssues };
    }

    case 'infra_severity': {
      if (spec.expectedSeverity == null) {
        return { answer: null, ambiguityIssues: ['Infrastructure severity task lacks verified expectedSeverity.'] };
      }
      return { answer: String(spec.expectedSeverity), ambiguityIssues };
    }

    case 'infra_spatial': {
      if (!spec.expectedSpatialRegion) {
        return { answer: null, ambiguityIssues: ['Infrastructure spatial task lacks expectedSpatialRegion.'] };
      }
      return { answer: spec.expectedSpatialRegion, ambiguityIssues };
    }
  }
}

export function validateTask(
  input: {
    question: string;
    groundTruth: string;
    answerType: AnswerType;
    options?: string[];
    spec: TaskSpec;
  },
  existingHashes: Set<string>,
): ValidationReport {
  const checks: ValidationCheck[] = [];
  const question = (input.question || '').trim();
  const groundTruth = (input.groundTruth || '').trim();

  // 1. Structural validity
  const structureOk = question.length >= 8 && groundTruth.length >= 1 && Boolean(input.spec?.category);
  checks.push({
    name: 'Structural Completeness',
    passed: structureOk,
    detail: structureOk ? 'Question, ground truth, and parametric scene spec are well-formed.' : 'Missing question, ground truth, or scene specification.',
  });

  // 2. Ambiguous phrasing scan
  const vagueTerms = ['maybe', 'approximately', 'around', 'roughly', 'some of', 'kind of'];
  const foundVague = vagueTerms.filter((t) => question.toLowerCase().includes(t));
  const phrasingClear = foundVague.length === 0;
  checks.push({
    name: 'Question Clarity Scan',
    passed: phrasingClear,
    detail: phrasingClear ? 'No vague quantifiers or underspecified terms detected.' : `Ambiguous phrasing detected: ${foundVague.join(', ')}.`,
  });

  // 3. Independent deterministic verification
  const firstRun = solveTaskDeterministically(input.spec);
  const secondRun = solveTaskDeterministically(input.spec);
  const isReproducible = firstRun.answer !== null && firstRun.answer === secondRun.answer;

  checks.push({
    name: 'Deterministic Reproducibility',
    passed: isReproducible,
    detail: isReproducible ? `Solver produced identical result (${firstRun.answer}) across repeated runs.` : 'Solver output was non-deterministic or null.',
  });

  const matchesGroundTruth =
    firstRun.answer !== null &&
    normalizeCanonical(firstRun.answer) === normalizeCanonical(groundTruth);

  checks.push({
    name: 'Independent Ground Truth Verification',
    passed: matchesGroundTruth,
    detail: matchesGroundTruth
      ? `Independent solver confirmed ground truth "${firstRun.answer}".`
      : `Mismatch: stored "${groundTruth}", independent solver computed "${firstRun.answer ?? 'null'}".`,
  });

  // 4. Geometric / mathematical ambiguity check
  const noSceneAmbiguity = firstRun.ambiguityIssues.length === 0;
  checks.push({
    name: 'Geometric & Rule Uniqueness',
    passed: noSceneAmbiguity,
    detail: noSceneAmbiguity ? 'Zero overlaps, ties, or boundary ambiguities.' : firstRun.ambiguityIssues.join(' '),
  });

  // 5. Options integrity (if choice)
  if (input.answerType === 'choice') {
    const opts = input.options || [];
    const uniqueOpts = new Set(opts.map((o) => normalizeCanonical(o)));
    const validChoice = opts.length >= 2 && uniqueOpts.size === opts.length && uniqueOpts.has(normalizeCanonical(groundTruth));
    checks.push({
      name: 'Multiple-Choice Integrity',
      passed: validChoice,
      detail: validChoice ? 'All choices are distinct and include the verified ground truth.' : 'Duplicate options or missing ground truth in choices.',
    });
  }

  // 6. Duplicate detection
  const hash = computeSpecHash(input.spec);
  const isDuplicate = existingHashes.has(hash);
  checks.push({
    name: 'Duplicate Spec Detection',
    passed: !isDuplicate,
    detail: !isDuplicate ? `Unique canonical spec hash (${hash}).` : `Duplicate canonical spec hash (${hash}) already exists.`,
  });

  const ambiguityCount = (!phrasingClear ? 1 : 0) + firstRun.ambiguityIssues.length;
  const ambiguityScore = Math.min(1, Number((ambiguityCount * 0.35).toFixed(2)));

  let status: ValidationStatus = 'verified';
  if (!structureOk || !matchesGroundTruth || !isReproducible) {
    status = 'rejected';
  } else if (!phrasingClear || !noSceneAmbiguity) {
    status = 'ambiguous';
  }

  const failedNotes = checks.filter((c) => !c.passed).map((c) => c.detail);
  const notes = failedNotes.length === 0 ? 'All independent deterministic checks passed.' : failedNotes.join(' ');

  return {
    status,
    computedAnswer: firstRun.answer,
    matchesGroundTruth,
    ambiguityScore,
    isDuplicate,
    isReproducible,
    checks,
    notes,
  };
}

export function normalizeCanonical(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^(the answer is|answer:|result:)\s*/i, '')
    .replace(/[.,!?;:"'`]+$/g, '')
    .replace(/\s+/g, ' ');
}

export function gradeModelAnswer(
  modelAnswer: string,
  groundTruth: string,
  answerType: AnswerType,
  tolerance: number,
  category: TaskCategory,
): GradingResult {
  const normGT = normalizeCanonical(groundTruth);
  const normModel = normalizeCanonical(modelAnswer || '');

  if (!normModel) {
    return {
      isCorrect: false,
      normalizedModelAnswer: '',
      normalizedGroundTruth: normGT,
      errorType: 'api_error',
      explanation: 'Model returned an empty answer.',
    };
  }

  if (answerType === 'number') {
    const gtNum = Number(normGT);
    const numMatch = normModel.match(/-?\d+(?:\.\d+)?/);
    const modelNum = numMatch ? Number(numMatch[0]) : NaN;

    if (!Number.isFinite(modelNum)) {
      return {
        isCorrect: false,
        normalizedModelAnswer: normModel,
        normalizedGroundTruth: normGT,
        errorType: 'format_mismatch',
        explanation: `Expected a numeric value (${gtNum}), got "${modelAnswer}".`,
      };
    }

    const diff = Math.abs(modelNum - gtNum);
    if (diff === 0) {
      return {
        isCorrect: true,
        normalizedModelAnswer: String(modelNum),
        normalizedGroundTruth: String(gtNum),
        errorType: 'exact_match',
        explanation: `Exact numeric match (${modelNum}).`,
      };
    }
    if (diff <= tolerance) {
      return {
        isCorrect: true,
        normalizedModelAnswer: String(modelNum),
        normalizedGroundTruth: String(gtNum),
        errorType: 'within_tolerance',
        explanation: `Numeric answer ${modelNum} is within ±${tolerance} of ${gtNum}.`,
      };
    }

    let errorType = 'reasoning_error';
    if (category === 'object_counting' || category === 'multi_object_relationship') {
      errorType = diff === 1 ? 'counting_off_by_one' : 'counting_mismatch';
    } else if (category === 'chart_interpretation') {
      errorType = 'chart_value_misread';
    } else if (category === 'visual_sequence') {
      errorType = 'pattern_rule_error';
    }

    return {
      isCorrect: false,
      normalizedModelAnswer: String(modelNum),
      normalizedGroundTruth: String(gtNum),
      errorType,
      explanation: `Model answered ${modelNum}, verified ground truth is ${gtNum} (delta ${diff}).`,
    };
  }

  // String / Choice matching
  if (normModel === normGT) {
    return {
      isCorrect: true,
      normalizedModelAnswer: normModel,
      normalizedGroundTruth: normGT,
      errorType: 'exact_match',
      explanation: `Exact match ("${normModel}").`,
    };
  }

  // Check if ground truth appears cleanly as a whole token phrase when model gave extra prose
  const escaped = normGT.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const wordBoundaryMatch = new RegExp(`(^|\\b)${escaped}(\\b|$)`, 'i').test(normModel);
  if (wordBoundaryMatch && normModel.split(' ').length <= 4) {
    return {
      isCorrect: true,
      normalizedModelAnswer: normGT,
      normalizedGroundTruth: normGT,
      errorType: 'exact_match',
      explanation: `Canonical match ("${normGT}").`,
    };
  }

  let errorType = 'reasoning_error';
  if (category === 'spatial_reasoning') errorType = 'spatial_inversion';
  else if (category === 'visual_pattern') errorType = 'pattern_rule_error';
  else if (category === 'chart_interpretation') errorType = 'chart_value_misread';

  return {
    isCorrect: false,
    normalizedModelAnswer: normModel,
    normalizedGroundTruth: normGT,
    errorType,
    explanation: `Model answered "${modelAnswer}", verified ground truth is "${groundTruth}".`,
  };
}
