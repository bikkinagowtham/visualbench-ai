import { CheckCircle2, FlaskConical, Loader2, Play, Trophy } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import type {
  DatasetRecord,
  ExperimentRecord,
  ExperimentResultRecord,
  LeaderboardEntry,
  ModelOption,
} from '../types';
import { BeginnerGuideCard } from './BeginnerGuideCard';

interface ModelEvaluationArenaViewProps {
  datasets: DatasetRecord[];
  models: ModelOption[];
  defaultModel: string;
  geminiConfigured: boolean;
  onExperimentCompleted: () => void;
}

const FAMILIES = [
  { id: 'A_classification', label: 'Task A · Classification' },
  { id: 'B_detection', label: 'Task B · Detection' },
  { id: 'C_severity', label: 'Task C · Severity' },
  { id: 'D_spatial', label: 'Task D · Spatial' },
  { id: 'E_comparison', label: 'Task E · Comparison' },
  { id: 'parametric', label: 'Parametric Tasks' },
];

export function ModelEvaluationArenaView({
  datasets,
  models,
  defaultModel,
  geminiConfigured,
  onExperimentCompleted,
}: ModelEvaluationArenaViewProps) {
  const [name, setName] = useState('Infrastructure Model Benchmark');
  const [datasetId, setDatasetId] = useState('ds_road_pedestrian_infra');
  const [selectedModels, setSelectedModels] = useState<string[]>(defaultModel ? [defaultModel] : []);
  const [promptVersion, setPromptVersion] = useState('v2.0-infra-strict');
  const [taskFamilies, setTaskFamilies] = useState<string[]>([
    'A_classification',
    'B_detection',
    'C_severity',
    'D_spatial',
  ]);
  const [limit, setLimit] = useState(10);
  const [mode, setMode] = useState<'live' | 'deterministic_baseline'>(
    geminiConfigured ? 'live' : 'deterministic_baseline',
  );

  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [completedRuns, setCompletedRuns] = useState<
    Array<{ experiment: ExperimentRecord; results: ExperimentResultRecord[] }>
  >([]);
  const [activeRunIndex, setActiveRunIndex] = useState(0);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);

  const loadLeaderboard = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await api.getLeaderboard(signal);
      setLeaderboard(res.leaderboard);
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        // Non-blocking: leaderboard remains empty if request fails
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadLeaderboard(controller.signal);
    return () => controller.abort();
  }, [loadLeaderboard]);

  useEffect(() => {
    if (defaultModel && selectedModels.length === 0) {
      setSelectedModels([defaultModel]);
    }
  }, [defaultModel]);

  const toggleModel = (id: string) => {
    setSelectedModels((prev) => (prev.includes(id) ? prev.filter((m) => m !== id) : [...prev, id]));
  };

  const toggleFamily = (id: string) => {
    setTaskFamilies((prev) => (prev.includes(id) ? prev.filter((f) => f !== id) : [...prev, id]));
  };

  const handleRunComparison = async () => {
    const targets = mode === 'deterministic_baseline' ? ['deterministic-baseline'] : selectedModels;
    if (targets.length === 0) {
      setError('Please check at least one AI model under "Models to Compare", or switch to "Local Baseline Demo".');
      return;
    }
    if (taskFamilies.length === 0) {
      setError('Please check at least one Task Family (A–E) so the test has questions to run.');
      return;
    }
    setRunning(true);
    setError(null);
    const outputs: Array<{ experiment: ExperimentRecord; results: ExperimentResultRecord[] }> = [];
    try {
      for (const mId of targets) {
        const res = await api.runExperiment({
          name: targets.length > 1 ? `${name} · ${mId}` : name,
          datasetId,
          modelId: mId,
          promptVersion,
          taskFamilies,
          limit,
          mode,
        });
        outputs.push(res);
      }
      setCompletedRuns(outputs);
      setActiveRunIndex(0);
      await loadLeaderboard();
      onExperimentCompleted();
    } catch (err) {
      setError(
        err instanceof Error
          ? `Could not finish evaluation: ${err.message}. If you do not have an API key yet, try "Local Baseline Demo".`
          : 'Evaluation could not complete. Please check your selected dataset and settings.',
      );
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold text-white">Multi-Model Evaluation Arena</h2>
        <p className="mt-1 text-sm text-slate-400">
          Evaluate one or multiple multimodal models side-by-side against human-verified tasks using independent
          Classification, IoU/mAP@0.5 Detection, and Severity scoring.
        </p>
      </div>

      <BeginnerGuideCard
        featureName="Model Evaluation"
        whatIsIt="This is the testing arena. It gives your saved quiz questions (from Task Factory) to one or more AI models and grades every answer against your human Ground Truth."
        whyUseful="You can see which AI model makes fewer mistakes, draws more accurate boxes, and responds faster—using real scores instead of guesswork."
        steps={[
          'Give your test a clear Experiment Name and choose a Dataset.',
          'Pick Live Multimodal API (tests real Gemini/configured models) or Local Baseline Demo (tests offline without spending API credits).',
          'Check which Task Families (A–E) to include and how many tasks to run (Max Tasks).',
          'Click Execute Evaluation Experiment and wait a few seconds for the scorecard table to appear on the right.',
        ]}
        example="A researcher compares Gemini Flash and a local baseline on 10 road photos to see which model spots potholes more accurately and how fast each answer arrives."
        buttonGuides={[
          { button: 'Live Multimodal API', effect: 'Sends real photos to the chosen AI model(s) and measures real accuracy.' },
          { button: 'Local Baseline Demo', effect: 'Runs a fast local test rule with no API key needed—helpful for trying the app.' },
          { button: 'Execute Evaluation Experiment', effect: 'Starts the test, scores every answer, and saves the full experiment to History.' },
        ]}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Experiment Builder */}
        <div className="lg:col-span-5 rounded-xl border border-slate-800 bg-[#0B1120] p-6 space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Experiment Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Dataset</label>
              <select
                value={datasetId}
                onChange={(e) => setDatasetId(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white"
              >
                {datasets.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} (v{d.version})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Prompt Version</label>
              <input
                type="text"
                value={promptVersion}
                onChange={(e) => setPromptVersion(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 font-mono text-xs text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Evaluation Mode</label>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <button
                type="button"
                onClick={() => setMode('live')}
                className={`rounded-lg border px-3 py-2 font-medium ${
                  mode === 'live'
                    ? 'border-blue-500 bg-blue-600/20 text-blue-300'
                    : 'border-slate-700 text-slate-300'
                }`}
              >
                Live Multimodal API
              </button>
              <button
                type="button"
                onClick={() => setMode('deterministic_baseline')}
                className={`rounded-lg border px-3 py-2 font-medium ${
                  mode === 'deterministic_baseline'
                    ? 'border-violet-500 bg-violet-600/20 text-violet-300'
                    : 'border-slate-700 text-slate-300'
                }`}
              >
                Local Baseline Demo
              </button>
            </div>
          </div>

          {mode === 'live' && (
            <div>
              <p className="text-xs font-medium text-slate-300 mb-1.5">Models to Compare</p>
              <div className="space-y-1.5">
                {models.map((m) => (
                  <label
                    key={m.id}
                    className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#060913] px-3 py-2 text-xs cursor-pointer"
                  >
                    <span className="flex items-center gap-2 text-slate-200">
                      <input
                        type="checkbox"
                        checked={selectedModels.includes(m.id)}
                        onChange={() => toggleModel(m.id)}
                        className="rounded border-slate-700"
                      />
                      <span>{m.label}</span>
                    </span>
                    <span className="font-mono text-[11px] text-slate-400">
                      {m.provider} · {m.tier}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          )}

          <div>
            <p className="text-xs font-medium text-slate-300 mb-1.5">Task Families</p>
            <div className="grid grid-cols-2 gap-1.5">
              {FAMILIES.map((f) => (
                <label
                  key={f.id}
                  className="flex items-center gap-2 rounded border border-slate-800 bg-[#060913] px-2.5 py-1.5 text-[11px] text-slate-300 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={taskFamilies.includes(f.id)}
                    onChange={() => toggleFamily(f.id)}
                    className="rounded border-slate-700"
                  />
                  <span className="truncate">{f.label}</span>
                </label>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Max Tasks (1–30)</label>
            <input
              type="number"
              min={1}
              max={30}
              value={limit}
              onChange={(e) => setLimit(Math.min(30, Math.max(1, Number(e.target.value) || 10)))}
              className="w-28 rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 font-mono text-xs text-white"
            />
          </div>

          {error && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">{error}</div>
          )}

          <button
            type="button"
            disabled={running}
            onClick={handleRunComparison}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
          >
            {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
            {running ? 'Testing AI Model(s)...' : 'Execute Evaluation Experiment'}
          </button>
          <p className="text-[11px] text-slate-400">
            After clicking, each quiz task is graded automatically and saved to Benchmark Explorer, Error Detective, and Experiment History.
          </p>
        </div>

        {/* Comparison Results */}
        <div className="lg:col-span-7 space-y-5">
          {completedRuns.length === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-12 text-center space-y-2">
              <FlaskConical className="h-8 w-8 text-blue-400 mx-auto" />
              <p className="text-sm font-medium text-white">Ready for Multi-Model Comparison</p>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Configure your models, dataset, and prompt version on the left. Every run stores full metrics,
                confusion matrices, and per-sample predictions in SQLite.
              </p>
            </div>
          ) : (
            <>
              <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-5 overflow-x-auto">
                <div className="flex items-center gap-2 text-xs font-semibold text-emerald-400 mb-3">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Completed {completedRuns.length} Experiment(s)</span>
                </div>
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400">
                      <th className="pb-2 font-medium">Model</th>
                      <th className="pb-2 font-medium text-right">Cls Acc</th>
                      <th className="pb-2 font-medium text-right">Macro F1</th>
                      <th className="pb-2 font-medium text-right">Mean IoU</th>
                      <th className="pb-2 font-medium text-right">mAP@0.5</th>
                      <th className="pb-2 font-medium text-right">Sev MAE</th>
                      <th className="pb-2 font-medium text-right">Latency</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 font-mono">
                    {completedRuns.map(({ experiment }) => {
                      const m = experiment.metrics;
                      return (
                        <tr key={experiment.id}>
                          <td className="py-2.5 pr-3 font-sans font-medium text-white">{experiment.modelId}</td>
                          <td className="py-2.5 text-right text-emerald-400 tabular-nums">
                            {m.classification ? `${m.classification.accuracy}%` : 'N/A'}
                          </td>
                          <td className="py-2.5 text-right text-blue-400 tabular-nums">
                            {m.classification ? `${m.classification.macroF1}%` : 'N/A'}
                          </td>
                          <td className="py-2.5 text-right text-violet-300 tabular-nums">
                            {m.detection ? m.detection.meanIoU : 'N/A'}
                          </td>
                          <td className="py-2.5 text-right text-violet-300 tabular-nums">
                            {m.detection ? `${m.detection.mAP50}%` : 'N/A'}
                          </td>
                          <td className="py-2.5 text-right text-slate-200 tabular-nums">
                            {m.severityMae != null ? m.severityMae : 'N/A'}
                          </td>
                          <td className="py-2.5 text-right text-slate-300 tabular-nums">{m.avgLatencyMs}ms</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <p className="mt-3 text-[11px] text-slate-400">
                  Score guide: <strong className="text-slate-200">Cls Acc / Macro F1</strong> = % of right names (higher is better).{' '}
                  <strong className="text-slate-200">Mean IoU / mAP@0.5</strong> = how closely boxes overlap human boxes (closer to 1.0 or 100% is better).{' '}
                  <strong className="text-slate-200">Sev MAE</strong> = average severity error (lower is better).
                </p>
              </div>

              <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-white">
                    Per-Task Structured Predictions ({(completedRuns[activeRunIndex] || completedRuns[0]).results.length})
                  </h3>
                  {completedRuns.length > 1 && (
                    <select
                      value={activeRunIndex}
                      onChange={(e) => setActiveRunIndex(Number(e.target.value))}
                      aria-label="Inspect model run outputs"
                      className="rounded-lg border border-slate-700 bg-[#060913] px-2.5 py-1 text-xs text-white"
                    >
                      {completedRuns.map((run, idx) => (
                        <option key={run.experiment.id} value={idx}>
                          {run.experiment.modelId}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {completedRuns.length > 1 && (
                  <div className="overflow-x-auto rounded-lg border border-slate-800 bg-[#060913] p-3">
                    <p className="text-[11px] font-semibold text-blue-300 mb-2">
                      Side-by-Side Task Outcomes Across {completedRuns.length} Models
                    </p>
                    <table className="w-full text-left text-[11px] font-mono">
                      <thead>
                        <tr className="border-b border-slate-800 text-slate-400">
                          <th className="py-1.5 pr-2">Task Family</th>
                          <th className="py-1.5 pr-2">Ground Truth</th>
                          {completedRuns.map((run) => (
                            <th key={run.experiment.id} className="py-1.5 px-2">
                              {run.experiment.modelId}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60">
                        {completedRuns[0].results.map((baseRow) => (
                          <tr key={baseRow.taskId}>
                            <td className="py-1.5 pr-2 text-blue-300">{baseRow.taskFamily}</td>
                            <td className="py-1.5 pr-2 text-slate-300">
                              {String(baseRow.groundTruth.text ?? baseRow.groundTruth.category ?? '')}
                            </td>
                            {completedRuns.map((run) => {
                              const match = run.results.find((x) => x.taskId === baseRow.taskId);
                              if (!match) return <td key={run.experiment.id} className="py-1.5 px-2 text-slate-500">N/A</td>;
                              return (
                                <td
                                  key={run.experiment.id}
                                  className={`py-1.5 px-2 ${match.isCorrect ? 'text-emerald-400' : 'text-rose-400'}`}
                                >
                                  {String(match.prediction.text ?? match.prediction.category ?? 'N/A')} ({match.latencyMs}ms)
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <div className="space-y-2 max-h-[380px] overflow-y-auto">
                  {(completedRuns[activeRunIndex] || completedRuns[0]).results.map((r) => (
                    <div key={r.id} className="rounded-lg border border-slate-800 bg-[#060913] p-3 text-xs space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-blue-300">{r.taskFamily}</span>
                        <span className={r.isCorrect ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'}>
                          {r.errorCategory} · {r.latencyMs}ms
                        </span>
                      </div>
                      <p className="text-slate-300">{r.explanation}</p>
                      <p className="font-mono text-[11px] text-slate-400">
                        GT: {JSON.stringify(r.groundTruth.text ?? r.groundTruth.category)} | Pred:{' '}
                        {JSON.stringify(r.prediction.text ?? r.prediction.category)}
                        {r.iouScore != null ? ` | IoU ${r.iouScore}` : ''}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Persistent Model Benchmarking Leaderboard */}
      <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Trophy className="h-4 w-4 text-amber-400" aria-hidden="true" />
            <h3 className="font-display text-base font-semibold text-white">
              Persistent Model Benchmarking Leaderboard
            </h3>
          </div>
          <span className="text-xs text-slate-400">
            Ranked strictly from verified SQLite experiments — never fabricated
          </span>
        </div>

        {leaderboard.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-800 p-6 text-center text-xs text-slate-400">
            No models have been ranked yet. Execute an evaluation experiment above to populate the persistent leaderboard.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="pb-2 font-medium">Rank</th>
                  <th className="pb-2 font-medium">Model</th>
                  <th className="pb-2 font-medium">Provider</th>
                  <th className="pb-2 font-medium text-right">Runs</th>
                  <th className="pb-2 font-medium text-right">Tasks</th>
                  <th className="pb-2 font-medium text-right">Avg Cls Acc</th>
                  <th className="pb-2 font-medium text-right">Avg F1</th>
                  <th className="pb-2 font-medium text-right">Avg IoU</th>
                  <th className="pb-2 font-medium text-right">Avg mAP@0.5</th>
                  <th className="pb-2 font-medium text-right">Latency</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-mono">
                {leaderboard.map((entry, idx) => (
                  <tr key={entry.modelId} className="hover:bg-slate-800/20">
                    <td className="py-2.5 pr-3 text-amber-300 tabular-nums">#{idx + 1}</td>
                    <td className="py-2.5 pr-3 font-sans font-semibold text-white">{entry.modelId}</td>
                    <td className="py-2.5 pr-3 font-sans text-slate-400">{entry.provider}</td>
                    <td className="py-2.5 text-right text-slate-300 tabular-nums">{entry.experimentCount}</td>
                    <td className="py-2.5 text-right text-slate-300 tabular-nums">{entry.totalTasksEvaluated}</td>
                    <td className="py-2.5 text-right text-emerald-400 tabular-nums">
                      {entry.avgAccuracy != null ? `${entry.avgAccuracy}%` : 'N/A'}
                    </td>
                    <td className="py-2.5 text-right text-blue-400 tabular-nums">
                      {entry.avgMacroF1 != null ? `${entry.avgMacroF1}%` : 'N/A'}
                    </td>
                    <td className="py-2.5 text-right text-violet-300 tabular-nums">
                      {entry.avgMeanIoU != null ? entry.avgMeanIoU : 'N/A'}
                    </td>
                    <td className="py-2.5 text-right text-violet-300 tabular-nums">
                      {entry.avgMap50 != null ? `${entry.avgMap50}%` : 'N/A'}
                    </td>
                    <td className="py-2.5 text-right text-slate-300 tabular-nums">{entry.avgLatencyMs}ms</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
