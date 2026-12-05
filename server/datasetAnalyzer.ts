import type { AnnotationRecord, InfraImageRecord } from './types.ts';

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

const ALL_INFRA_CATEGORIES = [
  'potholes',
  'road_cracks',
  'damaged_sidewalks',
  'blocked_pedestrian_ramps',
  'faded_road_markings',
  'surface_deterioration',
  'damaged_pedestrian_infrastructure',
];

export function analyzeDatasetBiasAndCoverage(
  datasetId: string,
  images: InfraImageRecord[],
  annotationsByImageId: Map<string, AnnotationRecord[]>,
): DatasetBiasReport {
  const totalImages = images.length;
  const catCounts = new Map<string, number>();
  const splitCounts = new Map<string, number>([
    ['train', 0],
    ['val', 0],
    ['test', 0],
  ]);
  const qualityCounts = new Map<string, number>([
    ['good', 0],
    ['blurry', 0],
    ['low_light', 0],
  ]);

  let missingGroundTruthCount = 0;
  let duplicateImagesCount = 0;

  for (const img of images) {
    catCounts.set(img.category, (catCounts.get(img.category) || 0) + 1);
    splitCounts.set(img.split, (splitCounts.get(img.split) || 0) + 1);
    qualityCounts.set(img.qualityStatus, (qualityCounts.get(img.qualityStatus) || 0) + 1);
    if (img.isDuplicate) duplicateImagesCount++;

    const anns = annotationsByImageId.get(img.id) || [];
    const hasApprovedGt = anns.some((a) => a.isGroundTruth && a.status === 'approved');
    if (!hasApprovedGt) missingGroundTruthCount++;
  }

  const classDistribution = Array.from(catCounts.entries())
    .map(([category, count]) => ({
      category,
      count,
      percentage: totalImages > 0 ? Number(((count / totalImages) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.count - a.count);

  const nonZeroCounts = classDistribution.map((c) => c.count).filter((c) => c > 0);
  const maxCount = nonZeroCounts.length > 0 ? Math.max(...nonZeroCounts) : 0;
  const minCount = nonZeroCounts.length > 0 ? Math.min(...nonZeroCounts) : 0;
  const imbalanceRatio = minCount > 0 ? Number((maxCount / minCount).toFixed(2)) : 0;

  const coverageLimitations: string[] = [];
  if (totalImages === 0) {
    coverageLimitations.push('Dataset currently contains 0 infrastructure images.');
  } else {
    const missingClasses = ALL_INFRA_CATEGORIES.filter((c) => !catCounts.has(c));
    if (missingClasses.length > 0) {
      coverageLimitations.push(`Unrepresented defect classes: ${missingClasses.join(', ')}.`);
    }
    if (imbalanceRatio > 2.5) {
      coverageLimitations.push(`Class imbalance ratio is ${imbalanceRatio}:1 across populated categories.`);
    }
    if (missingGroundTruthCount > 0) {
      coverageLimitations.push(`${missingGroundTruthCount} image(s) lack approved human ground-truth annotations.`);
    }
    if ((splitCounts.get('test') || 0) === 0) {
      coverageLimitations.push('No images assigned to the held-out "test" split.');
    }
    const blurryCount = qualityCounts.get('blurry') || 0;
    const lowLightCount = qualityCounts.get('low_light') || 0;
    if (blurryCount === 0 && lowLightCount === 0) {
      coverageLimitations.push('Dataset lacks degraded-visibility samples (blurry or low-light) for robustness stress testing.');
    }
    if (duplicateImagesCount > 0) {
      coverageLimitations.push(`${duplicateImagesCount} duplicate image(s) detected; deduplicate before final benchmarking.`);
    }
  }

  return {
    datasetId,
    totalImages,
    classDistribution,
    splitDistribution: Array.from(splitCounts.entries()).map(([split, count]) => ({
      split,
      count,
      percentage: totalImages > 0 ? Number(((count / totalImages) * 100).toFixed(1)) : 0,
    })),
    qualityDistribution: Array.from(qualityCounts.entries()).map(([status, count]) => ({ status, count })),
    imbalanceRatio,
    missingGroundTruthCount,
    duplicateImagesCount,
    coverageLimitations,
  };
}
