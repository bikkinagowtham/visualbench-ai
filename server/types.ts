export type TaskCategory =
  | 'object_counting'
  | 'spatial_reasoning'
  | 'shape_recognition'
  | 'visual_pattern'
  | 'chart_interpretation'
  | 'diagram_reasoning'
  | 'multi_object_relationship'
  | 'visual_sequence'
  // Upgraded Real-World Infrastructure Task Families (A-E)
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

export type DifficultyLevel = 'easy' | 'medium' | 'hard';
export type ValidationStatus = 'verified' | 'ambiguous' | 'rejected' | 'pending';
export type AnswerType = 'number' | 'string' | 'choice' | 'bbox_list' | 'json';
export type DatasetSplit = 'train' | 'val' | 'test';

export type ShapeKind = 'circle' | 'square' | 'triangle' | 'diamond' | 'pentagon' | 'hexagon';
export type ColorKind = 'cobalt' | 'violet' | 'amber' | 'emerald' | 'crimson' | 'slate';

export interface BoundingBox {
  id: string;
  label: InfraCategory | string;
  ymin: number; // 0..1000 normalized
  xmin: number; // 0..1000 normalized
  ymax: number; // 0..1000 normalized
  xmax: number; // 0..1000 normalized
  confidence?: number;
}

export interface PolygonAnnotation {
  id: string;
  label: InfraCategory | string;
  points: Array<{ x: number; y: number }>; // 0..1000 normalized
  confidence?: number;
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
}

export interface AnnotationRecord {
  id: string;
  imageId: string;
  annotatorName: string;
  source: 'human' | 'ai_prediction';
  category: InfraCategory;
  severity: number; // 1..5
  confidence: number; // 0..1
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

export interface SceneObject {
  id: string;
  shape: ShapeKind;
  color: ColorKind;
  x: number;
  y: number;
  r: number;
  label?: string;
}

export interface PatternCell {
  row: number;
  col: number;
  shape: ShapeKind;
  color: ColorKind;
  missing?: boolean;
}

export interface ChartBar {
  label: string;
  value: number;
  color: ColorKind;
}

export interface DiagramNode {
  id: string;
  label: string;
  x: number;
  y: number;
  role: 'source' | 'relay' | 'sink';
}

export interface DiagramEdge {
  from: string;
  to: string;
  weight: number;
  enabled: boolean;
}

export interface ContainerFrame {
  id: string;
  shape: 'square' | 'circle';
  color: ColorKind;
  x: number;
  y: number;
  halfSize: number;
}

export interface SequenceFrame {
  step: number;
  count: number;
  shape: ShapeKind;
  color: ColorKind;
  missing?: boolean;
}

export interface TaskSpec {
  width: number;
  height: number;
  category: TaskCategory;
  seed: number;
  sourceImageId?: string;
  comparisonImageId?: string;
  taskFamily?: 'A_classification' | 'B_detection' | 'C_severity' | 'D_spatial' | 'E_comparison' | 'parametric';
  expectedBboxes?: BoundingBox[];
  expectedCategory?: InfraCategory;
  expectedSeverity?: number;
  expectedSpatialRegion?: string;
  expectedDifferences?: string[];
  objects?: SceneObject[];
  targetShape?: ShapeKind | 'all';
  targetColor?: ColorKind | 'all';
  spatialQuery?: {
    type: 'right_of' | 'left_of' | 'above' | 'below' | 'furthest_right' | 'topmost';
    anchorColor?: ColorKind;
    anchorShape?: ShapeKind;
  };
  shapeQuery?: {
    type: 'total_vertices' | 'count_polygons_over_4_sides' | 'dominant_shape';
  };
  pattern?: {
    rows: number;
    cols: number;
    rule: 'latin_square_shape_color' | 'row_color_col_shape';
    cells: PatternCell[];
  };
  chart?: {
    title: string;
    yLabel: string;
    bars: ChartBar[];
    queryType: 'highest_label' | 'lowest_label' | 'value_of' | 'difference_top_two' | 'sum_all';
    targetLabel?: string;
  };
  diagram?: {
    nodes: DiagramNode[];
    edges: DiagramEdge[];
    sourceId: string;
    sinkId: string;
    queryType: 'shortest_enabled_path_weight' | 'reachable_sink_count' | 'enabled_edge_count';
  };
  relationship?: {
    containers: ContainerFrame[];
    items: SceneObject[];
    queryType: 'count_inside_any' | 'count_outside_all' | 'count_color_inside_shape';
    targetColor?: ColorKind;
    targetContainerShape?: 'square' | 'circle';
  };
  sequence?: {
    frames: SequenceFrame[];
    queryType: 'next_count';
  };
}

export interface TaskRecord {
  id: string;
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
  version: number;
  isSample: boolean;
  createdAt: string;
}
