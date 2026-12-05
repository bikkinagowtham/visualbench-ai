import { AlertTriangle, ChevronLeft, ChevronRight, Download, GitBranch, Plus, Search, Tag } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { INFRA_CATEGORY_LABELS } from '../i18n/translations';
import { api } from '../lib/api';
import { compressImageFile } from '../lib/imageUtils';
import type { DatasetBiasReport, DatasetRecord, DatasetSplit, InfraCategory, InfraImageRecord } from '../types';
import { BeginnerGuideCard } from './BeginnerGuideCard';
import { DatasetExplorerView } from './DatasetExplorerView';
import { DragDropUploadZone } from './DragDropUploadZone';

interface DatasetStudioViewProps {
  datasets: DatasetRecord[];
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

const STUDIO_PAGE_SIZE = 10;

export function DatasetStudioView({ datasets, onRefresh }: DatasetStudioViewProps) {
  const [tab, setTab] = useState<'studio' | 'tasks'>('studio');
  const [selectedDsId, setSelectedDsId] = useState(datasets[0]?.id || 'ds_road_pedestrian_infra');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [splitFilter, setSplitFilter] = useState('all');
  const [qualityFilter, setQualityFilter] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [sortBy, setSortBy] = useState<'created_at' | 'blur_score' | 'title'>('created_at');
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');
  const [page, setPage] = useState(0);

  const [images, setImages] = useState<InfraImageRecord[]>([]);
  const [totalImages, setTotalImages] = useState(0);
  const [biasReport, setBiasReport] = useState<DatasetBiasReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  // New dataset modal state
  const [showNewDs, setShowNewDs] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');

  // Tag input per image
  const [editingTagId, setEditingTagId] = useState<string | null>(null);
  const [tagInput, setTagInput] = useState('');

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchTerm.trim());
      setPage(0);
    }, 250);
    return () => clearTimeout(t);
  }, [searchTerm]);

  const loadStudio = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      try {
        const [imgsRes, biasRes] = await Promise.all([
          api.getInfraImages(
            {
              datasetId: selectedDsId,
              category: categoryFilter,
              split: splitFilter,
              qualityStatus: qualityFilter,
              search: debouncedSearch || undefined,
              sortBy,
              sortDir,
              limit: STUDIO_PAGE_SIZE,
              offset: page * STUDIO_PAGE_SIZE,
            },
            signal,
          ),
          api.getDatasetBias(selectedDsId === 'all' ? 'ds_road_pedestrian_infra' : selectedDsId, signal),
        ]);
        setImages(imgsRes.images);
        setTotalImages(imgsRes.total);
        setBiasReport(biasRes.biasReport);
        setErrorMsg(null);
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        setErrorMsg(err instanceof Error ? err.message : 'Failed to load dataset studio records.');
      } finally {
        setLoading(false);
      }
    },
    [selectedDsId, categoryFilter, splitFilter, qualityFilter, debouncedSearch, sortBy, sortDir, page],
  );

  useEffect(() => {
    const controller = new AbortController();
    loadStudio(controller.signal);
    return () => controller.abort();
  }, [loadStudio]);

  const activeDataset = datasets.find((d) => d.id === selectedDsId);

  const handleCreateDataset = async () => {
    if (newName.trim().length < 2) {
      setErrorMsg('Please enter a dataset name (at least 2 characters).');
      return;
    }
    setErrorMsg(null);
    try {
      const res = await api.createDataset({
        name: newName,
        description: newDesc || 'Road and pedestrian infrastructure inspection corpus.',
        domain: 'Road & Pedestrian Infrastructure',
        language: 'en',
      });
      setNewName('');
      setNewDesc('');
      setShowNewDs(false);
      setSelectedDsId(res.dataset.id);
      setPage(0);
      setStatusMsg(`Created dataset "${res.dataset.name}" (v1).`);
      onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not create dataset.');
    }
  };

  const handleBumpVersion = async () => {
    if (!selectedDsId || selectedDsId === 'all') return;
    setErrorMsg(null);
    try {
      const res = await api.bumpDatasetVersion(selectedDsId);
      setStatusMsg(`Dataset ${selectedDsId} incremented to version v${res.version}.`);
      onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not bump dataset version.');
    }
  };

  const handleFilesSelected = async (files: File[]) => {
    if (files.length === 0) return;
    setUploading(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const payloadImages = [];
      for (const f of files.slice(0, 12)) {
        const comp = await compressImageFile(f);
        payloadImages.push({
          dataUrl: comp.dataUrl,
          mimeType: comp.mimeType,
          filename: f.name,
          title: f.name.replace(/\.[^.]+$/, ''),
          category: (categoryFilter !== 'all' ? categoryFilter : 'potholes') as InfraCategory,
          split: (splitFilter !== 'all' ? splitFilter : 'train') as DatasetSplit,
          tags: ['dataset_studio_upload'],
          clientMetrics: comp.clientMetrics,
        });
      }
      const res = await api.uploadInfraImages({
        datasetId: selectedDsId === 'all' ? 'ds_road_pedestrian_infra' : selectedDsId,
        images: payloadImages,
      });
      setStatusMsg(
        `Added ${res.uploadedCount} photo(s) to this dataset (${res.duplicatesCount} near-duplicate photo flagged).`,
      );
      setPage(0);
      await loadStudio();
      onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not upload selected images.');
    } finally {
      setUploading(false);
    }
  };

  const handleUpdateImage = async (id: string, patch: { split?: DatasetSplit; category?: InfraCategory; tags?: string[] }) => {
    setErrorMsg(null);
    try {
      await api.updateInfraImage(id, patch);
      await loadStudio();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update image record.');
    }
  };

  const handleSaveTags = async (img: InfraImageRecord) => {
    const nextTags = tagInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    await handleUpdateImage(img.id, { tags: nextTags });
    setEditingTagId(null);
  };

  const totalPages = Math.max(1, Math.ceil(totalImages / STUDIO_PAGE_SIZE));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">Dataset Intelligence Center</h2>
          <p className="mt-1 text-sm text-slate-400">
            Manage real-world image splits, tags, dataset versioning, duplicate detection, and Class/Coverage Bias
            analytics.
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-slate-800 bg-[#0B1120] p-1">
          <button
            type="button"
            onClick={() => setTab('studio')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium ${
              tab === 'studio' ? 'bg-blue-600 text-white' : 'text-slate-300 hover:text-white'
            }`}
          >
            Image Studio &amp; Bias Analyzer
          </button>
          <button
            type="button"
            onClick={() => setTab('tasks')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium ${
              tab === 'tasks' ? 'bg-blue-600 text-white' : 'text-slate-300 hover:text-white'
            }`}
          >
            Task Corpus Explorer
          </button>
        </div>
      </div>

      <BeginnerGuideCard
        featureName="Dataset Studio"
        whatIsIt="This is your folder manager for photos. It organizes photos into datasets (photo collections), assigns Train/Val/Test groups, and warns you if some damage types are missing."
        whyUseful="If a dataset mostly has potholes and almost no faded crosswalks, an AI test will be unfair. The Bias Analyzer spots these gaps before you run experiments."
        steps={[
          'Pick a dataset from the top dropdown, or click New Dataset to start a fresh collection.',
          'Click Bulk Image Import to add photos into the selected dataset.',
          'Assign each photo a Category (type of damage) and Split: Train (practice), Val (check), or Test (final exam).',
          'Read the Dataset Bias & Coverage Analyzer below to see if any damage type or test split is missing.',
        ]}
        example="A teacher creates a 'Campus Sidewalks' dataset, adds 10 sidewalk photos, puts 3 in the Test split, and sees a warning that blurry night photos are still missing."
        buttonGuides={[
          { button: 'New Dataset', effect: 'Opens a quick form to create a brand-new named photo collection.' },
          { button: 'Bump Version', effect: 'Saves a higher version number (like v2) after you add or edit photos.' },
          { button: 'Bulk Image Import', effect: 'Uploads multiple photos from your device into the selected dataset.' },
          { button: 'JSON / CSV', effect: 'Downloads the dataset list as a developer file (JSON) or spreadsheet (CSV).' },
        ]}
      />

      {tab === 'tasks' ? (
        <DatasetExplorerView datasets={datasets} onRefresh={onRefresh} />
      ) : (
        <div className="space-y-6">
          {/* Controls Bar */}
          <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <select
                  value={selectedDsId}
                  onChange={(e) => setSelectedDsId(e.target.value)}
                  className="rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white"
                >
                  {datasets.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} (v{d.version} · {d.imageCount} imgs · {d.taskCount} tasks)
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setShowNewDs((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-200 hover:bg-slate-800"
                >
                  <Plus className="h-3.5 w-3.5" /> New Dataset
                </button>
                <button
                  type="button"
                  onClick={handleBumpVersion}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-200 hover:bg-slate-800"
                >
                  <GitBranch className="h-3.5 w-3.5 text-violet-400" /> Bump Version (v{activeDataset?.version ?? 1})
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={`/api/datasets/${selectedDsId}/export?format=json`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-200 hover:bg-slate-800"
                >
                  <Download className="h-3.5 w-3.5" /> JSON
                </a>
                <a
                  href={`/api/datasets/${selectedDsId}/export?format=csv`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-200 hover:bg-slate-800"
                >
                  <Download className="h-3.5 w-3.5" /> CSV
                </a>
              </div>
            </div>

            <DragDropUploadZone
              compact
              accept="image/png,image/jpeg,image/webp"
              allowedMimeTypes={['image/png', 'image/jpeg', 'image/webp']}
              allowedExtensions={['.png', '.jpg', '.jpeg', '.webp']}
              loading={uploading}
              label="Bulk Image Import: Drag & drop PNG/JPG/WEBP photos here, or click to select"
              helperText="Adds up to 12 photos directly into the selected dataset and checks blur & duplicate hashes."
              onFilesSelected={handleFilesSelected}
              onValidationError={(msg) => setErrorMsg(`Invalid upload: ${msg}`)}
            />

            {showNewDs && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-slate-800">
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Dataset Name"
                  className="rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white"
                />
                <input
                  type="text"
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="Description / Domain scope"
                  className="rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white"
                />
                <button
                  type="button"
                  onClick={handleCreateDataset}
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
                >
                  Create Dataset
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-3 border-t border-slate-800/80">
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search title or tag..."
                  aria-label="Search dataset images"
                  className="w-full rounded-lg border border-slate-700 bg-[#060913] pl-8 pr-3 py-2 text-xs text-white"
                />
              </div>
              <select
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value);
                  setPage(0);
                }}
                className="rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white"
              >
                <option value="all">All Categories</option>
                {INFRA_CATS.map((c) => (
                  <option key={c} value={c}>
                    {INFRA_CATEGORY_LABELS[c]}
                  </option>
                ))}
              </select>
              <select
                value={splitFilter}
                onChange={(e) => {
                  setSplitFilter(e.target.value);
                  setPage(0);
                }}
                className="rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white"
              >
                <option value="all">All Splits (train / val / test)</option>
                <option value="train">train</option>
                <option value="val">val</option>
                <option value="test">test</option>
              </select>
              <select
                value={qualityFilter}
                onChange={(e) => {
                  setQualityFilter(e.target.value);
                  setPage(0);
                }}
                className="rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white"
              >
                <option value="all">All Quality Levels</option>
                <option value="good">good</option>
                <option value="blurry">blurry</option>
                <option value="low_light">low_light</option>
              </select>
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
                aria-label="Sort dataset images"
                className="rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white"
              >
                <option value="created_at:desc">Sort: Newest First</option>
                <option value="created_at:asc">Sort: Oldest First</option>
                <option value="blur_score:desc">Sort: Sharpest</option>
                <option value="blur_score:asc">Sort: Blurriest</option>
                <option value="title:asc">Sort: Title (A–Z)</option>
              </select>
            </div>
            <p className="text-[11px] text-slate-400">
              Tip: Splits organize how photos are used — <strong className="text-slate-200">train</strong> (practice),{' '}
              <strong className="text-slate-200">val</strong> (mid-check), and <strong className="text-slate-200">test</strong> (final exam).
            </p>
            {errorMsg && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">
                {errorMsg}
              </div>
            )}
            {statusMsg && <p className="text-xs text-emerald-400">{statusMsg}</p>}
          </div>

          {/* Dataset Bias & Coverage Analyzer */}
          {biasReport && (
            <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h3 className="font-display text-base font-semibold text-white">
                    Dataset Bias &amp; Coverage Analyzer
                  </h3>
                  <p className="text-xs text-slate-400">
                    Automatic diagnostic audit across class balance, split stratification, missing GT, and duplicate
                    images.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-4 text-xs font-mono">
                  <span className="text-slate-300" title="Total photos in this dataset">
                    Photos: <strong className="text-white">{biasReport.totalImages}</strong>
                  </span>
                  <span className="text-slate-300" title="Ratio of largest category to smallest category">
                    Balance Ratio: <strong className="text-blue-400">{biasReport.imbalanceRatio}:1</strong>
                  </span>
                  <span className="text-slate-300" title="Photos that still need a human Ground Truth answer">
                    Needs Human GT: <strong className="text-amber-300">{biasReport.missingGroundTruthCount}</strong>
                  </span>
                  <span className="text-slate-300" title="Photos that match another photo closely">
                    Duplicates: <strong className="text-rose-400">{biasReport.duplicateImagesCount}</strong>
                  </span>
                </div>
              </div>
              <p className="text-[11px] text-slate-400">
                Simple guide: A <strong className="text-slate-200">Balance Ratio</strong> close to 1:1 means every damage type has a similar number of photos. <strong className="text-slate-200">Needs Human GT</strong> shows how many photos still need a human answer key.
              </p>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-6 h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={biasReport.classDistribution}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                      <XAxis dataKey="category" stroke="#94A3B8" fontSize={10} />
                      <YAxis stroke="#94A3B8" fontSize={11} allowDecimals={false} />
                      <Tooltip
                        contentStyle={{ backgroundColor: '#060913', border: '1px solid #334155', fontSize: 12 }}
                      />
                      <Bar dataKey="count" fill="#3B82F6" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                <div className="lg:col-span-6 space-y-3">
                  <div className="grid grid-cols-3 gap-3">
                    {biasReport.splitDistribution.map((s) => (
                      <div key={s.split} className="rounded-lg border border-slate-800 bg-[#060913] p-3">
                        <span className="text-[11px] uppercase text-slate-400">{s.split} split</span>
                        <p className="mt-1 font-mono text-lg font-semibold text-white tabular-nums">
                          {s.count} <span className="text-xs text-slate-400">({s.percentage}%)</span>
                        </p>
                      </div>
                    ))}
                  </div>
                  <div className="rounded-lg border border-amber-500/30 bg-amber-950/15 p-3.5 space-y-1.5">
                    <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      <span>Detected Coverage Limitations</span>
                    </div>
                    {biasReport.coverageLimitations.length === 0 ? (
                      <p className="text-xs text-emerald-400">Zero major coverage gaps detected.</p>
                    ) : (
                      <ul className="list-disc pl-4 text-xs text-slate-300 space-y-1">
                        {biasReport.coverageLimitations.map((lim, i) => (
                          <li key={i}>{lim}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Image Records Table */}
          <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-base font-semibold text-white">
                Dataset Images ({totalImages})
              </h3>
              {totalImages > STUDIO_PAGE_SIZE && (
                <div className="flex items-center gap-2 text-xs text-slate-400">
                  <button
                    type="button"
                    disabled={page === 0}
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                    className="inline-flex items-center gap-1 rounded border border-slate-700 px-2.5 py-1 text-slate-300 hover:text-white disabled:opacity-40"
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
                    className="inline-flex items-center gap-1 rounded border border-slate-700 px-2.5 py-1 text-slate-300 hover:text-white disabled:opacity-40"
                  >
                    Next <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
            {loading ? (
              <p className="text-xs text-slate-400">Loading dataset photos...</p>
            ) : images.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-700 p-6 text-center text-xs text-slate-400">
                No photos match your selected dataset or filters yet. Try switching filters to <strong className="text-white">All</strong> or drop photos into <strong className="text-white">Bulk Image Import</strong> above.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400">
                      <th className="pb-2.5 font-medium">Preview</th>
                      <th className="pb-2.5 font-medium">Title / Quality</th>
                      <th className="pb-2.5 font-medium">Category</th>
                      <th className="pb-2.5 font-medium">Split</th>
                      <th className="pb-2.5 font-medium">Ground Truth</th>
                      <th className="pb-2.5 font-medium">Tags</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {images.map((img) => (
                      <tr key={img.id} className="hover:bg-slate-800/20">
                        <td className="py-3 pr-3">
                          <img
                            src={img.dataUrl}
                            alt={img.title}
                            referrerPolicy="no-referrer"
                            className="h-12 w-16 rounded object-cover bg-slate-900"
                          />
                        </td>
                        <td className="py-3 pr-3">
                          <p className="font-medium text-white">{img.title}</p>
                          <p className="font-mono text-[11px] text-slate-400">
                            {img.width}×{img.height} · Blur {img.blurScore} · {img.qualityStatus}
                            {img.isDuplicate ? ' · DUPLICATE' : ''}
                          </p>
                        </td>
                        <td className="py-3 pr-3">
                          <select
                            value={img.category}
                            onChange={(e) => handleUpdateImage(img.id, { category: e.target.value as InfraCategory })}
                            className="rounded border border-slate-700 bg-[#060913] px-2 py-1 text-xs text-slate-200"
                          >
                            {INFRA_CATS.map((c) => (
                              <option key={c} value={c}>
                                {INFRA_CATEGORY_LABELS[c]}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-3 pr-3">
                          <select
                            value={img.split}
                            onChange={(e) => handleUpdateImage(img.id, { split: e.target.value as DatasetSplit })}
                            className="rounded border border-slate-700 bg-[#060913] px-2 py-1 text-xs text-slate-200"
                          >
                            <option value="train">train</option>
                            <option value="val">val</option>
                            <option value="test">test</option>
                          </select>
                        </td>
                        <td className="py-3 pr-3 font-mono">
                          <span className={img.hasGroundTruth ? 'text-emerald-400' : 'text-amber-300'}>
                            {img.hasGroundTruth ? 'Verified GT' : 'Pending GT'}
                          </span>
                        </td>
                        <td className="py-3">
                          {editingTagId === img.id ? (
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={tagInput}
                                onChange={(e) => setTagInput(e.target.value)}
                                className="w-36 rounded border border-slate-700 bg-[#060913] px-2 py-1 text-xs text-white"
                              />
                              <button
                                type="button"
                                onClick={() => handleSaveTags(img)}
                                className="rounded bg-blue-600 px-2 py-1 text-[11px] text-white"
                              >
                                Save
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingTagId(img.id);
                                setTagInput(img.tags.join(', '));
                              }}
                              className="inline-flex items-center gap-1 text-slate-300 hover:text-white"
                            >
                              <Tag className="h-3 w-3 text-blue-400" />
                              <span>{img.tags.join(', ') || 'Add tags'}</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
