import { createHash } from 'node:crypto';
import type { AnnotationRecord, DifficultyLevel, InfraCategory, InfraImageRecord, TaskCategory, TaskSpec } from './types.ts';

export const INFRA_CATEGORY_DESCRIPTIONS: Record<InfraCategory, string> = {
  potholes: 'Bowl-shaped asphalt pavement cavity exposing underlying aggregate or base course.',
  road_cracks: 'Linear, longitudinal, transverse, or alligator cracking across road pavement.',
  damaged_sidewalks: 'Heaved, fractured, spalled, or vertically displaced pedestrian concrete slabs.',
  blocked_pedestrian_ramps: 'ADA curb ramp or tactile warning pad obstructed by debris, barriers, or vehicles.',
  faded_road_markings: 'Worn crosswalk stripes, lane lines, or stop bars with reduced retroreflectivity.',
  surface_deterioration: 'Raveling, scaling, rutting, or aggregate loss on paved road surfaces.',
  damaged_pedestrian_infrastructure: 'Damaged bollards, broken pedestrian signals, guardrails, or street-corner grates.',
};

export const SEVERITY_CRITERIA: Record<number, string> = {
  1: 'Level 1 (Minor): Superficial wear or hairline crack <5mm; zero immediate safety/accessibility impact.',
  2: 'Level 2 (Low): Localized wear, fading, or shallow cracking; routine preventative maintenance.',
  3: 'Level 3 (Moderate): Distinct defect or partial obstruction requiring scheduled repair.',
  4: 'Level 4 (High): Deep pothole, >2cm sidewalk heave, or major lane/ramp obstruction posing active hazard.',
  5: 'Level 5 (Critical): Severe structural failure or complete ADA ramp blockage requiring urgent remediation.',
};

export interface GeneratedInfraTask {
  title: string;
  category: TaskCategory;
  difficulty: DifficultyLevel;
  question: string;
  groundTruth: string;
  answerType: 'choice' | 'number' | 'bbox_list' | 'string' | 'json';
  options: string[];
  spec: TaskSpec;
  svg: string;
  specHash: string;
  validationStatus: 'verified' | 'rejected' | 'ambiguous';
  validationNotes: string;
}

function makeHash(obj: unknown): string {
  return createHash('sha256').update(JSON.stringify(obj)).digest('hex').slice(0, 24);
}

function describeSpatialRegion(ymin: number, xmin: number, ymax: number, xmax: number): string {
  const cy = (ymin + ymax) / 2;
  const cx = (xmin + xmax) / 2;
  const vertical = cy < 360 ? 'upper' : cy > 640 ? 'lower' : 'center';
  const horizontal = cx < 360 ? 'left' : cx > 640 ? 'right' : 'center';
  if (vertical === 'center' && horizontal === 'center') return 'center region';
  return `${vertical}-${horizontal} region`;
}

function renderTaskThumbnailSvg(title: string, subtitle: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 160" width="640" height="160"><rect width="640" height="160" rx="8" fill="#090F1E"/><text x="24" y="56" fill="#60A5FA" font-size="13" font-family="monospace">REAL-WORLD INFRASTRUCTURE TASK</text><text x="24" y="92" fill="#F8FAFC" font-size="18" font-weight="600" font-family="sans-serif">${title.replace(/</g, '&lt;')}</text><text x="24" y="124" fill="#94A3B8" font-size="13" font-family="monospace">${subtitle.replace(/</g, '&lt;')}</text></svg>`;
}

/**
 * Automated Visual Task Factory:
 * Converts human-verified infrastructure images into 5 distinct, independently verifiable task families (A-E).
 * Rejects images lacking human-verified ground truth annotations.
 */
export function buildInfraTasksFromImage(params: {
  image: InfraImageRecord;
  groundTruthAnnotation: AnnotationRecord | null;
  comparisonImage?: InfraImageRecord | null;
  comparisonAnnotation?: AnnotationRecord | null;
  families?: Array<'A_classification' | 'B_detection' | 'C_severity' | 'D_spatial' | 'E_comparison'>;
  variationIndex?: number;
  existingHashes?: Set<string>;
}): { tasks: GeneratedInfraTask[]; rejectedReasons: string[]; skippedDuplicates: number } {
  const { image, groundTruthAnnotation, comparisonImage, comparisonAnnotation } = params;
  const existingHashes = params.existingHashes || new Set<string>();
  const variation = params.variationIndex ?? 0;

  if (!groundTruthAnnotation || !groundTruthAnnotation.isGroundTruth || groundTruthAnnotation.status !== 'approved') {
    return {
      tasks: [],
      rejectedReasons: [`Image "${image.title}" does not have an approved human-verified ground truth annotation.`],
      skippedDuplicates: 0,
    };
  }

  const targetFamilies = params.families || ['A_classification', 'B_detection', 'C_severity', 'D_spatial'];
  const tasks: GeneratedInfraTask[] = [];
  const rejectedReasons: string[] = [];
  let skippedDuplicates = 0;

  const allCategoryOptions = Object.keys(INFRA_CATEGORY_DESCRIPTIONS);

  for (const family of targetFamilies) {
    if (family === 'A_classification') {
      const prompts = [
        'Classify the primary road or pedestrian infrastructure defect visible in this inspection image.',
        'Inspect the paved surface and pedestrian zone. Which official defect category best describes the verified anomaly?',
        'For municipal maintenance triage, select the primary infrastructure defect class shown.',
      ];
      const question = prompts[variation % prompts.length];
      const spec: TaskSpec = {
        width: image.width || 800,
        height: image.height || 600,
        category: 'infra_classification',
        seed: variation + 1,
        sourceImageId: image.id,
        taskFamily: 'A_classification',
        expectedCategory: groundTruthAnnotation.category,
      };
      const specHash = makeHash({ family, sourceImageId: image.id, category: groundTruthAnnotation.category, variation });
      if (existingHashes.has(specHash)) {
        skippedDuplicates++;
        continue;
      }
      existingHashes.add(specHash);
      tasks.push({
        title: `Task A · Classification · ${image.title}`,
        category: 'infra_classification',
        difficulty: image.qualityStatus === 'good' ? 'easy' : 'medium',
        question,
        groundTruth: groundTruthAnnotation.category,
        answerType: 'choice',
        options: allCategoryOptions,
        spec,
        svg: renderTaskThumbnailSvg(image.title, `Task Family A · Classification`),
        specHash,
        validationStatus: 'verified',
        validationNotes: `Derived from human-verified annotation ${groundTruthAnnotation.id} (v${groundTruthAnnotation.version}).`,
      });
    } else if (family === 'B_detection') {
      if (!groundTruthAnnotation.bboxes || groundTruthAnnotation.bboxes.length === 0) {
        rejectedReasons.push(`Task B (Detection) skipped for "${image.title}": missing verified bounding boxes.`);
        continue;
      }
      const prompts = [
        `Locate all visible "${groundTruthAnnotation.category}" defects using normalized [ymin, xmin, ymax, xmax] bounding boxes (0-1000 scale).`,
        'Return tight bounding boxes [ymin, xmin, ymax, xmax] on a 0-1000 coordinate grid for every infrastructure defect present.',
      ];
      const spec: TaskSpec = {
        width: image.width || 800,
        height: image.height || 600,
        category: 'infra_detection',
        seed: variation + 2,
        sourceImageId: image.id,
        taskFamily: 'B_detection',
        expectedBboxes: groundTruthAnnotation.bboxes,
        expectedCategory: groundTruthAnnotation.category,
      };
      const specHash = makeHash({ family, sourceImageId: image.id, bboxes: groundTruthAnnotation.bboxes, variation });
      if (existingHashes.has(specHash)) {
        skippedDuplicates++;
        continue;
      }
      existingHashes.add(specHash);
      tasks.push({
        title: `Task B · Detection · ${image.title}`,
        category: 'infra_detection',
        difficulty: groundTruthAnnotation.bboxes.length > 1 ? 'hard' : 'medium',
        question: prompts[variation % prompts.length],
        groundTruth: JSON.stringify(groundTruthAnnotation.bboxes),
        answerType: 'bbox_list',
        options: [],
        spec,
        svg: renderTaskThumbnailSvg(image.title, `Task Family B · ${groundTruthAnnotation.bboxes.length} Ground Truth Box(es)`),
        specHash,
        validationStatus: 'verified',
        validationNotes: `Verified ${groundTruthAnnotation.bboxes.length} bounding box(es) from human ground truth ${groundTruthAnnotation.id}.`,
      });
    } else if (family === 'C_severity') {
      const criteriaSummary = Object.values(SEVERITY_CRITERIA).join(' ');
      const question = `Estimate the infrastructure defect severity from 1 (Minor) to 5 (Critical) using these criteria: ${criteriaSummary}`;
      const spec: TaskSpec = {
        width: image.width || 800,
        height: image.height || 600,
        category: 'infra_severity',
        seed: variation + 3,
        sourceImageId: image.id,
        taskFamily: 'C_severity',
        expectedSeverity: groundTruthAnnotation.severity,
        expectedCategory: groundTruthAnnotation.category,
      };
      const specHash = makeHash({ family, sourceImageId: image.id, severity: groundTruthAnnotation.severity, variation });
      if (existingHashes.has(specHash)) {
        skippedDuplicates++;
        continue;
      }
      existingHashes.add(specHash);
      tasks.push({
        title: `Task C · Severity · ${image.title}`,
        category: 'infra_severity',
        difficulty: 'medium',
        question,
        groundTruth: String(groundTruthAnnotation.severity),
        answerType: 'number',
        options: ['1', '2', '3', '4', '5'],
        spec,
        svg: renderTaskThumbnailSvg(image.title, `Task Family C · Severity Scale 1-5`),
        specHash,
        validationStatus: 'verified',
        validationNotes: `Human-verified severity level ${groundTruthAnnotation.severity}/5.`,
      });
    } else if (family === 'D_spatial') {
      if (!groundTruthAnnotation.bboxes || groundTruthAnnotation.bboxes.length === 0) {
        rejectedReasons.push(`Task D (Spatial) skipped for "${image.title}": requires at least 1 verified defect box.`);
        continue;
      }
      const primary = groundTruthAnnotation.bboxes[0];
      const region = describeSpatialRegion(primary.ymin, primary.xmin, primary.ymax, primary.xmax);
      const question =
        groundTruthAnnotation.bboxes.length > 1
          ? `Identify the primary image region containing the largest "${primary.label}" defect and note how many distinct defect zones appear (${groundTruthAnnotation.bboxes.length} total).`
          : `In which image quadrant/region is the primary "${primary.label}" defect centered (e.g., upper-left, center region, lower-right)?`;
      const spec: TaskSpec = {
        width: image.width || 800,
        height: image.height || 600,
        category: 'infra_spatial',
        seed: variation + 4,
        sourceImageId: image.id,
        taskFamily: 'D_spatial',
        expectedSpatialRegion: region,
        expectedBboxes: groundTruthAnnotation.bboxes,
      };
      const specHash = makeHash({ family, sourceImageId: image.id, region, variation });
      if (existingHashes.has(specHash)) {
        skippedDuplicates++;
        continue;
      }
      existingHashes.add(specHash);
      tasks.push({
        title: `Task D · Spatial · ${image.title}`,
        category: 'infra_spatial',
        difficulty: 'medium',
        question,
        groundTruth: region,
        answerType: 'string',
        options: ['upper-left region', 'center region', 'lower-center region', 'lower-right region', 'upper-right region'],
        spec,
        svg: renderTaskThumbnailSvg(image.title, `Task Family D · Spatial Region: ${region}`),
        specHash,
        validationStatus: 'verified',
        validationNotes: `Spatial region "${region}" computed from verified coordinates [${primary.ymin},${primary.xmin},${primary.ymax},${primary.xmax}].`,
      });
    } else if (family === 'E_comparison') {
      if (!comparisonImage || !comparisonAnnotation || !comparisonAnnotation.isGroundTruth) {
        rejectedReasons.push(`Task E (Comparison) skipped: requires a second verified infrastructure image.`);
        continue;
      }
      if (comparisonImage.id === image.id) {
        rejectedReasons.push(`Task E (Comparison) rejected: cannot compare an image against itself.`);
        continue;
      }
      const diffs: string[] = [];
      if (groundTruthAnnotation.category !== comparisonAnnotation.category) {
        diffs.push(`Defect category changes from ${groundTruthAnnotation.category} to ${comparisonAnnotation.category}`);
      }
      if (groundTruthAnnotation.severity !== comparisonAnnotation.severity) {
        diffs.push(`Severity changes from ${groundTruthAnnotation.severity}/5 to ${comparisonAnnotation.severity}/5`);
      }
      if (diffs.length === 0) {
        diffs.push(`Both images exhibit ${groundTruthAnnotation.category} at severity ${groundTruthAnnotation.severity}/5 with distinct spatial geometry.`);
      }
      const spec: TaskSpec = {
        width: image.width || 800,
        height: image.height || 600,
        category: 'infra_comparison',
        seed: variation + 5,
        sourceImageId: image.id,
        comparisonImageId: comparisonImage.id,
        taskFamily: 'E_comparison',
        expectedCategory: comparisonAnnotation.category,
        expectedDifferences: diffs,
      };
      const specHash = makeHash({ family, img1: image.id, img2: comparisonImage.id, variation });
      if (existingHashes.has(specHash)) {
        skippedDuplicates++;
        continue;
      }
      existingHashes.add(specHash);
      tasks.push({
        title: `Task E · Comparison · ${image.title} vs ${comparisonImage.title}`,
        category: 'infra_comparison',
        difficulty: 'hard',
        question: `Compare Image 1 and Image 2. Identify the defect category in Image 2 (${comparisonAnnotation.category}) and explain the severity/structural difference relative to Image 1.`,
        groundTruth: comparisonAnnotation.category,
        answerType: 'string',
        options: allCategoryOptions,
        spec,
        svg: renderTaskThumbnailSvg(`${image.title} vs ${comparisonImage.title}`, `Task Family E · Pairwise Visual Comparison`),
        specHash,
        validationStatus: 'verified',
        validationNotes: `Pairwise comparison grounded in human GT annotations ${groundTruthAnnotation.id} and ${comparisonAnnotation.id}.`,
      });
    }
  }

  return { tasks, rejectedReasons, skippedDuplicates };
}
