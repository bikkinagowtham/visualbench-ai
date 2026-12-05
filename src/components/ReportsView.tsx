import { Download, FileText } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { ResearchReportData } from '../types';
import { BeginnerGuideCard } from './BeginnerGuideCard';

export function ReportsView() {
  const [report, setReport] = useState<ResearchReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadReport = async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getResearchReport(signal);
      setReport(res.report);
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        setError(err instanceof Error ? err.message : 'Failed to compile research report.');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    loadReport(controller.signal);
    return () => controller.abort();
  }, []);

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-12 text-center text-sm text-slate-400">
        Compiling live SQLite research report...
      </div>
    );
  }

  if (error || !report) {
    return (
      <div className="rounded-xl border border-rose-500/40 bg-rose-950/20 p-8 text-center space-y-3">
        <p className="text-sm font-medium text-rose-200">{error || 'Research report could not be loaded.'}</p>
        <button
          type="button"
          onClick={() => loadReport()}
          className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
        >
          Retry Report Compilation
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">Research Report Generator</h2>
          <p className="mt-1 text-sm text-slate-400">
            Publication-ready summary generated exclusively from verified database records and measured experiment logs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/api/reports/export?format=pdf"
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
          >
            <Download className="h-3.5 w-3.5" /> Export PDF
          </a>
          <a
            href="/api/reports/export?format=csv"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0B1120] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5" /> Export CSV
          </a>
          <a
            href="/api/reports/export?format=json"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0B1120] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5" /> Export JSON
          </a>
        </div>
      </div>

      <BeginnerGuideCard
        featureName="Reports and Export"
        whatIsIt="This page puts all your project details, dataset counts, Ground Truth rules, and real experiment scores into one clean, ready-to-share report."
        whyUseful="You do not have to copy numbers by hand into a document or slide deck. Everything is compiled automatically from your real test records."
        steps={[
          'Read through Sections 1 to 5 below to review your project summary, dataset gaps, and model scores.',
          'Choose the file type you need in the top-right corner.',
          'Click Export PDF for a clean printable report, Export CSV for Excel/Sheets, or Export JSON for code tools.',
        ]}
        example="At the end of a street-safety project, a student clicks Export PDF and hands a neat multi-page report with real pothole accuracy numbers to their teacher."
        buttonGuides={[
          { button: 'Export PDF', effect: 'Downloads a formatted multi-page PDF document ready to read, print, or email.' },
          { button: 'Export CSV', effect: 'Downloads your experiment score table as a spreadsheet (.csv) for Excel or Google Sheets.' },
          { button: 'Export JSON', effect: 'Downloads the full structured report data (.json) for software or research pipelines.' },
        ]}
      />

      <p className="text-xs text-slate-400">
        Need help picking a format? Pick <strong className="text-white">PDF</strong> to read or share with others,{' '}
        <strong className="text-white">CSV</strong> to open tables in Excel, or{' '}
        <strong className="text-white">JSON</strong> for programming tools.
      </p>

      <article className="rounded-xl border border-slate-800 bg-[#0B1120] p-8 space-y-6 text-sm leading-relaxed text-slate-300">
        <header className="border-b border-slate-800 pb-5">
          <div className="flex items-center gap-2 text-xs text-blue-400 font-semibold">
            <FileText className="h-4 w-4" />
            <span>GENERATED {new Date(report.generatedAt).toLocaleString()}</span>
          </div>
          <h3 className="mt-2 font-display text-2xl font-bold text-white">{report.title}</h3>
          <p className="text-sm text-slate-400">{report.subtitle}</p>
        </header>

        <section className="space-y-2">
          <h4 className="font-display text-base font-semibold text-white">1. Problem Statement &amp; Image Family</h4>
          <p>{report.problemStatement}</p>
          <p className="text-slate-400">{report.imageFamilyDescription}</p>
        </section>

        <section className="space-y-2">
          <h4 className="font-display text-base font-semibold text-white">
            2. Dataset &amp; Ground Truth Methodology
          </h4>
          <p className="font-mono text-xs text-slate-200">
            Datasets: {report.datasetMethodology.totalDatasets} · Images: {report.datasetMethodology.totalImages} ·
            Human-Verified GT Images: {report.datasetMethodology.verifiedGroundTruthImages} · Approved GT Annotations:{' '}
            {report.groundTruthVerification.humanVerifiedAnnotations} · Disputed:{' '}
            {report.groundTruthVerification.disputedAnnotations}
          </p>
          <p className="text-xs text-emerald-300">{report.groundTruthVerification.policy}</p>
        </section>

        <section className="space-y-2">
          <h4 className="font-display text-base font-semibold text-white">
            3. Visual Task Factory &amp; Duplicate Prevention
          </h4>
          <p className="text-xs font-mono text-blue-300">Total Tasks Stored: {report.taskGenerationMethodology.totalTasks}</p>
          <ul className="list-disc pl-5 text-xs space-y-1">
            {report.taskGenerationMethodology.taskFamilies.map((f, i) => (
              <li key={i}>{f}</li>
            ))}
          </ul>
          <p className="text-xs text-slate-400">{report.taskGenerationMethodology.duplicatePrevention}</p>
        </section>

        <section className="space-y-2">
          <h4 className="font-display text-base font-semibold text-white">4. Model Evaluation Summary</h4>
          {report.evaluationSummary.latestMetrics.length === 0 ? (
            <p className="text-xs text-slate-400">
              No evaluation experiments have been recorded yet. Execute an evaluation run to populate empirical
              comparison tables.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs font-mono">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="py-2">Experiment</th>
                    <th className="py-2">Model</th>
                    <th className="py-2 text-right">Acc</th>
                    <th className="py-2 text-right">Macro F1</th>
                    <th className="py-2 text-right">Mean IoU</th>
                    <th className="py-2 text-right">mAP@0.5</th>
                    <th className="py-2 text-right">Latency</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {report.evaluationSummary.latestMetrics.map((m) => (
                    <tr key={m.experimentId}>
                      <td className="py-2 pr-2 font-sans text-white">{m.name}</td>
                      <td className="py-2 pr-2 text-slate-300">{m.model}</td>
                      <td className="py-2 text-right text-emerald-400">{m.accuracy ?? 'N/A'}%</td>
                      <td className="py-2 text-right text-blue-400">{m.f1 ?? 'N/A'}%</td>
                      <td className="py-2 text-right text-violet-300">{m.meanIoU ?? 'N/A'}</td>
                      <td className="py-2 text-right text-violet-300">{m.mAP50 ?? 'N/A'}%</td>
                      <td className="py-2 text-right text-slate-300">{m.avgLatencyMs}ms</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-lg border border-slate-800 bg-[#060913] p-4 space-y-2 text-xs">
            <h5 className="font-semibold text-emerald-400">Observed Strengths</h5>
            {report.strengths.map((s, i) => (
              <p key={i}>{s}</p>
            ))}
          </div>
          <div className="rounded-lg border border-slate-800 bg-[#060913] p-4 space-y-2 text-xs">
            <h5 className="font-semibold text-amber-300">Observed Weaknesses</h5>
            {report.weaknesses.map((w, i) => (
              <p key={i}>{w}</p>
            ))}
          </div>
        </section>

        <section className="space-y-2 text-xs">
          <h4 className="font-display text-base font-semibold text-white">5. Dataset Limitations &amp; Next Steps</h4>
          <ul className="list-disc pl-5 space-y-1 text-slate-300">
            {report.datasetMethodology.limitations.map((l, i) => (
              <li key={`l_${i}`}>{l}</li>
            ))}
            {report.futureImprovements.map((imp, i) => (
              <li key={`f_${i}`} className="text-blue-300">
                {imp}
              </li>
            ))}
          </ul>
        </section>
      </article>
    </div>
  );
}
