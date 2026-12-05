import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  CopyCheck,
  Eye,
  GitCompare,
  Layers,
  Loader2,
  Search,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { INFRA_CATEGORY_LABELS } from '../i18n/translations';
import { api } from '../lib/api';
import { compressImageFile, createPreprocessedDataUrl } from '../lib/imageUtils';
import type {
  AnnotationRecord,
  DatasetRecord,
  DatasetSplit,
  InfraCategory,
  InfraImageRecord,
  InfraInspectionResult,
  ModelOption,
} from '../types';
import { BeginnerGuideCard } from './BeginnerGuideCard';
import { DragDropUploadZone } from './DragDropUploadZone';
import { VisionWorkspace } from './VisionWorkspace';

interface ImageIntelligenceViewProps {
  datasets: DatasetRecord[];
  models: ModelOption[];
  defaultModel: string;
  language: string;
  geminiConfigured: boolean;
  onRefresh: () => void;
}

const INFRA_CATS: InfraCategory[] = [
  'potholes',
  'road_cracks',
  'damaged_sidewalks',
  'blocked_pedestrian_ramps',
  'faded_road_markings',
  'surface_deterioration',
  'damaged_pedestrian_infrastructure',
];

const PAGE_SIZE = 8;

export function ImageIntelligenceView({
  datasets,
  models,
  defaultModel,
  language,
  geminiConfigured,
  onRefresh,
}: ImageIntelligenceViewProps) {
  const [tab, setTab] = useState<'infra' | 'vision10'>('infra');
  const [images, setImages] = useState<InfraImageRecord[]>([]);
  const [totalImages, setTotalImages] = useState(0);
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [sortBy, setSortBy] = useState<'created_at' | 'blur_score' | 'title'>('created_at');
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');
  const [page, setPage] = useState(0);
  const [loadingList, setLoadingList] = useState(true);

  const [selectedId, setSelectedId] = useState<string>('');
  const [compareId, setCompareId] = useState<string>('');
  const [compareMode, setCompareMode] = useState(false);

  const [annotations, setAnnotations] = useState<AnnotationRecord[]>([]);
  const [showOverlay, setShowOverlay] = useState<'both' | 'human' | 'ai' | 'none'>('both');
  const [preprocessContrast, setPreprocessContrast] = useState(false);
  const [preprocessGrayscale, setPreprocessGrayscale] = useState(false);
  const [preprocessedUrl, setPreprocessedUrl] = useState<string | null>(null);

  const [selectedDatasetId, setSelectedDatasetId] = useState('ds_road_pedestrian_infra');
  const [uploadCategory, setUploadCategory] = useState<InfraCategory>('potholes');
  const [uploadSplit, setUploadSplit] = useState<DatasetSplit>('train');
  const [uploading, setUploading] = useState(false);
  const [uploadMsg, setUploadMsg] = useState<string | null>(null);

  const [selectedModel, setSelectedModel] = useState(defaultModel);
  const [inspectPrompt, setInspectPrompt] = useState('');
  const [inspecting, setInspecting] = useState(false);
  const [inspectionResult, setInspectionResult] = useState<InfraInspectionResult | null>(null);
  const [similarityResult, setSimilarityResult] = useState<{
    exactShaMatch?: boolean;
    dhashSimilarityPct?: number;
    isNearDuplicate?: boolean;
    matches?: Array<{ imageId: string; title: string; category: InfraCategory; similarityPct: number; exactShaMatch: boolean }>;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchTerm.trim());
      setPage(0);
    }, 250);
    return () => clearTimeout(t);
  }, [searchTerm]);

  const loadImages = useCallback(
    async (signal?: AbortSignal) => {
      setLoadingList(true);
      try {
        const res = await api.getInfraImages(
          {
            datasetId: 'all',
            search: debouncedSearch || undefined,
            sortBy,
            sortDir,
            limit: PAGE_SIZE,
            offset: page * PAGE_SIZE,
          },
          signal,
        );
        setImages(res.images);
        setTotalImages(res.total);
        setSelectedId((prev) => {
          if (prev && res.images.some((i) => i.id === prev)) return prev;
          return res.images[0]?.id || '';
        });
        setCompareId((prev) => {
          if (prev && res.images.some((i) => i.id === prev)) return prev;
          return res.images[1]?.id || res.images[0]?.id || '';
        });
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Failed to load infrastructure images.');
      } finally {
        setLoadingList(false);
      }
    },
    [debouncedSearch, sortBy, sortDir, page],
  );

  useEffect(() => {
    const controller = new AbortController();
    loadImages(controller.signal);
    return () => controller.abort();
  }, [loadImages]);

  useEffect(() => {
    setSelectedModel(defaultModel);
  }, [defaultModel]);

  const activeImage = images.find((i) => i.id === selectedId) || null;
  const compareImage = images.find((i) => i.id === compareId) || null;

  useEffect(() => {
    if (!selectedId) {
      setAnnotations([]);
      return;
    }
    const controller = new AbortController();
    api
      .getImageAnnotationsDetail(selectedId, controller.signal)
      .then((res) => setAnnotations(res.annotations))
      .catch((err) => {
        if ((err as Error)?.name !== 'AbortError') setAnnotations([]);
      });
    setSimilarityResult(null);
    setInspectionResult(null);
    return () => controller.abort();
  }, [selectedId]);

  useEffect(() => {
    if (!activeImage) {
      setPreprocessedUrl(null);
      return;
    }
    if (!preprocessContrast && !preprocessGrayscale) {
      setPreprocessedUrl(null);
      return;
    }
    createPreprocessedDataUrl(activeImage.dataUrl, {
      contrastBoost: preprocessContrast ? 1.45 : 1,
      grayscale: preprocessGrayscale,
      sharpen: preprocessContrast,
    })
      .then(setPreprocessedUrl)
      .catch(() => setPreprocessedUrl(null));
  }, [activeImage, preprocessContrast, preprocessGrayscale]);

  const handleFilesSelected = async (files: File[]) => {
    if (files.length === 0) return;
    setUploading(true);
    setError(null);
    setUploadMsg(null);
    try {
      const payloadImages = [];
      for (const f of files.slice(0, 12)) {
        const comp = await compressImageFile(f);
        payloadImages.push({
          dataUrl: comp.dataUrl,
          mimeType: comp.mimeType,
          filename: f.name,
          title: f.name.replace(/\.[^.]+$/, ''),
          category: uploadCategory,
          split: uploadSplit,
          tags: [uploadCategory, 'field_upload'],
          clientMetrics: comp.clientMetrics,
        });
      }
      const res = await api.uploadInfraImages({
        datasetId: selectedDatasetId,
        images: payloadImages,
      });
      setUploadMsg(
        `Uploaded ${res.uploadedCount} photo(s) safely. We checked sharpness and duplicate matches (${res.duplicatesCount} near-duplicate found).`,
      );
      setPage(0);
      await loadImages();
      if (res.images[0]) setSelectedId(res.images[0].id);
      onRefresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? `Upload did not finish: ${err.message}. Please try PNG, JPG, or WEBP photos under the size limit.`
          : 'Could not upload your photos. Please try another PNG or JPG image.',
      );
    } finally {
      setUploading(false);
    }
  };

  const handleRunInspection = async () => {
    if (!activeImage) return;
    setInspecting(true);
    setError(null);
    try {
      const ids = compareMode && compareImage ? [activeImage.id, compareImage.id] : [activeImage.id];
      const res = await api.inspectInfraImages({
        imageIds: ids,
        model: selectedModel,
        prompt: inspectPrompt,
        language,
        saveAnnotation: !compareMode,
      });
      setInspectionResult(res.inspection);
      const detail = await api.getImageAnnotationsDetail(activeImage.id);
      setAnnotations(detail.annotations);
      await loadImages();
      onRefresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? `AI inspection could not run: ${err.message}. If you have not added an API key yet, check Settings.`
          : 'AI inspection could not finish. Please try again or check Settings.',
      );
    } finally {
      setInspecting(false);
    }
  };

  const handleCheckSimilarity = async () => {
    if (!activeImage) return;
    try {
      if (compareMode && compareImage) {
        const res = await api.checkImageSimilarity({ imageAId: activeImage.id, imageBId: compareImage.id });
        setSimilarityResult(res);
      } else {
        const res = await api.checkImageSimilarity({ targetImageId: activeImage.id, datasetId: 'all' });
        setSimilarityResult(res);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Similarity scan failed.');
    }
  };

  const humanGt = annotations.find((a) => a.source === 'human' && a.isGroundTruth && a.status === 'approved') || null;
  const latestAi = annotations.find((a) => a.source === 'ai_prediction') || null;
  const totalPages = Math.max(1, Math.ceil(totalImages / PAGE_SIZE));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">Advanced Image Intelligence Engine</h2>
          <p className="mt-1 text-sm text-slate-400">
            Multi-image upload, metadata &amp; blur quality diagnostics, dHash deduplication, preprocessing, and clear
            separation between AI predictions and human-verified ground truth.
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-slate-800 bg-[#0B1120] p-1">
          <button
            type="button"
            onClick={() => setTab('infra')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors ${
              tab === 'infra' ? 'bg-blue-600 text-white' : 'text-slate-300 hover:text-white'
            }`}
          >
            Infrastructure Engine
          </button>
          <button
            type="button"
            onClick={() => setTab('vision10')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors ${
              tab === 'vision10' ? 'bg-blue-600 text-white' : 'text-slate-300 hover:text-white'
            }`}
          >
            10-Mode Vision Lab
          </button>
        </div>
      </div>

      <BeginnerGuideCard
        featureName="Image Intelligence"
        whatIsIt="This tool looks at road and sidewalk photos. It checks if a photo is clear or blurry, spots duplicate photos, and lets an AI model point out damage."
        whyUseful="Clear photos help AI give better answers. Finding duplicate photos stops you from testing the same picture twice. Comparing AI guesses against human labels keeps results honest."
        steps={[
          'Choose a Dataset and damage category at the top, then click Multi-Image Upload to add photos (or pick a sample photo on the left).',
          'Check the photo quality strip below the image to see size, sharpness (Blur Score), and lighting.',
          'Optional: Turn on Contrast Boost or Compare Pair to view two photos side by side.',
          'Click Inspect Image with AI to let the AI draw boxes around damage. AI results stay separate from human-verified Ground Truth (the official answer key).',
        ]}
        example="A city intern uploads 5 street photos. Image Intelligence flags one blurry photo and one duplicate photo, then shows an orange AI box around a pothole next to the green human answer box."
        buttonGuides={[
          { button: 'Multi-Image Upload', effect: 'Saves your photos and automatically checks size, blur, and duplicates.' },
          { button: 'Compare Pair', effect: 'Lets you pick a second photo to view and compare side by side.' },
          { button: 'Overlays (Human GT / AI)', effect: 'Shows or hides green human boxes and orange AI guess boxes.' },
          { button: 'Contrast Boost / Grayscale', effect: 'Makes cracks easier to see without changing the original file.' },
          { button: 'Scan Similarity', effect: 'Checks if this photo looks almost identical to another photo (dHash fingerprint).' },
          { button: 'Inspect Image with AI', effect: 'Asks the AI model to find damage and save an unverified AI draft.' },
        ]}
      />

      {tab === 'vision10' ? (
        <VisionWorkspace
          models={models}
          defaultModel={defaultModel}
          language={language}
          geminiConfigured={geminiConfigured}
          onAnalysisSaved={onRefresh}
        />
      ) : (
        <div className="space-y-6">
          {/* Bulk Multi-Image Upload Bar */}
          <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-5">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1 min-w-[260px]">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Target Dataset</label>
                  <select
                    value={selectedDatasetId}
                    onChange={(e) => setSelectedDatasetId(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white"
                  >
                    {datasets.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Initial Category</label>
                  <select
                    value={uploadCategory}
                    onChange={(e) => setUploadCategory(e.target.value as InfraCategory)}
                    className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white"
                  >
                    {INFRA_CATS.map((c) => (
                      <option key={c} value={c}>
                        {INFRA_CATEGORY_LABELS[c]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Dataset Split</label>
                  <select
                    value={uploadSplit}
                    onChange={(e) => setUploadSplit(e.target.value as DatasetSplit)}
                    className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white"
                  >
                    <option value="train">train</option>
                    <option value="val">val</option>
                    <option value="test">test</option>
                  </select>
                </div>
              </div>

              <div className="flex-1 min-w-[260px]">
                <DragDropUploadZone
                  compact
                  accept="image/png,image/jpeg,image/webp"
                  allowedMimeTypes={['image/png', 'image/jpeg', 'image/webp']}
                  allowedExtensions={['.png', '.jpg', '.jpeg', '.webp']}
                  loading={uploading}
                  label="Drag & drop road/sidewalk photos here, or click to browse"
                  helperText="Supports 1–12 PNG, JPG, or WEBP photos. Checks sharpness, metadata & duplicates automatically."
                  onFilesSelected={handleFilesSelected}
                  onValidationError={(msg) => setError(`Unsupported or invalid file: ${msg}`)}
                />
              </div>
            </div>
            {uploadMsg && <p className="mt-3 text-xs text-emerald-400">{uploadMsg}</p>}
          </div>

          {error && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">{error}</div>
          )}

          {/* Gallery + Inspector Split */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Image Selector Sidebar */}
            <div className="lg:col-span-4 space-y-3">
              <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Field Images ({totalImages})
                  </h3>
                  <button
                    type="button"
                    onClick={() => setCompareMode((v) => !v)}
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium ${
                      compareMode
                        ? 'border-violet-500 bg-violet-500/15 text-violet-300'
                        : 'border-slate-700 text-slate-300 hover:text-white'
                    }`}
                  >
                    <GitCompare className="h-3.5 w-3.5" />
                    Compare Pair
                  </button>
                </div>

                {/* Search & Sort Controls */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="relative">
                    <Search className="h-3.5 w-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder="Search photos..."
                      aria-label="Search field images"
                      className="w-full rounded-lg border border-slate-700 bg-[#060913] pl-8 pr-2.5 py-1.5 text-xs text-white"
                    />
                  </div>
                  <select
                    value={`${sortBy}:${sortDir}`}
                    onChange={(e) => {
                      const [nextBy, nextDir] = e.target.value.split(':') as [
                        'created_at' | 'blur_score' | 'title',
                        'desc' | 'asc',
                      ];
                      setSortBy(nextBy);
                      setSortDir(nextDir);
                      setPage(0);
                    }}
                    aria-label="Sort field images"
                    className="rounded-lg border border-slate-700 bg-[#060913] px-2.5 py-1.5 text-xs text-white"
                  >
                    <option value="created_at:desc">Newest First</option>
                    <option value="created_at:asc">Oldest First</option>
                    <option value="blur_score:desc">Sharpest (Blur Score)</option>
                    <option value="blur_score:asc">Blurriest First</option>
                    <option value="title:asc">Title (A–Z)</option>
                  </select>
                </div>

                <div className="space-y-2 max-h-[500px] overflow-y-auto pr-1">
                  {loadingList ? (
                    <div className="py-8 text-center text-xs text-slate-400">Loading field images...</div>
                  ) : images.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-slate-700 p-4 text-center text-xs text-slate-400">
                      {debouncedSearch
                        ? `No photos match "${debouncedSearch}". Clear your search or upload a new photo above.`
                        : 'No photos uploaded yet. Drop PNG, JPG, or WEBP photos above to add your first road or sidewalk photo.'}
                    </div>
                  ) : (
                    images.map((img) => {
                      const isSelected = img.id === selectedId;
                      const isCmp = compareMode && img.id === compareId;
                      return (
                        <div
                          key={img.id}
                          className={`rounded-lg border p-2.5 transition-colors cursor-pointer ${
                            isSelected
                              ? 'border-blue-500 bg-blue-950/25'
                              : isCmp
                                ? 'border-violet-500 bg-violet-950/25'
                                : 'border-slate-800 bg-[#060913] hover:border-slate-700'
                          }`}
                          onClick={() => setSelectedId(img.id)}
                        >
                          <div className="flex items-center gap-3">
                            <img
                              src={img.dataUrl}
                              alt={img.title}
                              referrerPolicy="no-referrer"
                              className="h-14 w-16 rounded object-cover shrink-0 bg-slate-900"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-semibold text-white truncate">{img.title}</p>
                              <p className="text-[11px] text-slate-400 truncate">
                                {INFRA_CATEGORY_LABELS[img.category] || img.category} · {img.split}
                              </p>
                              <p className="mt-1 text-[11px] font-mono text-slate-400 tabular-nums">
                                {img.width}×{img.height} · Blur {img.blurScore} ·{' '}
                                <span className={img.hasGroundTruth ? 'text-emerald-400' : 'text-amber-300'}>
                                  {img.hasGroundTruth ? 'GT Verified' : 'Needs GT'}
                                </span>
                              </p>
                            </div>
                          </div>
                          {compareMode && !isSelected && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setCompareId(img.id);
                              }}
                              className="mt-2 w-full rounded border border-slate-700 py-1 text-[11px] text-violet-300 hover:bg-slate-800"
                            >
                              {isCmp ? 'Selected as Image 2' : 'Set as Image 2'}
                            </button>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Pagination Bar */}
                {totalImages > PAGE_SIZE && (
                  <div className="flex items-center justify-between pt-2 border-t border-slate-800 text-xs text-slate-400">
                    <button
                      type="button"
                      disabled={page === 0}
                      onClick={() => setPage((p) => Math.max(0, p - 1))}
                      className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-1 text-slate-300 hover:text-white disabled:opacity-40"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" /> Prev
                    </button>
                    <span className="font-mono tabular-nums">
                      Page {page + 1} / {totalPages}
                    </span>
                    <button
                      type="button"
                      disabled={page + 1 >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                      className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-1 text-slate-300 hover:text-white disabled:opacity-40"
                    >
                      Next <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Main Visual Canvas + Controls */}
            <div className="lg:col-span-8 space-y-5">
              {activeImage ? (
                <>
                  {/* Toolbar */}
                  <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold text-white">Overlays:</span>
                      {(['both', 'human', 'ai', 'none'] as const).map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => setShowOverlay(opt)}
                          className={`rounded-md px-2.5 py-1 border ${
                            showOverlay === opt
                              ? 'border-blue-500 bg-blue-600/20 text-blue-300'
                              : 'border-slate-700 text-slate-400 hover:text-white'
                          }`}
                        >
                          {opt === 'both'
                            ? 'Human GT + AI'
                            : opt === 'human'
                              ? 'Human GT Only'
                              : opt === 'ai'
                                ? 'AI Prediction Only'
                                : 'Clean Image'}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-xs">
                      <label className="inline-flex items-center gap-1.5 text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={preprocessContrast}
                          onChange={(e) => setPreprocessContrast(e.target.checked)}
                          className="rounded border-slate-700 bg-[#060913]"
                        />
                        <SlidersHorizontal className="h-3.5 w-3.5 text-blue-400" />
                        Contrast Boost
                      </label>
                      <label className="inline-flex items-center gap-1.5 text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={preprocessGrayscale}
                          onChange={(e) => setPreprocessGrayscale(e.target.checked)}
                          className="rounded border-slate-700 bg-[#060913]"
                        />
                        Grayscale
                      </label>
                    </div>
                  </div>

                  {/* Image Viewer(s) with SVG Bounding Box & Polygon Overlays */}
                  <div className={`grid gap-4 ${compareMode && compareImage ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1'}`}>
                    <div className="relative rounded-xl border border-slate-800 bg-[#060913] overflow-hidden">
                      <img
                        src={preprocessedUrl || activeImage.dataUrl}
                        alt={activeImage.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-auto max-h-[420px] object-contain mx-auto block"
                      />
                      <svg
                        viewBox="0 0 1000 1000"
                        preserveAspectRatio="none"
                        className="pointer-events-none absolute inset-0 h-full w-full"
                      >
                        {(showOverlay === 'both' || showOverlay === 'human') &&
                          humanGt?.polygons.map((p) => (
                            <polygon
                              key={p.id}
                              points={p.points.map((pt) => `${pt.x},${pt.y}`).join(' ')}
                              fill="rgba(16, 185, 129, 0.16)"
                              stroke="#10B981"
                              strokeWidth="4"
                            />
                          ))}
                        {(showOverlay === 'both' || showOverlay === 'human') &&
                          humanGt?.bboxes.map((b) => (
                            <g key={b.id}>
                              <rect
                                x={b.xmin}
                                y={b.ymin}
                                width={Math.max(4, b.xmax - b.xmin)}
                                height={Math.max(4, b.ymax - b.ymin)}
                                fill="none"
                                stroke="#10B981"
                                strokeWidth="5"
                              />
                              <text x={b.xmin + 8} y={Math.max(24, b.ymin - 8)} fill="#34D399" fontSize="24" fontWeight="700">
                                GT: {b.label}
                              </text>
                            </g>
                          ))}
                        {(showOverlay === 'both' || showOverlay === 'ai') &&
                          latestAi?.polygons.map((p) => (
                            <polygon
                              key={p.id}
                              points={p.points.map((pt) => `${pt.x},${pt.y}`).join(' ')}
                              fill="rgba(245, 158, 11, 0.14)"
                              stroke="#F59E0B"
                              strokeDasharray="10 6"
                              strokeWidth="4"
                            />
                          ))}
                        {(showOverlay === 'both' || showOverlay === 'ai') &&
                          latestAi?.bboxes.map((b) => (
                            <g key={b.id}>
                              <rect
                                x={b.xmin}
                                y={b.ymin}
                                width={Math.max(4, b.xmax - b.xmin)}
                                height={Math.max(4, b.ymax - b.ymin)}
                                fill="none"
                                stroke="#F59E0B"
                                strokeDasharray="12 6"
                                strokeWidth="5"
                              />
                              <text x={b.xmin + 8} y={Math.min(980, b.ymax + 24)} fill="#FBBF24" fontSize="22" fontWeight="700">
                                AI: {b.label} {b.confidence != null ? `(${Math.round(b.confidence * 100)}%)` : ''}
                              </text>
                            </g>
                          ))}
                      </svg>
                    </div>

                    {compareMode && compareImage && (
                      <div className="relative rounded-xl border border-violet-500/40 bg-[#060913] overflow-hidden">
                        <img
                          src={compareImage.dataUrl}
                          alt={compareImage.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-auto max-h-[420px] object-contain mx-auto block"
                        />
                        <div className="px-3 py-2 bg-[#0B1120] border-t border-slate-800 text-xs text-violet-300">
                          Image 2: {compareImage.title} ({INFRA_CATEGORY_LABELS[compareImage.category]})
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Metadata, Quality & Similarity Strip */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 rounded-xl border border-slate-800 bg-[#0B1120] p-4 text-xs">
                    <div>
                      <span className="text-slate-400 block">Resolution (Size)</span>
                      <span className="font-mono text-white font-semibold tabular-nums">
                        {activeImage.width} × {activeImage.height}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Sharpness (Blur Score)</span>
                      <span className="font-mono text-white font-semibold tabular-nums">
                        {activeImage.blurScore} · {activeImage.qualityStatus}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Brightness / Contrast</span>
                      <span className="font-mono text-white font-semibold tabular-nums">
                        {activeImage.brightness} / {activeImage.contrast}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Photo Fingerprint (dHash)</span>
                      <span className="font-mono text-blue-300">{activeImage.dhash}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Duplicate Check</span>
                      <button
                        type="button"
                        onClick={handleCheckSimilarity}
                        className="mt-0.5 inline-flex items-center gap-1 text-violet-400 hover:text-violet-300 font-medium"
                      >
                        <CopyCheck className="h-3.5 w-3.5" /> Scan Similarity
                      </button>
                    </div>
                  </div>

                  {similarityResult && (
                    <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-4 text-xs space-y-2">
                      <p className="font-semibold text-white">dHash Perceptual Similarity &amp; SHA-256 Check</p>
                      {similarityResult.dhashSimilarityPct !== undefined ? (
                        <p className="text-slate-300">
                          Pairwise dHash similarity:{' '}
                          <strong className="font-mono text-blue-300">{similarityResult.dhashSimilarityPct}%</strong> ·
                          Exact SHA-256 match: {similarityResult.exactShaMatch ? 'YES' : 'No'} · Near-duplicate:{' '}
                          {similarityResult.isNearDuplicate ? 'YES' : 'No'}
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {(similarityResult.matches || []).slice(0, 4).map((m) => (
                            <div key={m.imageId} className="rounded border border-slate-800 bg-[#060913] px-3 py-2 flex justify-between">
                              <span className="text-slate-300 truncate pr-2">{m.title}</span>
                              <span className="font-mono text-blue-300 tabular-nums">{m.similarityPct}%</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* AI Inspection Runner */}
                  <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 className="font-display text-base font-semibold text-white">
                          Run Multimodal AI Defect Inspection
                        </h3>
                        <p className="text-xs text-slate-400">
                          Saves outputs strictly as <span className="font-mono text-amber-300">ai_prediction</span> —
                          never promoted to verified Ground Truth without human review.
                        </p>
                      </div>
                      <select
                        value={selectedModel}
                        onChange={(e) => setSelectedModel(e.target.value)}
                        className="rounded-lg border border-slate-700 bg-[#060913] px-3 py-1.5 text-xs text-white"
                      >
                        {models.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label} ({m.provider})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-3">
                      <input
                        type="text"
                        value={inspectPrompt}
                        onChange={(e) => setInspectPrompt(e.target.value)}
                        placeholder={
                          compareMode
                            ? 'Optional comparison prompt (e.g., Compare pavement damage severity)...'
                            : 'Optional inspection focus (e.g., Detect ADA ramp obstruction & polygons)...'
                        }
                        className="flex-1 rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white"
                      />
                      <button
                        type="button"
                        disabled={inspecting}
                        onClick={handleRunInspection}
                        className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50 whitespace-nowrap"
                      >
                        {inspecting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                        {compareMode ? 'Compare Pair with AI' : 'Inspect Image with AI'}
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Tip: Clicking this button sends the photo to the selected AI model and draws orange guess boxes on the image. It does not change your official human Ground Truth.
                    </p>

                    {inspectionResult && (
                      <div className="rounded-lg border border-amber-500/30 bg-amber-950/15 p-4 space-y-2.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-amber-300">
                            AI Prediction ({inspectionResult.model}) · Confidence{' '}
                            {Math.round(inspectionResult.confidence * 100)}%
                          </span>
                          <span className="font-mono text-slate-400">{inspectionResult.latencyMs}ms</span>
                        </div>
                        {inspectionResult.isUncertain && (
                          <div className="flex items-center gap-2 text-rose-300">
                            <AlertTriangle className="h-3.5 w-3.5" />
                            <span>Low-confidence / uncertain prediction flagged by calibration threshold.</span>
                          </div>
                        )}
                        <div className="rounded border border-slate-800 bg-[#060913] p-3">
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block mb-1">
                            AI Scene Caption &amp; Visual Answer
                          </span>
                          <p className="text-slate-100 leading-relaxed">{inspectionResult.summary}</p>
                        </div>
                        <p className="text-slate-400">
                          Classification: <strong className="text-white">{inspectionResult.category}</strong> · Severity{' '}
                          <strong className="text-white">{inspectionResult.severity}/5</strong> · Boxes:{' '}
                          {inspectionResult.bboxes.length} · Polygons: {inspectionResult.polygons.length}
                        </p>
                        {inspectionResult.bboxes.length > 0 && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            {inspectionResult.bboxes.map((box, i) => (
                              <div
                                key={box.id || i}
                                className="rounded border border-slate-800 bg-[#060913] px-2.5 py-1.5 font-mono text-[11px] flex items-center justify-between gap-2"
                              >
                                <span className="text-amber-300 truncate">{box.label}</span>
                                <span className="text-slate-400 shrink-0 tabular-nums">
                                  [{box.ymin},{box.xmin},{box.ymax},{box.xmax}]
                                  {box.confidence != null ? ` · ${Math.round(box.confidence * 100)}%` : ''}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                        {inspectionResult.comparisonDifferences.length > 0 && (
                          <ul className="list-disc pl-4 text-slate-300 space-y-1">
                            {inspectionResult.comparisonDifferences.map((d, i) => (
                              <li key={i}>{d}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Side-by-Side Human Verified Ground Truth vs AI Prediction + Annotation History */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="rounded-xl border border-emerald-500/30 bg-[#0B1120] p-5 space-y-2">
                      <p className="text-xs font-semibold text-emerald-400">Human-Verified Ground Truth</p>
                      {humanGt ? (
                        <div className="text-xs space-y-1.5 text-slate-300">
                          <p>
                            Category: <strong className="text-white">{INFRA_CATEGORY_LABELS[humanGt.category]}</strong> ·
                            Severity <strong className="text-white">{humanGt.severity}/5</strong>
                          </p>
                          <p>
                            Annotator: {humanGt.annotatorName} · Version v{humanGt.version}
                          </p>
                          <p>
                            Boxes: {humanGt.bboxes.length} · Polygons: {humanGt.polygons.length}
                          </p>
                          <p className="text-slate-400">{humanGt.notes}</p>
                        </div>
                      ) : (
                        <p className="text-xs text-slate-400">
                          No approved human Ground Truth yet. Open Annotation Center to create and verify labels.
                        </p>
                      )}
                    </div>

                    <div className="rounded-xl border border-amber-500/30 bg-[#0B1120] p-5 space-y-2">
                      <p className="text-xs font-semibold text-amber-300">Latest AI Prediction (Unverified)</p>
                      {latestAi ? (
                        <div className="text-xs space-y-1.5 text-slate-300">
                          <p>
                            Category: <strong className="text-white">{INFRA_CATEGORY_LABELS[latestAi.category]}</strong> ·
                            Severity <strong className="text-white">{latestAi.severity}/5</strong>
                          </p>
                          <p>
                            Confidence: {Math.round(latestAi.confidence * 100)}% · {latestAi.annotatorName}
                          </p>
                          <p>
                            Boxes: {latestAi.bboxes.length} · Polygons: {latestAi.polygons.length}
                          </p>
                          <p className="text-slate-400">{latestAi.notes}</p>
                        </div>
                      ) : (
                        <p className="text-xs text-slate-400">
                          No AI inspection run on this image yet. Click Inspect Image with AI above.
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Annotation History Ledger */}
                  <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-5">
                    <div className="flex items-center gap-2 mb-3">
                      <Layers className="h-4 w-4 text-blue-400" />
                      <h3 className="text-sm font-semibold text-white">
                        Image Annotation History ({annotations.length})
                      </h3>
                    </div>
                    <div className="space-y-2 max-h-48 overflow-y-auto">
                      {annotations.map((a) => (
                        <div
                          key={a.id}
                          className="rounded-lg border border-slate-800 bg-[#060913] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div>
                            <span className={a.source === 'human' ? 'text-emerald-400 font-semibold' : 'text-amber-300 font-semibold'}>
                              {a.source === 'human' ? 'HUMAN' : 'AI PREDICTION'}
                            </span>
                            <span className="text-slate-400"> · v{a.version} · {a.annotatorName}</span>
                          </div>
                          <div className="font-mono text-slate-300">
                            {a.category} · Sev {a.severity}/5 · {a.status}
                            {a.isGroundTruth ? ' · GROUND TRUTH' : ''}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              ) : (
                <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-12 text-center text-sm text-slate-400 space-y-1.5">
                  <Eye className="h-8 w-8 mx-auto mb-2 text-slate-500" />
                  <p className="font-medium text-white">No photo selected yet</p>
                  <p className="text-xs text-slate-400">
                    Click any photo in the <strong className="text-slate-200">Field Images</strong> list on the left, or use{' '}
                    <strong className="text-slate-200">Multi-Image Upload</strong> above to add a new photo.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
