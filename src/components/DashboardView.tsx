import {
  ArrowRight,
  BarChart3,
  Bug,
  CheckSquare,
  Database,
  Eye,
  FileText,
  FlaskConical,
  PenTool,
  Sparkles,
} from 'lucide-react';
import { CATEGORY_LABELS } from '../i18n/translations';
import type { AnalyticsSummary, BenchmarkRunRecord, ExperimentRecord, ViewId } from '../types';

interface DashboardViewProps {
  analytics: AnalyticsSummary | null;
  recentRuns: BenchmarkRunRecord[];
  experiments: ExperimentRecord[];
  onNavigate: (view: ViewId) => void;
  loading: boolean;
}

export function DashboardView({
  analytics,
  recentRuns,
  experiments,
  onNavigate,
  loading,
}: DashboardViewProps) {
  if (loading && !analytics) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 rounded-xl border border-slate-800 bg-[#0B1120]" />
          ))}
        </div>
        <div className="h-72 rounded-xl border border-slate-800 bg-[#0B1120]" />
      </div>
    );
  }

  const counts = analytics?.counts || {
    tasks: 0,
    datasets: 0,
    validations: 0,
    benchmarks: 0,
    measuredBenchmarks: 0,
    visionAnalyses: 0,
    infraImages: 0,
    verifiedGtImages: 0,
    experiments: 0,
    availableModels: 0,
  };
  const avgProcessingMs = analytics?.avgProcessingTimeMs ?? null;

  return (
    <div className="space-y-8">
      {/* Header Summary */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">
            Real-World Visual Intelligence &amp; Evaluation Overview
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Live SQLite telemetry across infrastructure image datasets, human-verified ground truth, Task Factory A–E,
            and reproducible experiments.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => onNavigate('task_factory')}
            className="rounded-lg border border-slate-700 bg-[#0B1120] px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            Task Factory A–E
          </button>
          <button
            type="button"
            onClick={() => onNavigate('eval_arena')}
            className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 transition-colors whitespace-nowrap"
          >
            Evaluate Models
          </button>
        </div>
      </div>

      {/* Simple Beginner Start Guide */}
      <div className="rounded-xl border border-blue-500/25 bg-[#0B1120] p-4 sm:p-5 space-y-3">
        <p className="text-xs sm:text-sm font-semibold text-blue-300">
          New here? Follow these 4 simple steps to test an AI model:
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <button
            type="button"
            onClick={() => onNavigate('image_intelligence')}
            className="text-left rounded-lg border border-slate-800 bg-[#060913] p-3 hover:border-blue-500/40 transition-colors"
          >
            <span className="font-semibold text-white block">1. Add &amp; Check Photos</span>
            <span className="text-slate-400">Upload road or sidewalk photos in Image Intelligence.</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('annotation_center')}
            className="text-left rounded-lg border border-slate-800 bg-[#060913] p-3 hover:border-blue-500/40 transition-colors"
          >
            <span className="font-semibold text-white block">2. Mark Official Answers</span>
            <span className="text-slate-400">Draw boxes in Annotation Center and approve them in Ground Truth Manager.</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('task_factory')}
            className="text-left rounded-lg border border-slate-800 bg-[#060913] p-3 hover:border-blue-500/40 transition-colors"
          >
            <span className="font-semibold text-white block">3. Build Quiz Tasks</span>
            <span className="text-slate-400">Turn verified photos into fair AI quiz questions in Task Factory.</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('eval_arena')}
            className="text-left rounded-lg border border-slate-800 bg-[#060913] p-3 hover:border-blue-500/40 transition-colors"
          >
            <span className="font-semibold text-white block">4. Test &amp; Export Report</span>
            <span className="text-slate-400">Run a test in Model Evaluation and download a PDF/CSV in Reports.</span>
          </button>
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-5">
          <p className="text-xs font-medium text-slate-400">Analyzed Images &amp; Datasets</p>
          <p className="mt-2 font-mono text-3xl font-semibold text-white tabular-nums">{counts.infraImages ?? 0}</p>
          <p className="mt-1 text-xs text-emerald-400">
            {counts.verifiedGtImages ?? 0} verified GT · {counts.datasets} dataset(s)
          </p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-5">
          <p className="text-xs font-medium text-slate-400">Evaluation Tasks</p>
          <p className="mt-2 font-mono text-3xl font-semibold text-blue-400 tabular-nums">{counts.tasks}</p>
          <p className="mt-1 text-xs text-slate-400">{counts.validations} verifier audits logged</p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-5">
          <p className="text-xs font-medium text-slate-400">Experiments &amp; Runs</p>
          <p className="mt-2 font-mono text-3xl font-semibold text-violet-400 tabular-nums">
            {(counts.experiments ?? experiments.length) + counts.benchmarks}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {counts.experiments ?? experiments.length} arena · {counts.benchmarks} parametric
          </p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-5">
          <p className="text-xs font-medium text-slate-400">Available AI Models</p>
          <p className="mt-2 font-mono text-3xl font-semibold text-slate-100 tabular-nums">
            {counts.availableModels ?? 0}
          </p>
          <p className="mt-1 text-xs text-slate-400">{counts.visionAnalyses} vision analyses archived</p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-5">
          <p className="text-xs font-medium text-slate-400">Avg Processing Time</p>
          <p className="mt-2 font-mono text-3xl font-semibold text-amber-300 tabular-nums">
            {avgProcessingMs != null ? `${avgProcessingMs}ms` : 'N/A'}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {avgProcessingMs != null ? 'Measured across logged runs' : 'Run a vision check or test first'}
          </p>
        </div>
      </div>

      {/* Quick Module Launchers */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            id: 'image_intelligence' as ViewId,
            title: 'Image Intelligence',
            desc: 'Bulk upload, blur & dHash checks, AI inspection, overlays, and 10-mode Vision Lab.',
            icon: Eye,
            accent: 'text-blue-400',
          },
          {
            id: 'annotation_center' as ViewId,
            title: 'Annotation Center',
            desc: 'Draw bounding boxes & polygons, set 1–5 severity, or correct AI draft detections.',
            icon: PenTool,
            accent: 'text-emerald-400',
          },
          {
            id: 'ground_truth' as ViewId,
            title: 'Ground Truth Manager',
            desc: 'Multi-annotator review queue, disagreement flagging, and deterministic validation.',
            icon: CheckSquare,
            accent: 'text-emerald-400',
          },
          {
            id: 'task_factory' as ViewId,
            title: 'Visual Task Factory',
            desc: 'Convert verified images into Task Families A–E and parametric reasoning benchmarks.',
            icon: Sparkles,
            accent: 'text-violet-400',
          },
          {
            id: 'dataset_studio' as ViewId,
            title: 'Dataset Studio',
            desc: 'Manage train/val/test splits, versioning, JSON/CSV exports, and Bias Analyzer.',
            icon: Database,
            accent: 'text-slate-300',
          },
          {
            id: 'eval_arena' as ViewId,
            title: 'Model Evaluation Arena',
            desc: 'Benchmark Gemini and external providers across Task Families A–E with strict grading.',
            icon: FlaskConical,
            accent: 'text-blue-400',
          },
          {
            id: 'error_detective' as ViewId,
            title: 'Error Detective',
            desc: 'Inspect false positives, missed defects, localization offsets, and GT vs pred boxes.',
            icon: Bug,
            accent: 'text-rose-400',
          },
          {
            id: 'reports' as ViewId,
            title: 'Research Reports',
            desc: 'Export complete experiment & methodology reports as binary PDF, CSV, or JSON.',
            icon: FileText,
            accent: 'text-violet-400',
          },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => onNavigate(card.id)}
              className="text-left rounded-xl border border-slate-800 bg-[#0B1120] p-5 hover:border-slate-700 hover:bg-[#0F172A] transition-colors group"
            >
              <div className="flex items-center justify-between">
                <Icon className={`h-5 w-5 ${card.accent}`} aria-hidden="true" />
                <ArrowRight
                  className="h-4 w-4 text-slate-500 group-hover:text-white transition-colors"
                  aria-hidden="true"
                />
              </div>
              <h3 className="mt-3 font-display text-base font-semibold text-white">{card.title}</h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">{card.desc}</p>
            </button>
          );
        })}
      </div>

      {/* Task Corpus & Recent Experiments */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 rounded-xl border border-slate-800 bg-[#0B1120] p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display text-base font-semibold text-white">Task Corpus by Category</h3>
            <button
              type="button"
              onClick={() => onNavigate('dataset_studio')}
              className="text-xs font-medium text-blue-400 hover:text-blue-300"
            >
              Dataset Studio
            </button>
          </div>
          <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
            {(analytics?.tasksByCategory || []).map((row) => (
              <div key={row.category} className="flex items-center justify-between text-sm">
                <span className="text-slate-300 truncate pr-3">{CATEGORY_LABELS[row.category] || row.category}</span>
                <span className="font-mono text-xs font-semibold text-slate-100 tabular-nums shrink-0">
                  {row.count} tasks
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-7 rounded-xl border border-slate-800 bg-[#0B1120] p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display text-base font-semibold text-white">Recent Reproducible Experiments</h3>
            <button
              type="button"
              onClick={() => onNavigate('experiment_history')}
              className="text-xs font-medium text-blue-400 hover:text-blue-300"
            >
              Full Ledger
            </button>
          </div>

          {experiments.length === 0 && recentRuns.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-800 p-8 text-center">
              <BarChart3 className="h-7 w-7 text-slate-500 mx-auto mb-2" aria-hidden="true" />
              <p className="text-sm font-medium text-slate-200">No experiments recorded yet</p>
              <p className="mt-1 text-xs text-slate-400">
                VisualBench AI never invents evaluation metrics. Launch an evaluation in the Arena to compute Accuracy,
                Macro F1, Mean IoU, and mAP@0.5.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('eval_arena')}
                className="mt-4 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 transition-colors"
              >
                Open Evaluation Arena
              </button>
            </div>
          ) : experiments.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="pb-2.5 font-medium">Experiment</th>
                    <th className="pb-2.5 font-medium">Model</th>
                    <th className="pb-2.5 font-medium text-right">Cls Acc</th>
                    <th className="pb-2.5 font-medium text-right">Mean IoU</th>
                    <th className="pb-2.5 font-medium text-right">Latency</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {experiments.slice(0, 5).map((exp) => (
                    <tr key={exp.id} className="hover:bg-slate-800/30">
                      <td className="py-2.5 pr-3 font-medium text-slate-200">{exp.name}</td>
                      <td className="py-2.5 pr-3 font-mono text-slate-400">{exp.modelId}</td>
                      <td className="py-2.5 text-right font-mono text-emerald-400 tabular-nums">
                        {exp.metrics.classification ? `${exp.metrics.classification.accuracy}%` : 'N/A'}
                      </td>
                      <td className="py-2.5 text-right font-mono text-blue-400 tabular-nums">
                        {exp.metrics.detection ? exp.metrics.detection.meanIoU : 'N/A'}
                      </td>
                      <td className="py-2.5 text-right font-mono text-slate-300 tabular-nums">
                        {exp.metrics.avgLatencyMs}ms
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="pb-2.5 font-medium">Legacy Run</th>
                    <th className="pb-2.5 font-medium">Model</th>
                    <th className="pb-2.5 font-medium text-right">Tasks</th>
                    <th className="pb-2.5 font-medium text-right">Accuracy</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {recentRuns.slice(0, 5).map((run) => (
                    <tr key={run.id} className="hover:bg-slate-800/30">
                      <td className="py-2.5 pr-3 font-medium text-slate-200">{run.name}</td>
                      <td className="py-2.5 pr-3 text-slate-400">{run.model}</td>
                      <td className="py-2.5 text-right font-mono text-slate-300 tabular-nums">{run.totalTasks}</td>
                      <td className="py-2.5 text-right font-mono font-semibold text-emerald-400 tabular-nums">
                        {run.accuracy}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Dataset Performance & Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-xl border border-slate-800 bg-[#0B1120] p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display text-base font-semibold text-white">Dataset Performance Summary</h3>
            <button
              type="button"
              onClick={() => onNavigate('dataset_studio')}
              className="text-xs font-medium text-blue-400 hover:text-blue-300"
            >
              Manage Datasets
            </button>
          </div>
          {!analytics?.datasetPerformance || analytics.datasetPerformance.length === 0 ? (
            <p className="text-xs text-slate-400">No datasets registered yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="pb-2 font-medium">Dataset</th>
                    <th className="pb-2 font-medium text-right">Images</th>
                    <th className="pb-2 font-medium text-right">Verified Tasks</th>
                    <th className="pb-2 font-medium text-right">Exps</th>
                    <th className="pb-2 font-medium text-right">Avg Acc</th>
                    <th className="pb-2 font-medium text-right">Avg IoU</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 font-mono">
                  {analytics.datasetPerformance.map((ds) => (
                    <tr key={ds.datasetId} className="hover:bg-slate-800/30">
                      <td className="py-2.5 pr-3 font-sans font-medium text-slate-200">{ds.name}</td>
                      <td className="py-2.5 text-right text-slate-300 tabular-nums">{ds.imageCount}</td>
                      <td className="py-2.5 text-right text-slate-300 tabular-nums">
                        {ds.verifiedCount}/{ds.taskCount}
                      </td>
                      <td className="py-2.5 text-right text-slate-300 tabular-nums">{ds.experimentCount}</td>
                      <td className="py-2.5 text-right text-emerald-400 tabular-nums">
                        {ds.avgClassificationAccuracy != null ? `${ds.avgClassificationAccuracy}%` : 'N/A'}
                      </td>
                      <td className="py-2.5 text-right text-blue-400 tabular-nums">
                        {ds.avgMeanIoU != null ? ds.avgMeanIoU : 'N/A'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 rounded-xl border border-slate-800 bg-[#0B1120] p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display text-base font-semibold text-white">Recent Activity</h3>
            <span className="text-[11px] font-mono text-slate-400">Live SQLite Log</span>
          </div>
          {!analytics?.recentActivity || analytics.recentActivity.length === 0 ? (
            <p className="text-xs text-slate-400">No recent uploads, analyses, or experiments logged yet.</p>
          ) : (
            <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
              {analytics.recentActivity.map((item) => (
                <div
                  key={`${item.kind}_${item.id}`}
                  className="rounded-lg border border-slate-800 bg-[#060913] px-3 py-2 text-xs flex items-start justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-slate-200 truncate">{item.title}</p>
                    <p className="text-[11px] text-slate-400 truncate">
                      {item.kind.toUpperCase()} · {item.detail}
                    </p>
                  </div>
                  <span className="font-mono text-[11px] text-slate-500 shrink-0">
                    {new Date(item.timestamp).toLocaleDateString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
