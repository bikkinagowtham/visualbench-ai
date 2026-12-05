import { CheckCircle2, Loader2, RefreshCw, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { CATEGORY_LABELS } from '../i18n/translations';
import { api } from '../lib/api';
import type { DatasetRecord, DifficultyLevel, TaskCategory, TaskRecord, ValidationReport } from '../types';

interface TaskGeneratorViewProps {
  datasets: DatasetRecord[];
  onTasksCreated: () => void;
}

const CATEGORIES: TaskCategory[] = [
  'object_counting',
  'spatial_reasoning',
  'shape_recognition',
  'visual_pattern',
  'chart_interpretation',
  'diagram_reasoning',
  'multi_object_relationship',
  'visual_sequence',
];

export function TaskGeneratorView({ datasets, onTasksCreated }: TaskGeneratorViewProps) {
  const [category, setCategory] = useState<TaskCategory>('object_counting');
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('medium');
  const [count, setCount] = useState(2);
  const [datasetId, setDatasetId] = useState(datasets[0]?.id || 'ds_core_calibration');
  const [seed, setSeed] = useState<number>(() => Math.floor(Date.now() % 100000));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [generated, setGenerated] = useState<Array<{ task: TaskRecord; validation: ValidationReport }>>([]);
  const [skippedDuplicates, setSkippedDuplicates] = useState(0);

  const handleGenerate = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.generateTasks({
        category,
        difficulty,
        count,
        datasetId,
        seed,
        save: true,
      });
      setGenerated(res.generated);
      setSkippedDuplicates(res.skippedDuplicates);
      setSeed((prev) => prev + 313);
      onTasksCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Task generation failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold text-white">Parametric Visual Task Generator</h2>
        <p className="mt-1 text-sm text-slate-400">
          Synthesize reproducible visual reasoning tasks with automatic SHA-256 duplicate detection and independent
          ground-truth validation.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Generator Configuration */}
        <div className="lg:col-span-4 rounded-xl border border-slate-800 bg-[#0B1120] p-5 space-y-4 h-fit">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Reasoning Category</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as TaskCategory)}
              className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABELS[c]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <span className="block text-xs font-medium text-slate-300 mb-1.5">Difficulty Level</span>
            <div className="grid grid-cols-3 gap-1.5 rounded-lg bg-[#060913] p-1 border border-slate-800">
              {(['easy', 'medium', 'hard'] as DifficultyLevel[]).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setDifficulty(lvl)}
                  className={`rounded-md py-1.5 text-xs font-medium capitalize transition-colors ${
                    difficulty === lvl ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {lvl}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Batch Variations</label>
              <input
                type="number"
                min={1}
                max={8}
                value={count}
                onChange={(e) => setCount(Math.min(8, Math.max(1, Number(e.target.value) || 1)))}
                className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-sm font-mono text-white focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Seed</label>
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  value={seed}
                  onChange={(e) => setSeed(Number(e.target.value) || 1)}
                  className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-sm font-mono text-white focus:outline-none focus:border-blue-500"
                />
                <button
                  type="button"
                  onClick={() => setSeed(Math.floor(Math.random() * 900000) + 10000)}
                  aria-label="Randomize seed"
                  className="rounded-lg border border-slate-700 bg-[#060913] p-2 text-slate-300 hover:text-white"
                >
                  <RefreshCw className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Target Dataset</label>
            <select
              value={datasetId}
              onChange={(e) => setDatasetId(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
            >
              {datasets.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>

          {error && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">{error}</div>
          )}

          <button
            type="button"
            disabled={loading}
            onClick={handleGenerate}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-50 transition-colors"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            Generate &amp; Verify Tasks
          </button>
        </div>

        {/* Generated Tasks Output */}
        <div className="lg:col-span-8 space-y-4">
          {skippedDuplicates > 0 && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-950/20 px-4 py-2.5 text-xs text-amber-200">
              Skipped {skippedDuplicates} duplicate task(s) matching existing canonical scene hashes.
            </div>
          )}

          {generated.length === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-12 text-center">
              <p className="text-sm font-medium text-slate-200">Configure parameters and generate calibrated tasks</p>
              <p className="mt-1 text-xs text-slate-400">
                Each generated visual scene is rendered deterministically, checked for overlaps or ties, and saved to
                your dataset.
              </p>
            </div>
          ) : (
            generated.map(({ task, validation }) => (
              <div key={task.id} className="rounded-xl border border-slate-800 bg-[#0B1120] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-base font-semibold text-white">{task.title}</h3>
                    <p className="text-xs text-slate-400">
                      {CATEGORY_LABELS[task.category]} · {task.difficulty} · Hash {task.specHash}
                    </p>
                  </div>
                  <div className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    <span className="capitalize">{validation.status}</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                  <div
                    className="md:col-span-7 rounded-lg border border-slate-800 bg-[#060913] p-2 overflow-hidden [&_svg]:w-full [&_svg]:h-auto"
                    dangerouslySetInnerHTML={{ __html: task.svg }}
                  />
                  <div className="md:col-span-5 space-y-3">
                    <div>
                      <p className="text-xs font-medium text-slate-400">Structured Question</p>
                      <p className="mt-1 text-sm text-white">{task.question}</p>
                    </div>
                    <div>
                      <p className="text-xs font-medium text-slate-400">Independent Ground Truth</p>
                      <p className="mt-1 font-mono text-lg font-semibold text-blue-400">{task.groundTruth}</p>
                    </div>
                    {task.options.length > 0 && (
                      <div>
                        <p className="text-xs font-medium text-slate-400">Candidate Options</p>
                        <p className="mt-1 text-xs font-mono text-slate-300">{task.options.join(' · ')}</p>
                      </div>
                    )}
                    <div className="pt-2 border-t border-slate-800 space-y-1">
                      <p className="text-xs font-medium text-slate-400">Deterministic Audit</p>
                      {validation.checks.map((c, idx) => (
                        <p key={idx} className="text-xs text-slate-300">
                          <span className={c.passed ? 'text-emerald-400' : 'text-rose-400'}>
                            {c.passed ? 'PASS' : 'FAIL'}
                          </span>{' '}
                          — {c.name}
                        </p>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
