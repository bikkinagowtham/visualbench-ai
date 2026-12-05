import { AlertTriangle, CheckCircle2, Download, Loader2, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { CATEGORY_LABELS, INFRA_CATEGORY_LABELS } from '../i18n/translations';
import { api } from '../lib/api';
import type { DatasetRecord, InfraImageRecord, TaskRecord } from '../types';
import { BeginnerGuideCard } from './BeginnerGuideCard';
import { TaskGeneratorView } from './TaskGeneratorView';

interface TaskFactoryViewProps {
  datasets: DatasetRecord[];
  onRefresh: () => void;
}

const TASK_FAMILIES: Array<{
  id: 'A_classification' | 'B_detection' | 'C_severity' | 'D_spatial' | 'E_comparison';
  title: string;
  desc: string;
}> = [
  { id: 'A_classification', title: 'Task A · Classification', desc: 'Identify defect category from 7 infrastructure classes.' },
  { id: 'B_detection', title: 'Task B · Object Detection', desc: 'Predict normalized [ymin,xmin,ymax,xmax] bounding boxes.' },
  { id: 'C_severity', title: 'Task C · Severity Estimation', desc: 'Estimate severity 1–5 using documented civil criteria.' },
  { id: 'D_spatial', title: 'Task D · Spatial Reasoning', desc: 'Identify affected quadrant/region and defect relationships.' },
  { id: 'E_comparison', title: 'Task E · Visual Comparison', desc: 'Compare two verified images and identify changes.' },
];

export function TaskFactoryView({ datasets, onRefresh }: TaskFactoryViewProps) {
  const [tab, setTab] = useState<'factory' | 'parametric'>('factory');
  const [datasetId, setDatasetId] = useState('ds_road_pedestrian_infra');
  const [images, setImages] = useState<InfraImageRecord[]>([]);
  const [selectedImageIds, setSelectedImageIds] = useState<string[]>([]);
  const [selectedFamilies, setSelectedFamilies] = useState<
    Array<'A_classification' | 'B_detection' | 'C_severity' | 'D_spatial' | 'E_comparison'>
  >(['A_classification', 'B_detection', 'C_severity', 'D_spatial', 'E_comparison']);
  const [variationIndex, setVariationIndex] = useState(0);

  const [generating, setGenerating] = useState(false);
  const [createdTasks, setCreatedTasks] = useState<TaskRecord[]>([]);
  const [rejectedReasons, setRejectedReasons] = useState<string[]>([]);
  const [skippedDuplicates, setSkippedDuplicates] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.getInfraImages({ datasetId }).then((res) => {
      setImages(res.images);
      setSelectedImageIds(res.images.map((i) => i.id));
    });
  }, [datasetId]);

  const toggleFamily = (id: (typeof TASK_FAMILIES)[number]['id']) => {
    setSelectedFamilies((prev) => (prev.includes(id) ? prev.filter((f) => f !== id) : [...prev, id]));
  };

  const toggleImage = (id: string) => {
    setSelectedImageIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleGenerate = async () => {
    if (selectedFamilies.length === 0) {
      setError('Please check at least one question type (Task A to E) before generating tasks.');
      return;
    }
    if (selectedImageIds.length === 0) {
      setError('Please select at least one photo from the Source Images list on the right.');
      return;
    }
    setGenerating(true);
    setError(null);
    try {
      const res = await api.generateInfraTasks({
        datasetId,
        imageIds: selectedImageIds,
        families: selectedFamilies,
        variationIndex,
      });
      setCreatedTasks(res.tasks);
      setRejectedReasons(res.rejectedReasons);
      setSkippedDuplicates(res.skippedDuplicates);
      setVariationIndex((v) => v + 1);
      onRefresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? `Could not create tasks: ${err.message}`
          : 'Could not generate tasks. Please check that your dataset has photos with approved human labels.',
      );
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">Visual Task Factory</h2>
          <p className="mt-1 text-sm text-slate-400">
            Automated pipeline converting human-verified infrastructure images into verifiable Task Families A–E with
            versioning, duplicate prevention, and JSON export.
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-slate-800 bg-[#0B1120] p-1">
          <button
            type="button"
            onClick={() => setTab('factory')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium ${
              tab === 'factory' ? 'bg-blue-600 text-white' : 'text-slate-300 hover:text-white'
            }`}
          >
            Infrastructure Task Factory (A–E)
          </button>
          <button
            type="button"
            onClick={() => setTab('parametric')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium ${
              tab === 'parametric' ? 'bg-blue-600 text-white' : 'text-slate-300 hover:text-white'
            }`}
          >
            Parametric Generator (8 Modes)
          </button>
        </div>
      </div>

      <BeginnerGuideCard
        featureName="Task Factory"
        whatIsIt="Task Factory turns your human-checked photos into automatic quiz questions (called Tasks A through E) that test an AI model's skills."
        whyUseful="Instead of typing hundreds of test questions yourself, Task Factory builds fair, repeatable questions and skips duplicates or unverified photos automatically."
        steps={[
          'Choose a Source Dataset that contains photos with approved human labels (shown as GT Ready).',
          'Check which question types you want (Task A = Name the problem, B = Find box location, C = Rate severity 1–5, D = Location region, E = Compare two photos).',
          'Pick which photos to include on the right side.',
          'Click Generate Verified Tasks to build the questions and save them to your dataset.',
        ]}
        example="You select a verified photo of a faded crosswalk. Task Factory creates 5 tests: naming the issue ('faded_road_markings'), drawing its box, rating its severity, naming its region, and comparing it with a pothole photo."
        buttonGuides={[
          { button: 'Generate Verified Tasks', effect: 'Creates new quiz questions from selected GT Ready photos and skips duplicates.' },
          { button: 'Export JSON', effect: 'Downloads all generated quiz tasks and image details as a JSON file.' },
          { button: 'Select All / Deselect All', effect: 'Quickly checks or unchecks all photos in the current dataset.' },
        ]}
      />

      {tab === 'parametric' ? (
        <TaskGeneratorView datasets={datasets} onTasksCreated={onRefresh} />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Configuration */}
            <div className="lg:col-span-5 rounded-xl border border-slate-800 bg-[#0B1120] p-6 space-y-5">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Source Dataset</label>
                <select
                  value={datasetId}
                  onChange={(e) => setDatasetId(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white"
                >
                  {datasets.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.imageCount} images)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <p className="text-xs font-medium text-slate-300 mb-2">Task Families to Synthesize</p>
                <div className="space-y-2">
                  {TASK_FAMILIES.map((fam) => (
                    <label
                      key={fam.id}
                      className="flex items-start gap-2.5 rounded-lg border border-slate-800 bg-[#060913] p-2.5 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={selectedFamilies.includes(fam.id)}
                        onChange={() => toggleFamily(fam.id)}
                        className="mt-0.5 rounded border-slate-700 bg-[#060913]"
                      />
                      <span className="text-xs">
                        <strong className="block text-white">{fam.title}</strong>
                        <span className="text-slate-400">{fam.desc}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Prompt Variation Index (Cycles phrasing cleanly)
                </label>
                <input
                  type="number"
                  min={0}
                  max={10}
                  value={variationIndex}
                  onChange={(e) => setVariationIndex(Math.max(0, Number(e.target.value) || 0))}
                  className="w-28 rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 font-mono text-xs text-white"
                />
              </div>

              {error && <p className="text-xs text-rose-300">{error}</p>}

              <div className="space-y-2">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={generating}
                    onClick={handleGenerate}
                    className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                  >
                    {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                    {generating ? 'Creating Quiz Tasks...' : 'Generate Verified Tasks'}
                  </button>
                  <a
                    href={`/api/datasets/${datasetId}/export?format=json`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3.5 py-2.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
                  >
                    <Download className="h-4 w-4" /> Export JSON
                  </a>
                </div>
                <p className="text-[11px] text-slate-400">
                  Note: Only photos labeled <strong className="text-emerald-400">GT Ready</strong> can create tasks. Unverified photos are safely skipped.
                </p>
              </div>
            </div>

            {/* Source Image Checklist & Output */}
            <div className="lg:col-span-7 space-y-5">
              <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-5">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-semibold text-white">
                    Source Images ({selectedImageIds.length}/{images.length} selected)
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedImageIds(selectedImageIds.length === images.length ? [] : images.map((i) => i.id))
                    }
                    className="text-xs text-blue-400 hover:text-blue-300"
                  >
                    {selectedImageIds.length === images.length ? 'Deselect All' : 'Select All'}
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-60 overflow-y-auto">
                  {images.length === 0 ? (
                    <div className="sm:col-span-2 rounded-lg border border-dashed border-slate-700 p-5 text-center text-xs text-slate-400">
                      This dataset does not have any photos yet. Upload photos in <strong className="text-white">Image Intelligence</strong> or <strong className="text-white">Dataset Studio</strong> first.
                    </div>
                  ) : (
                    images.map((img) => (
                      <label
                        key={img.id}
                        className="flex items-center gap-3 rounded-lg border border-slate-800 bg-[#060913] p-2.5 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={selectedImageIds.includes(img.id)}
                          onChange={() => toggleImage(img.id)}
                          className="rounded border-slate-700"
                        />
                        <img
                          src={img.dataUrl}
                          alt={img.title}
                          referrerPolicy="no-referrer"
                          className="h-10 w-12 rounded object-cover shrink-0"
                        />
                        <div className="min-w-0 text-xs">
                          <p className="text-white font-medium truncate">{img.title}</p>
                          <p className="text-[11px] font-mono text-slate-400">
                            {INFRA_CATEGORY_LABELS[img.category]} ·{' '}
                            <span className={img.hasGroundTruth ? 'text-emerald-400' : 'text-amber-300'}>
                              {img.hasGroundTruth ? 'GT Ready' : 'Unverified (will reject)'}
                            </span>
                          </p>
                        </div>
                      </label>
                    ))
                  )}
                </div>
              </div>

              {(createdTasks.length > 0 || rejectedReasons.length > 0 || skippedDuplicates > 0) && (
                <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 text-emerald-400 font-semibold">
                      <CheckCircle2 className="h-4 w-4" />
                      Created {createdTasks.length} verified task(s)
                    </span>
                    <span className="font-mono text-slate-400">
                      Skipped duplicates: {skippedDuplicates} · Rejected: {rejectedReasons.length}
                    </span>
                  </div>

                  {rejectedReasons.length > 0 && (
                    <div className="rounded-lg border border-amber-500/30 bg-amber-950/15 p-3 space-y-1 text-xs text-amber-200">
                      <div className="flex items-center gap-1.5 font-semibold">
                        <AlertTriangle className="h-3.5 w-3.5" /> Rejected / Skipped Checks
                      </div>
                      {rejectedReasons.map((r, i) => (
                        <p key={i}>{r}</p>
                      ))}
                    </div>
                  )}

                  <div className="space-y-2.5 max-h-72 overflow-y-auto">
                    {createdTasks.map((t) => (
                      <div key={t.id} className="rounded-lg border border-slate-800 bg-[#060913] p-3 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-white">{t.title}</span>
                          <span className="font-mono text-blue-300">{CATEGORY_LABELS[t.category] || t.category}</span>
                        </div>
                        <p className="text-slate-300">{t.question}</p>
                        <p className="font-mono text-[11px] text-emerald-400">
                          GT: {t.groundTruth} · Hash: {t.specHash} · v{t.version}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
