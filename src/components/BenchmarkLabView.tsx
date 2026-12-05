import { AlertTriangle, CheckCircle2, FlaskConical, Loader2, XCircle } from 'lucide-react';
import { useState } from 'react';
import { CATEGORY_LABELS } from '../i18n/translations';
import { api } from '../lib/api';
import type {
  BenchmarkResultItem,
  BenchmarkRunRecord,
  DatasetRecord,
  ModelOption,
  TaskCategory,
} from '../types';

interface BenchmarkLabViewProps {
  datasets: DatasetRecord[];
  models: ModelOption[];
  defaultModel: string;
  geminiConfigured: boolean;
  runs: BenchmarkRunRecord[];
  onBenchmarkCompleted: () => void;
}

const CATEGORIES: Array<'all' | TaskCategory> = [
  'all',
  'object_counting',
  'spatial_reasoning',
  'shape_recognition',
  'visual_pattern',
  'chart_interpretation',
  'diagram_reasoning',
  'multi_object_relationship',
  'visual_sequence',
];

export function BenchmarkLabView({
  datasets,
  models,
  defaultModel,
  geminiConfigured,
  runs,
  onBenchmarkCompleted,
}: BenchmarkLabViewProps) {
  const [name, setName] = useState('Multimodal Evaluation Run');
  const [datasetId, setDatasetId] = useState(datasets[0]?.id || 'ds_core_calibration');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [difficultyFilter, setDifficultyFilter] = useState<string>('all');
  const [limit, setLimit] = useState(6);
  const [selectedModel, setSelectedModel] = useState(defaultModel);
  const [evalMode, setEvalMode] = useState<'gemini' | 'deterministic_demo'>(
    geminiConfigured ? 'gemini' : 'deterministic_demo',
  );

  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeRun, setActiveRun] = useState<BenchmarkRunRecord | null>(runs[0] || null);
  const [activeResults, setActiveResults] = useState<BenchmarkResultItem[]>([]);
  const [loadingDetails, setLoadingDetails] = useState(false);

  const handleRun = async () => {
    setRunning(true);
    setError(null);
    try {
      const res = await api.runBenchmark({
        name,
        datasetId,
        categoryFilter,
        difficultyFilter,
        limit,
        model: selectedModel,
        mode: evalMode,
      });
      setActiveRun(res.run);
      setActiveResults(res.results);
      onBenchmarkCompleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Benchmark execution failed.');
    } finally {
      setRunning(false);
    }
  };

  const handleSelectRun = async (run: BenchmarkRunRecord) => {
    setActiveRun(run);
    setLoadingDetails(true);
    try {
      const details = await api.getBenchmarkDetails(run.id);
      setActiveResults(details.results);
    } catch {
      setActiveResults([]);
    } finally {
      setLoadingDetails(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold text-white">Benchmark Laboratory</h2>
        <p className="mt-1 text-sm text-slate-400">
          Evaluate vision models on calibrated PNG renders. Every answer is scored by the independent deterministic
          verifier—never by the evaluated model.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Run Configuration */}
        <div className="lg:col-span-4 space-y-5">
          <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-5 space-y-4">
            <h3 className="font-display text-base font-semibold text-white">Evaluation Configuration</h3>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Run Title</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Evaluation Engine</label>
              <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-[#060913] p-1 border border-slate-800">
                <button
                  type="button"
                  onClick={() => setEvalMode('gemini')}
                  className={`rounded-md py-1.5 text-xs font-medium transition-colors ${
                    evalMode === 'gemini' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Live Gemini Model
                </button>
                <button
                  type="button"
                  onClick={() => setEvalMode('deterministic_demo')}
                  className={`rounded-md py-1.5 text-xs font-medium transition-colors ${
                    evalMode === 'deterministic_demo' ? 'bg-violet-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Local Demo Baseline
                </button>
              </div>
              {evalMode === 'deterministic_demo' && (
                <p className="mt-1.5 text-xs text-violet-300">
                  Runs local deterministic solver as a clearly labeled baseline demonstration (does not measure Gemini).
                </p>
              )}
              {evalMode === 'gemini' && !geminiConfigured && (
                <p className="mt-1.5 text-xs text-amber-300">
                  Requires GEMINI_API_KEY in Settings &gt; Secrets. Switch to Local Demo Baseline for offline testing.
                </p>
              )}
            </div>

            {evalMode === 'gemini' && (
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Configured Model</label>
                <select
                  value={selectedModel}
                  onChange={(e) => setSelectedModel(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                >
                  {models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label} ({m.tier})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Dataset</label>
              <select
                value={datasetId}
                onChange={(e) => setDatasetId(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
              >
                {datasets.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.verifiedCount} verified)
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Category Slice</label>
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#060913] px-2.5 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c === 'all' ? 'All Categories' : CATEGORY_LABELS[c]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Difficulty</label>
                <select
                  value={difficultyFilter}
                  onChange={(e) => setDifficultyFilter(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#060913] px-2.5 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                >
                  <option value="all">All Levels</option>
                  <option value="easy">Easy</option>
                  <option value="medium">Medium</option>
                  <option value="hard">Hard</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Max Tasks to Evaluate (1–16)</label>
              <input
                type="number"
                min={1}
                max={16}
                value={limit}
                onChange={(e) => setLimit(Math.min(16, Math.max(1, Number(e.target.value) || 1)))}
                className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-sm font-mono text-white focus:outline-none focus:border-blue-500"
              />
            </div>

            {error && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">{error}</div>
            )}

            <button
              type="button"
              disabled={running}
              onClick={handleRun}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-50 transition-colors"
            >
              {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <FlaskConical className="h-4 w-4" />}
              {running ? 'Evaluating Tasks...' : 'Execute Benchmark'}
            </button>
          </div>

          {/* Recorded Runs History */}
          <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-5">
            <h3 className="font-display text-sm font-semibold text-white mb-3">Saved Benchmark Runs</h3>
            {runs.length === 0 ? (
              <p className="text-xs text-slate-400">No benchmark runs stored yet.</p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {runs.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => handleSelectRun(r)}
                    className={`w-full text-left rounded-lg border p-3 transition-colors ${
                      activeRun?.id === r.id
                        ? 'border-blue-500/50 bg-blue-950/20'
                        : 'border-slate-800 bg-[#060913] hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-white truncate pr-2">{r.name}</span>
                      <span className="font-mono font-semibold text-emerald-400 tabular-nums">{r.accuracy}%</span>
                    </div>
                    <p className="mt-1 text-xs text-slate-400">
                      {r.model} · {r.totalTasks} tasks · {r.isDemo ? 'Demo Baseline' : 'Measured Live'}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Benchmark Results Inspector */}
        <div className="lg:col-span-8 space-y-5">
          {!activeRun ? (
            <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-12 text-center">
              <p className="text-sm font-medium text-slate-200">Select or execute a benchmark run</p>
              <p className="mt-1 text-xs text-slate-400">
                Per-task predictions, independent verification checks, latency, and error classifications appear here.
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-800">
                <div>
                  <div className="flex items-center gap-2 text-xs text-slate-400">
                    <span>{activeRun.isDemo ? 'Sample Demonstration Baseline' : 'Measured Live Evaluation'}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{activeRun.model}</span>
                  </div>
                  <h3 className="mt-1 font-display text-lg font-semibold text-white">{activeRun.name}</h3>
                </div>
                <div className="flex items-center gap-6 text-right">
                  <div>
                    <p className="text-xs text-slate-400">Accuracy</p>
                    <p className="font-mono text-2xl font-bold text-emerald-400 tabular-nums">{activeRun.accuracy}%</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-400">Score</p>
                    <p className="font-mono text-xl font-semibold text-white tabular-nums">
                      {activeRun.correctCount}/{activeRun.totalTasks}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-400">Avg Latency</p>
                    <p className="font-mono text-xl font-semibold text-blue-400 tabular-nums">
                      {activeRun.avgLatencyMs}ms
                    </p>
                  </div>
                </div>
              </div>

              {activeRun.isDemo && (
                <div className="rounded-lg border border-violet-500/40 bg-violet-950/20 p-3 flex items-center gap-2.5 text-xs text-violet-200">
                  <AlertTriangle className="h-4 w-4 text-violet-400 shrink-0" aria-hidden="true" />
                  <span>
                    Demonstration Mode: Evaluated using the local deterministic solver baseline rather than an external
                    neural vision model.
                  </span>
                </div>
              )}

              {loadingDetails ? (
                <div className="py-10 text-center text-xs text-slate-400">Loading task-level audit results...</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-800 text-slate-400">
                        <th className="pb-2.5 font-medium">Category</th>
                        <th className="pb-2.5 font-medium">Model Answer</th>
                        <th className="pb-2.5 font-medium">Ground Truth</th>
                        <th className="pb-2.5 font-medium">Status</th>
                        <th className="pb-2.5 font-medium">Classification</th>
                        <th className="pb-2.5 font-medium text-right">Latency</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {activeResults.map((r, idx) => (
                        <tr key={r.id || idx} className="hover:bg-slate-800/30">
                          <td className="py-3 pr-3 text-slate-200">
                            <span className="block font-medium">{CATEGORY_LABELS[r.category] || r.category}</span>
                            <span className="text-slate-500 capitalize">{r.difficulty}</span>
                          </td>
                          <td className="py-3 pr-3 font-mono text-slate-200">{r.modelAnswer || '—'}</td>
                          <td className="py-3 pr-3 font-mono text-blue-300">{r.groundTruth}</td>
                          <td className="py-3 pr-3">
                            {r.isCorrect ? (
                              <span className="inline-flex items-center gap-1 text-emerald-400 font-medium">
                                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Pass
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-rose-400 font-medium">
                                <XCircle className="h-3.5 w-3.5" aria-hidden="true" /> Fail
                              </span>
                            )}
                          </td>
                          <td className="py-3 pr-3 font-mono text-slate-300">{r.errorType}</td>
                          <td className="py-3 text-right font-mono text-slate-400 tabular-nums">{r.latencyMs}ms</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
