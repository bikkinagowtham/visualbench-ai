import { renderSpecToSvg } from './svgAndPng.ts';
import type {
  AnswerType,
  ColorKind,
  DifficultyLevel,
  SceneObject,
  ShapeKind,
  TaskCategory,
  TaskSpec,
} from './types.ts';
import { computeSpecHash, solveTaskDeterministically, validateTask, type ValidationReport } from './validator.ts';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: () => number, arr: readonly T[]): T {
  return arr[Math.floor(rng() * arr.length)];
}

function shuffle<T>(rng: () => number, arr: readonly T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

const COLORS: readonly ColorKind[] = ['cobalt', 'violet', 'amber', 'emerald', 'crimson'];
const SHAPES: readonly ShapeKind[] = ['circle', 'square', 'triangle', 'diamond', 'pentagon', 'hexagon'];
const BASIC_SHAPES: readonly ShapeKind[] = ['circle', 'square', 'triangle', 'diamond'];

const CATEGORY_LABELS: Record<TaskCategory, string> = {
  object_counting: 'Object Counting',
  spatial_reasoning: 'Spatial Reasoning',
  shape_recognition: 'Shape Recognition',
  visual_pattern: 'Visual Pattern',
  chart_interpretation: 'Chart Interpretation',
  diagram_reasoning: 'Diagram Reasoning',
  multi_object_relationship: 'Multi-Object Relationship',
  visual_sequence: 'Visual Sequence',
  infra_classification: 'Infrastructure Classification',
  infra_detection: 'Infrastructure Detection',
  infra_severity: 'Severity Estimation',
  infra_spatial: 'Infrastructure Spatial',
  infra_comparison: 'Infrastructure Comparison',
};

export interface GeneratedTaskPayload {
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
  validation: ValidationReport;
}

function buildGridSlots(cols: number, rows: number, w = 640, h = 400): Array<{ x: number; y: number }> {
  const slots: Array<{ x: number; y: number }> = [];
  const marginX = 85;
  const marginY = 75;
  const stepX = (w - marginX * 2) / Math.max(1, cols - 1);
  const stepY = (h - marginY * 2) / Math.max(1, rows - 1);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      slots.push({
        x: Math.round(marginX + c * stepX),
        y: Math.round(marginY + r * stepY),
      });
    }
  }
  return slots;
}

export function generateVisualTask(
  category: TaskCategory,
  difficulty: DifficultyLevel,
  seed: number,
  existingHashes: Set<string> = new Set(),
): GeneratedTaskPayload {
  const rng = mulberry32(seed);
  const w = 640;
  const h = 400;

  let spec: TaskSpec = { width: w, height: h, category, seed };
  let title = '';
  let question = '';
  let answerType: AnswerType = 'number';
  let options: string[] = [];

  if (category === 'object_counting') {
    const totalCount = difficulty === 'easy' ? 6 + Math.floor(rng() * 3) : difficulty === 'medium' ? 10 + Math.floor(rng() * 4) : 14 + Math.floor(rng() * 5);
    const slots = shuffle(rng, buildGridSlots(6, 4, w, h)).slice(0, totalCount);
    const targetColor = pick(rng, COLORS);
    const targetShape = pick(rng, BASIC_SHAPES);
    const objects: SceneObject[] = slots.map((pt, idx) => {
      // Guarantee at least 2 matching items
      const forceMatch = idx < 2;
      const shape = forceMatch ? targetShape : pick(rng, BASIC_SHAPES);
      const color = forceMatch ? targetColor : pick(rng, COLORS);
      return {
        id: `obj_${idx}`,
        shape,
        color,
        x: pt.x + Math.round((rng() - 0.5) * 10),
        y: pt.y + Math.round((rng() - 0.5) * 10),
        r: difficulty === 'hard' ? 16 : 20,
      };
    });

    if (difficulty === 'easy') {
      spec = { ...spec, objects, targetColor, targetShape: 'all' };
      question = `How many ${targetColor} shapes are shown in the image? Reply with a single integer.`;
    } else {
      spec = { ...spec, objects, targetColor, targetShape };
      question = `How many ${targetColor} ${targetShape}s are shown in the image? Reply with a single integer.`;
    }
    title = `${CATEGORY_LABELS[category]} #${seed % 10000}`;
    answerType = 'number';
  } else if (category === 'spatial_reasoning') {
    const count = difficulty === 'easy' ? 4 : difficulty === 'medium' ? 5 : 6;
    const cols = 5;
    const rows = 3;
    const slots = shuffle(rng, buildGridSlots(cols, rows, w, h)).slice(0, count);
    const colorPool = shuffle(rng, COLORS);
    const shapePool = shuffle(rng, BASIC_SHAPES);
    const objects: SceneObject[] = slots.map((pt, idx) => ({
      id: `sp_${idx}`,
      color: colorPool[idx % colorPool.length],
      shape: shapePool[idx % shapePool.length],
      x: pt.x,
      y: pt.y,
      r: 22,
    }));

    // Ensure unique (color, shape) pairs
    const anchor = objects[0];
    if (difficulty === 'easy') {
      const sortedRight = [...objects].sort((a, b) => b.x - a.x);
      // Ensure unique x for rightmost
      if (sortedRight[0].x === sortedRight[1].x) {
        sortedRight[0].x += 24;
      }
      spec = { ...spec, objects, spatialQuery: { type: 'furthest_right' } };
      question = `Which object is furthest to the right in the scene? Reply as "<color> <shape>".`;
      answerType = 'choice';
      options = objects.slice(0, 4).map((o) => `${o.color} ${o.shape}`);
      const ans = `${sortedRight[0].color} ${sortedRight[0].shape}`;
      if (!options.includes(ans)) options[0] = ans;
    } else {
      const dir = rng() > 0.5 ? 'right_of' : 'left_of';
      spec = {
        ...spec,
        objects,
        spatialQuery: {
          type: dir,
          anchorColor: anchor.color,
          anchorShape: anchor.shape,
        },
      };
      const dirLabel = dir === 'right_of' ? 'strictly to the right of' : 'strictly to the left of';
      question = `How many objects are located ${dirLabel} the ${anchor.color} ${anchor.shape}? Reply with a single integer.`;
      answerType = 'number';
    }
    title = `${CATEGORY_LABELS[category]} #${seed % 10000}`;
  } else if (category === 'shape_recognition') {
    const count = difficulty === 'easy' ? 4 : difficulty === 'medium' ? 6 : 8;
    const slots = shuffle(rng, buildGridSlots(5, 3, w, h)).slice(0, count);
    const objects: SceneObject[] = slots.map((pt, idx) => ({
      id: `sh_${idx}`,
      shape: pick(rng, SHAPES),
      color: pick(rng, COLORS),
      x: pt.x,
      y: pt.y,
      r: 22,
    }));

    if (difficulty === 'hard') {
      spec = { ...spec, objects, shapeQuery: { type: 'total_vertices' } };
      question = `Sum the total number of geometric vertices across all shapes in the scene (circles have 0 vertices). Reply with a single integer.`;
      answerType = 'number';
    } else {
      spec = { ...spec, objects, shapeQuery: { type: 'count_polygons_over_4_sides' } };
      question = `How many polygons in the image have strictly more than 4 sides (pentagons or hexagons)? Reply with a single integer.`;
      answerType = 'number';
    }
    title = `${CATEGORY_LABELS[category]} #${seed % 10000}`;
  } else if (category === 'visual_pattern') {
    const size = difficulty === 'easy' ? 3 : 4;
    const shapes = shuffle(rng, SHAPES).slice(0, size);
    const colors = shuffle(rng, COLORS).slice(0, size);
    const missingRow = Math.floor(rng() * size);
    const missingCol = Math.floor(rng() * size);
    const cells = [];
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        cells.push({
          row: r,
          col: c,
          color: colors[r],
          shape: shapes[c],
          missing: r === missingRow && c === missingCol,
        });
      }
    }
    spec = {
      ...spec,
      pattern: {
        rows: size,
        cols: size,
        rule: 'row_color_col_shape',
        cells,
      },
    };
    const missingCell = cells.find((c) => c.missing)!;
    const answer = `${missingCell.color} ${missingCell.shape}`;
    const candidateOptions = new Set<string>([answer]);
    while (candidateOptions.size < 4) {
      candidateOptions.add(`${pick(rng, colors)} ${pick(rng, shapes)}`);
    }
    options = shuffle(rng, Array.from(candidateOptions));
    question = `Identify the missing cell marked with "?" to complete the visual grid pattern. Reply as "<color> <shape>".`;
    answerType = 'choice';
    title = `${CATEGORY_LABELS[category]} #${seed % 10000}`;
  } else if (category === 'chart_interpretation') {
    const labels = difficulty === 'easy' ? ['A', 'B', 'C', 'D'] : ['Q1', 'Q2', 'Q3', 'Q4', 'Q5'];
    const usedVals = new Set<number>();
    const bars = labels.map((label, idx) => {
      let val = 18 + Math.floor(rng() * 76);
      while (usedVals.has(val)) val = (val + 7) % 90 + 10;
      usedVals.add(val);
      return { label, value: val, color: COLORS[idx % COLORS.length] };
    });

    const queryType =
      difficulty === 'easy'
        ? 'highest_label'
        : difficulty === 'medium'
          ? 'difference_top_two'
          : 'sum_all';
    spec = {
      ...spec,
      chart: {
        title: `Calibration Metric Series #${seed % 100}`,
        yLabel: 'Score (%)',
        bars,
        queryType,
      },
    };

    if (queryType === 'highest_label') {
      question = `Which bar category has the highest recorded value in the chart? Reply with the exact category label.`;
      answerType = 'choice';
      options = bars.map((b) => b.label);
    } else if (queryType === 'difference_top_two') {
      question = `What is the numeric difference between the highest bar and the second-highest bar? Reply with a single integer.`;
      answerType = 'number';
    } else {
      question = `What is the sum of all bar values displayed in the chart? Reply with a single integer.`;
      answerType = 'number';
    }
    title = `${CATEGORY_LABELS[category]} #${seed % 10000}`;
  } else if (category === 'diagram_reasoning') {
    const w1 = 2 + Math.floor(rng() * 6);
    const w2 = 2 + Math.floor(rng() * 6);
    const w3 = 2 + Math.floor(rng() * 6);
    const w4 = 2 + Math.floor(rng() * 6);
    const w5 = 2 + Math.floor(rng() * 6);
    const disableBottom = difficulty !== 'easy' && rng() > 0.4;
    const nodes = [
      { id: 'S', label: 'SRC', x: 90, y: 200, role: 'source' as const },
      { id: 'N1', label: 'N1', x: 260, y: 100, role: 'relay' as const },
      { id: 'N2', label: 'N2', x: 260, y: 300, role: 'relay' as const },
      { id: 'N3', label: 'N3', x: 420, y: 200, role: 'relay' as const },
      { id: 'T', label: 'OUT', x: 550, y: 200, role: 'sink' as const },
    ];
    const edges = [
      { from: 'S', to: 'N1', weight: w1, enabled: true },
      { from: 'S', to: 'N2', weight: w2, enabled: !disableBottom },
      { from: 'N1', to: 'N3', weight: w3, enabled: true },
      { from: 'N2', to: 'N3', weight: w4, enabled: true },
      { from: 'N3', to: 'T', weight: w5, enabled: true },
      ...(difficulty === 'hard' ? [{ from: 'N1', to: 'T', weight: w3 + w5 + 3, enabled: true }] : []),
    ];
    spec = {
      ...spec,
      diagram: {
        nodes,
        edges,
        sourceId: 'S',
        sinkId: 'T',
        queryType: 'shortest_enabled_path_weight',
      },
    };
    question = `Compute the minimum total weight along active (solid) directed edges from node SRC to node OUT. Ignore dashed (X) edges. Reply with a single integer.`;
    answerType = 'number';
    title = `${CATEGORY_LABELS[category]} #${seed % 10000}`;
  } else if (category === 'multi_object_relationship') {
    const containers = [
      { id: 'c1', shape: 'square' as const, color: 'cobalt' as const, x: 185, y: 200, halfSize: 105 },
      { id: 'c2', shape: 'circle' as const, color: 'violet' as const, x: 455, y: 200, halfSize: 105 },
    ];
    const items: SceneObject[] = [];
    const insideLeftCount = 2 + Math.floor(rng() * 3);
    const insideRightCount = 2 + Math.floor(rng() * 3);
    const outsideCount = 2 + Math.floor(rng() * 2);

    for (let i = 0; i < insideLeftCount; i++) {
      items.push({
        id: `inL_${i}`,
        shape: pick(rng, BASIC_SHAPES),
        color: i === 0 ? 'amber' : pick(rng, COLORS),
        x: 130 + (i % 2) * 85,
        y: 150 + Math.floor(i / 2) * 80,
        r: 14,
      });
    }
    for (let i = 0; i < insideRightCount; i++) {
      items.push({
        id: `inR_${i}`,
        shape: pick(rng, BASIC_SHAPES),
        color: i === 0 ? 'amber' : pick(rng, COLORS),
        x: 425 + (i % 2) * 58,
        y: 160 + Math.floor(i / 2) * 65,
        r: 14,
      });
    }
    for (let i = 0; i < outsideCount; i++) {
      items.push({
        id: `out_${i}`,
        shape: pick(rng, BASIC_SHAPES),
        color: pick(rng, COLORS),
        x: 320,
        y: 65 + i * 260,
        r: 14,
      });
    }

    const queryType = difficulty === 'easy' ? 'count_inside_any' : difficulty === 'medium' ? 'count_outside_all' : 'count_color_inside_shape';
    spec = {
      ...spec,
      relationship: {
        containers,
        items,
        queryType,
        targetColor: 'amber',
        targetContainerShape: 'square',
      },
    };
    if (queryType === 'count_inside_any') {
      question = `How many small shapes are strictly inside either the square or circle container frame? Reply with a single integer.`;
    } else if (queryType === 'count_outside_all') {
      question = `How many small shapes are strictly outside both container frames? Reply with a single integer.`;
    } else {
      question = `How many amber shapes are strictly inside the cobalt square frame? Reply with a single integer.`;
    }
    answerType = 'number';
    title = `${CATEGORY_LABELS[category]} #${seed % 10000}`;
  } else {
    // visual_sequence
    const start = 1 + Math.floor(rng() * 3);
    const step = difficulty === 'easy' ? 1 : difficulty === 'medium' ? 2 : 3;
    const shape = pick(rng, BASIC_SHAPES);
    const color = pick(rng, COLORS);
    const frames = [1, 2, 3, 4].map((idx) => ({
      step: idx,
      count: start + (idx - 1) * step,
      shape,
      color,
      missing: idx === 4,
    }));
    spec = {
      ...spec,
      sequence: {
        frames,
        queryType: 'next_count',
      },
    };
    question = `Observe the visual sequence from Step 1 to Step 3. How many ${color} ${shape}s should appear in Step 4 ("?")? Reply with a single integer.`;
    answerType = 'number';
    title = `${CATEGORY_LABELS[category]} #${seed % 10000}`;
  }

  const solved = solveTaskDeterministically(spec);
  const groundTruth = solved.answer ?? '0';
  const svg = renderSpecToSvg(spec);
  const specHash = computeSpecHash(spec);
  const validation = validateTask(
    {
      question,
      groundTruth,
      answerType,
      options,
      spec,
    },
    existingHashes,
  );

  return {
    title,
    category,
    difficulty,
    question,
    groundTruth,
    answerType,
    tolerance: 0,
    options,
    spec,
    svg,
    specHash,
    validation,
  };
}
