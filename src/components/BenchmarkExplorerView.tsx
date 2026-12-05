import { BarChart3, Info, Trophy } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type {
  AnalyticsSummary,
  BenchmarkRunRecord,
  DatasetRecord,
  ExperimentRecord,
  ModelOption,
} from '../types';
import { AnalyticsView } from './AnalyticsView';
import { BeginnerGuideCard } from './BeginnerGuideCard';
import { BenchmarkLabView } from './BenchmarkLabView';

interface BenchmarkExplorerViewProps {
  experiments: ExperimentRecord[];
  datasets: DatasetRecord[];
  models: ModelOption[];
  defaultModel: string;
  geminiConfigured: boolean;
  runs: BenchmarkRunRecord[];
  analytics: AnalyticsSummary | null;
  onRefresh: () => void;
}

export function BenchmarkExplorerView({
  experiments,
  datasets,
  models,
  defaultModel,
  geminiConfigured,
  runs,
  analytics,
  onRefresh,
}: BenchmarkExplorerViewProps) {
  const [tab, setTab] = useState<'metrics' | 'legacy'>('metrics');
  const [selectedExpId, setSelectedExpId] = useState(experiments[0]?.id || '');

  useEffect(() => {
    if (experiments.length > 0 && !selectedExpId) {
      setSelectedExpId(experiments[0].id);
    }
  }, [experiments]);

  const activeExp = experiments.find((e) => e.id === selectedExpId) || experiments[0] || null;
  const metrics = activeExp?.metrics;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">Benchmark Explorer &amp; Metrics</h2>
          <p className="mt-1 text-sm text-slate-400">
            Inspect Confusion Matrices, Macro Precision/Recall/F1, Mean IoU, mAP@0.5, and operational reliability rates.
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-slate-800 bg-[#0B1120] p-1">
          <button
            type="button"
            onClick={() => setTab('metrics')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium ${
              tab === 'metrics' ? 'bg-blue-600 text-white' : 'text-slate-300 hover:text-white'
            }`}
          >
            Experiment Metrics &amp; Confusion Matrix
          </button>
          <button
            type="button"
            onClick={() => setTab('legacy')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium ${
              tab === 'legacy' ? 'bg-blue-600 text-white' : 'text-slate-300 hover:text-white'
            }`}
          >
            Parametric Benchmark &amp; Analytics
          </button>
        </div>
      </div>

      <BeginnerGuideCard
        featureName="Analytics & Benchmark Explorer"
        whatIsIt="This page turns your AI test scores into easy-to-read scorecards, charts, and a mistake table (called a Confusion Matrix)."
        whyUseful="A single accuracy number can hide mistakes. These charts show which damage types the AI knows well, which ones it mixes up, and how fast it replies."
        steps={[
          'Use the two tabs at the top right: Experiment Metrics & Confusion Matrix (detailed scores) or Parametric Benchmark & Analytics (overall charts and trends).',
          'Pick any saved experiment from the dropdown menu.',
          'Read the score cards (N/A means that test did not include that question type).',
          'Check the Confusion Matrix table: green numbers on the diagonal line are correct answers; red numbers show mix-ups.',
        ]}
        example="You check the Confusion Matrix after testing 10 road photos and notice the AI correctly labeled 4 potholes, but twice called a cracked sidewalk a road crack."
        buttonGuides={[
          { button: 'Experiment Metrics & Confusion Matrix', effect: 'Shows detailed accuracy, box overlap (IoU), and category mix-up tables.' },
          { button: 'Parametric Benchmark & Analytics', effect: 'Opens overall visual analytics charts, pie breakdowns, and CSV/JSON downloads.' },
        ]}
      />

      {tab === 'legacy' ? (
        <div className="space-y-8">
          <BenchmarkLabView
            datasets={datasets}
            models={models}
            defaultModel={defaultModel}
            geminiConfigured={geminiConfigured}
            runs={runs}
            onBenchmarkCompleted={onRefresh}
          />
          <AnalyticsView analytics={analytics} />
        </div>
      ) : !activeExp || !metrics ? (
        <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-12 text-center space-y-2">
          <BarChart3 className="h-8 w-8 text-slate-500 mx-auto" />
          <p className="text-sm font-medium text-white">No evaluation experiments recorded yet</p>
          <p className="text-xs text-slate-400">
            Run an experiment in the Model Evaluation Arena to unlock Confusion Matrices, Macro F1, Mean IoU, and
            mAP@0.5 analytics.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-4 flex flex-wrap items-center justify-between gap-4">
            <select
              value={activeExp.id}
              onChange={(e) => setSelectedExpId(e.target.value)}
              className="rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white max-w-md"
            >
              {experiments.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name} ({e.modelId} · {new Date(e.createdAt).toLocaleString()})
                </option>
              ))}
            </select>
            <div className="text-xs font-mono text-slate-400">
              Dataset v{activeExp.datasetVersion} · Prompt {activeExp.promptVersion} · Tasks: {metrics.totalTasks}
            </div>
          </div>

          {/* Primary Metrics Strip (Strictly N/A when GT absent) */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
            <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-4">
              <span className="text-[11px] text-slate-400">Classification Acc</span>
              <p className="mt-1 font-mono text-xl font-semibold text-emerald-400 tabular-nums">
                {metrics.classification ? `${metrics.classification.accuracy}%` : 'N/A'}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-4">
              <span className="text-[11px] text-slate-400">Macro Precision / Recall</span>
              <p className="mt-1 font-mono text-lg font-semibold text-blue-400 tabular-nums">
                {metrics.classification
                  ? `${metrics.classification.macroPrecision}% / ${metrics.classification.macroRecall}%`
                  : 'N/A'}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-4">
              <span className="text-[11px] text-slate-400">Macro F1</span>
              <p className="mt-1 font-mono text-xl font-semibold text-blue-400 tabular-nums">
                {metrics.classification ? `${metrics.classification.macroF1}%` : 'N/A'}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-4">
              <span className="text-[11px] text-slate-400">Mean IoU (Det)</span>
              <p className="mt-1 font-mono text-xl font-semibold text-violet-300 tabular-nums">
                {metrics.detection ? metrics.detection.meanIoU : 'N/A'}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-4">
              <span className="text-[11px] text-slate-400">mAP@0.5</span>
              <p className="mt-1 font-mono text-xl font-semibold text-violet-300 tabular-nums">
                {metrics.detection ? `${metrics.detection.mAP50}%` : 'N/A'}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-4">
              <span className="text-[11px] text-slate-400">Latency Avg / P95</span>
              <p className="mt-1 font-mono text-lg font-semibold text-slate-100 tabular-nums">
                {metrics.avgLatencyMs} / {metrics.p95LatencyMs}ms
              </p>
            </div>
          </div>

          {/* Operational Rates */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 rounded-xl border border-slate-800 bg-[#0B1120] p-4 text-xs">
            <div>
              <span className="text-slate-400 block">Completion Rate</span>
              <span className="font-mono text-white font-semibold">{metrics.taskCompletionRate}%</span>
            </div>
            <div>
              <span className="text-slate-400 block">Invalid Output Rate</span>
              <span className="font-mono text-amber-300 font-semibold">{metrics.invalidResponseRate}%</span>
            </div>
            <div>
              <span className="text-slate-400 block">Uncertainty Rate</span>
              <span className="font-mono text-amber-300 font-semibold">{metrics.uncertaintyRate}%</span>
            </div>
            <div>
              <span className="text-slate-400 block">API Failure Rate</span>
              <span className="font-mono text-rose-400 font-semibold">{metrics.apiFailureRate}%</span>
            </div>
            <div>
              <span className="text-slate-400 block">Severity MAE</span>
              <span className="font-mono text-white font-semibold">
                {metrics.severityMae != null ? metrics.severityMae : 'N/A'}
              </span>
            </div>
          </div>

          {/* Confusion Matrix & Category Breakdown */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 rounded-xl border border-slate-800 bg-[#0B1120] p-6">
              <h3 className="font-display text-base font-semibold text-white mb-1">
                Classification Confusion Matrix
              </h3>
              <p className="text-[11px] text-slate-400 mb-3">
                Rows = true human label. Columns = AI guess. Green numbers mean the AI matched the human answer; red numbers show mix-ups.
              </p>
              {!metrics.classification || metrics.classification.confusionMatrix.labels.length === 0 ? (
                <p className="text-xs text-slate-400">
                  No classification questions were included in this experiment.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-[11px] font-mono border-collapse">
                    <thead>
                      <tr>
                        <th className="p-2 text-left text-slate-400 border-b border-slate-800">GT \ Pred</th>
                        {metrics.classification.confusionMatrix.labels.map((lbl) => (
                          <th key={lbl} className="p-2 text-center text-slate-300 border-b border-slate-800">
                            {lbl.slice(0, 12)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {metrics.classification.confusionMatrix.labels.map((rowLbl, rIdx) => (
                        <tr key={rowLbl}>
                          <td className="p-2 text-slate-300 border-b border-slate-800/60">{rowLbl.slice(0, 14)}</td>
                          {metrics.classification!.confusionMatrix.matrix[rIdx].map((val, cIdx) => (
                            <td
                              key={cIdx}
                              className={`p-2 text-center border-b border-slate-800/60 tabular-nums ${
                                rIdx === cIdx && val > 0
                                  ? 'bg-emerald-500/20 text-emerald-300 font-bold'
                                  : val > 0
                                    ? 'bg-rose-500/20 text-rose-300'
                                    : 'text-slate-600'
                              }`}
                            >
                              {val}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="lg:col-span-5 rounded-xl border border-slate-800 bg-[#0B1120] p-6">
              <h3 className="font-display text-base font-semibold text-white mb-3">Category Accuracy (%)</h3>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={metrics.categoryBreakdown}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                    <XAxis dataKey="category" stroke="#94A3B8" fontSize={10} />
                    <YAxis domain={[0, 100]} stroke="#94A3B8" fontSize={11} />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#060913', border: '1px solid #334155', fontSize: 12 }}
                    />
                    <Bar dataKey="accuracy" fill="#3B82F6" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Persistent Model Leaderboard */}
          {analytics?.leaderboard && analytics.leaderboard.length > 0 && (
            <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-6 space-y-3">
              <div className="flex items-center gap-2">
                <Trophy className="h-4 w-4 text-amber-400" aria-hidden="true" />
                <h3 className="font-display text-base font-semibold text-white">Model Benchmark Leaderboard</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs font-mono">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400">
                      <th className="pb-2 font-medium">Rank</th>
                      <th className="pb-2 font-medium">Model</th>
                      <th className="pb-2 font-medium text-right">Runs</th>
                      <th className="pb-2 font-medium text-right">Avg Cls Acc</th>
                      <th className="pb-2 font-medium text-right">Avg F1</th>
                      <th className="pb-2 font-medium text-right">Avg IoU</th>
                      <th className="pb-2 font-medium text-right">Latency</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {analytics.leaderboard.map((row, idx) => (
                      <tr key={row.modelId}>
                        <td className="py-2 pr-3 text-amber-300 tabular-nums">#{idx + 1}</td>
                        <td className="py-2 pr-3 font-sans font-semibold text-white">{row.modelId}</td>
                        <td className="py-2 text-right text-slate-300 tabular-nums">{row.experimentCount}</td>
                        <td className="py-2 text-right text-emerald-400 tabular-nums">
                          {row.avgAccuracy != null ? `${row.avgAccuracy}%` : 'N/A'}
                        </td>
                        <td className="py-2 text-right text-blue-400 tabular-nums">
                          {row.avgMacroF1 != null ? `${row.avgMacroF1}%` : 'N/A'}
                        </td>
                        <td className="py-2 text-right text-violet-300 tabular-nums">
                          {row.avgMeanIoU != null ? row.avgMeanIoU : 'N/A'}
                        </td>
                        <td className="py-2 text-right text-slate-300 tabular-nums">{row.avgLatencyMs}ms</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Methodology Transparency Note */}
          <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-5 space-y-2 text-xs text-slate-300">
            <div className="flex items-center gap-2 font-semibold text-blue-300">
              <Info className="h-4 w-4" />
              <span>Metric Calculation Methodology</span>
            </div>
            {Object.entries(metrics.methodologyNotes || {}).map(([k, v]) => (
              <p key={k}>
                <strong className="text-white uppercase font-mono">{k}:</strong> {v}
              </p>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
