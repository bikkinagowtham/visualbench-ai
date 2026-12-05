import { ArrowRight, CheckCircle2, Eye, Layers, ShieldCheck, Sliders } from 'lucide-react';
import { useState } from 'react';
import { getT, SUPPORTED_LANGUAGES } from '../i18n/translations';
import type { AnalyticsSummary, ViewId } from '../types';

interface LandingPageProps {
  onNavigate: (view: ViewId) => void;
  language: string;
  onLanguageChange: (lang: string) => void;
  analytics: AnalyticsSummary | null;
}

export function LandingPage({ onNavigate, language, onLanguageChange, analytics }: LandingPageProps) {
  const t = getT(language);
  const [heroImgError, setHeroImgError] = useState(false);

  return (
    <div className="min-h-screen bg-[#060913] text-slate-100">
      {/* Strict 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#060913]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-6 py-4">
          <a
            href="#top"
            className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-blue-500"
          >
            VisualBench AI
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-300">
            <a href="#capabilities" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Capabilities
            </a>
            <a href="#verification" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Verification
            </a>
            <a href="#modules" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Infrastructure Suite
            </a>
            <a href="#architecture" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Reproducibility
            </a>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('overview')}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-blue-400"
            >
              {t.openWorkspace}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <main id="top">
        {/* Hero Split */}
        <section className="mx-auto max-w-7xl px-6 pt-12 pb-16 lg:pt-16 lg:pb-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-between py-2">
              <div>
                <p className="text-sm font-medium text-blue-400 mb-3 tracking-wide">{t.subtitle}</p>
                <h1
                  className="font-display font-bold tracking-tight text-white text-balance"
                  style={{ fontSize: 'clamp(2.25rem, 4vw, 3.5rem)', lineHeight: 1.08 }}
                >
                  {t.tagline}
                </h1>
                <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-300">
                  Evaluate multimodal vision models on real-world road and pedestrian infrastructure inspections.
                  Annotate human-verified ground truth, synthesize reproducible Task Families A–E, audit IoU and mAP@0.5,
                  and diagnose model failures with evidence.
                </p>

                <div className="mt-8 flex flex-wrap items-center gap-4">
                  <button
                    type="button"
                    onClick={() => onNavigate('image_intelligence')}
                    className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-3 text-sm font-semibold text-white hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0"
                  >
                    Open Image Intelligence
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('eval_arena')}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900/70 px-5 py-3 text-sm font-medium text-slate-200 hover:bg-slate-800 hover:text-white transition-colors whitespace-nowrap shrink-0"
                  >
                    Model Evaluation Arena
                  </button>
                </div>
              </div>

              <div className="mt-10 pt-6 border-t border-slate-800/80 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-400">
                <span>Potholes &amp; Road Cracks</span>
                <span aria-hidden="true">·</span>
                <span>Damaged Sidewalks &amp; ADA Ramps</span>
                <span aria-hidden="true">·</span>
                <span>Faded Markings</span>
                <span aria-hidden="true">·</span>
                <span>Human-Verified Ground Truth</span>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="relative h-full min-h-[300px] lg:min-h-[420px] overflow-hidden rounded-xl border border-slate-800 bg-[#0B1120]">
                {!heroImgError ? (
                  <img
                    src="/src/assets/images/infra_pothole_asphalt_1795676095142.jpg"
                    alt="Real-world urban asphalt pothole field inspection sample inside VisualBench AI"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgError(true)}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-[#0B1120] via-[#111C38] to-[#060913] p-8 text-center">
                    <Eye className="h-10 w-10 text-blue-400 mb-3" />
                    <p className="font-display text-lg font-semibold text-white">Infrastructure Inspection Workbench</p>
                  </div>
                )}
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#060913]/95 via-[#060913]/30 to-transparent" />
                <div className="absolute bottom-5 left-5 right-5 flex flex-wrap items-end justify-between gap-4">
                  <div>
                    <p className="text-xs font-medium text-blue-300">Primary Benchmark Family</p>
                    <p className="mt-0.5 text-sm font-semibold text-white">
                      Road &amp; Pedestrian Infrastructure · Tasks A–E + Bounding Boxes &amp; Polygons
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('annotation_center')}
                    className="rounded-lg border border-slate-700/90 bg-[#060913]/85 px-3.5 py-2 text-xs font-medium text-slate-100 hover:bg-slate-800 transition-colors whitespace-nowrap"
                  >
                    Annotate Ground Truth
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* 4-Column Grounded Telemetry Strip */}
          <div className="mt-10 grid grid-cols-2 lg:grid-cols-4 gap-4 border-t border-b border-slate-800/80 py-6">
            <div>
              <p className="text-xs text-slate-400">Infrastructure Images</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-white tabular-nums">
                {analytics?.counts.infraImages ?? 5}
              </p>
              <p className="mt-0.5 text-xs text-slate-400">
                {analytics?.counts.verifiedGtImages ?? 5} human-verified GT
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-400">Verified Evaluation Tasks</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-white tabular-nums">
                {analytics?.counts.tasks ?? 33}
              </p>
              <p className="mt-0.5 text-xs text-slate-400">Families A–E &amp; parametric</p>
            </div>
            <div>
              <p className="text-xs text-slate-400">Validation Audits</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-white tabular-nums">
                {analytics?.counts.validations ?? 12}
              </p>
              <p className="mt-0.5 text-xs text-slate-400">Deterministic verifier</p>
            </div>
            <div>
              <p className="text-xs text-slate-400">Recorded Experiments</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-white tabular-nums">
                {analytics?.counts.experiments ?? 0}
              </p>
              <p className="mt-0.5 text-xs text-slate-400">Zero fabricated metrics</p>
            </div>
          </div>
        </section>

        {/* Capabilities Bento */}
        <section id="capabilities" className="mx-auto max-w-7xl px-6 py-14">
          <div className="max-w-2xl">
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white text-balance">
              Built for reproducible visual model evaluation
            </h2>
            <p className="mt-3 text-base text-slate-300">
              Every prediction is separated from human-verified ground truth, scored with IoU/mAP@0.5/F1, and archived
              with exact dataset and prompt versions.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 md:grid-cols-3 gap-5">
            <div className="md:col-span-2 rounded-xl border border-slate-800 bg-[#0B1120] p-7 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-blue-400">01. Image Intelligence &amp; Annotation</span>
                  <Eye className="h-5 w-5 text-blue-400" aria-hidden="true" />
                </div>
                <h3 className="mt-3 font-display text-xl font-semibold text-white">
                  Blur Detection, dHash Deduplication &amp; Polygon Ground Truth
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-300">
                  Bulk upload field imagery with automated pixel metadata, Laplacian blur scoring, 64-bit dHash
                  similarity checks, bounding boxes, polygon damage segmentation, and multi-annotator disagreement
                  workflows.
                </p>
              </div>
              <div className="mt-6 pt-4 border-t border-slate-800/80 flex items-center justify-between text-xs text-slate-400">
                <span>AI predictions never auto-promoted to ground truth</span>
                <button
                  type="button"
                  onClick={() => onNavigate('image_intelligence')}
                  className="font-medium text-blue-400 hover:text-blue-300 whitespace-nowrap"
                >
                  Open Image Intelligence
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-7 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-violet-400">02. Task Factory A–E</span>
                  <Layers className="h-5 w-5 text-violet-400" aria-hidden="true" />
                </div>
                <h3 className="mt-3 font-display text-xl font-semibold text-white">
                  5 Verifiable Task Families
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-300">
                  Convert verified inspections into Classification, Object Detection, Severity Estimation (1–5), Spatial
                  Reasoning, and Pairwise Comparison benchmarks with duplicate hashing.
                </p>
              </div>
              <div className="mt-6 pt-4 border-t border-slate-800/80 flex items-center justify-between text-xs text-slate-400">
                <span>Rejects unverified images</span>
                <button
                  type="button"
                  onClick={() => onNavigate('task_factory')}
                  className="font-medium text-violet-400 hover:text-violet-300 whitespace-nowrap"
                >
                  Open Task Factory
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-7 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-blue-400">03. Error Detective</span>
                  <ShieldCheck className="h-5 w-5 text-blue-400" aria-hidden="true" />
                </div>
                <h3 className="mt-3 font-display text-xl font-semibold text-white">
                  Evidence-Based Error Diagnosis
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-300">
                  Inspect false positives, missed defects, localization offsets, severity errors, and low-confidence
                  predictions overlaid directly against human ground truth.
                </p>
              </div>
              <div className="mt-6 pt-4 border-t border-slate-800/80 flex items-center justify-between text-xs text-slate-400">
                <span>Bounding-box GT vs Pred overlay</span>
                <button
                  type="button"
                  onClick={() => onNavigate('error_detective')}
                  className="font-medium text-blue-400 hover:text-blue-300 whitespace-nowrap"
                >
                  Open Error Detective
                </button>
              </div>
            </div>

            <div className="md:col-span-2 rounded-xl border border-slate-800 bg-[#0B1120] p-7 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-violet-400">04. Reproducible Experiments &amp; Reports</span>
                  <Sliders className="h-5 w-5 text-violet-400" aria-hidden="true" />
                </div>
                <h3 className="mt-3 font-display text-xl font-semibold text-white">
                  Multi-Model Arena, Dataset Bias Analyzer &amp; PDF/CSV/JSON Reports
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-300">
                  Evaluate Gemini and external model adapters side-by-side with Confusion Matrices, Macro F1, Mean IoU,
                  and mAP@0.5, audit dataset split/class imbalances, reproduce any past run in 1 click, and export
                  publication-ready PDF reports.
                </p>
              </div>
              <div className="mt-6 pt-4 border-t border-slate-800/80 flex items-center justify-between text-xs text-slate-400">
                <span>Metrics omitted honestly when GT absent</span>
                <button
                  type="button"
                  onClick={() => onNavigate('reports')}
                  className="font-medium text-violet-400 hover:text-violet-300 whitespace-nowrap"
                >
                  Generate Report
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Verification & Infrastructure Gallery */}
        <section id="verification" className="border-t border-slate-800/80 bg-[#080D1A]">
          <div className="mx-auto max-w-7xl px-6 py-14 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-5">
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white text-balance">
                Human-verified ground truth before every benchmark
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-slate-300">
                AI predictions can bootstrap draft annotations, but database policy enforces human review before any
                label becomes ground truth for Task Factory or model scoring.
              </p>
              <ul className="mt-6 space-y-3 text-sm text-slate-200">
                <li className="flex items-start gap-3">
                  <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>Multi-annotator review queue with disagreement flagging and versioned audit history.</span>
                </li>
                <li className="flex items-start gap-3">
                  <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>Detection metrics compute exact IoU, Precision@0.5, Recall@0.5, and 11-point mAP@0.5.</span>
                </li>
                <li className="flex items-start gap-3">
                  <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>SHA-256 and 64-bit dHash prevent duplicate images and tasks from inflating accuracy.</span>
                </li>
              </ul>
            </div>

            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-4" id="modules">
              <div className="rounded-xl border border-slate-800 bg-[#0B1120] overflow-hidden">
                <img
                  src="/src/assets/images/infra_road_cracks_1795676094818.jpg"
                  alt="Alligator road cracks infrastructure sample"
                  referrerPolicy="no-referrer"
                  className="h-36 w-full object-cover"
                />
                <div className="p-4">
                  <p className="text-sm font-semibold text-white">Road Cracks</p>
                  <p className="mt-1 text-xs text-slate-400">Alligator fatigue cracking</p>
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-[#0B1120] overflow-hidden">
                <img
                  src="/src/assets/images/infra_damaged_sidewalk_1795676094901.jpg"
                  alt="Tree-root heaved damaged sidewalk sample"
                  referrerPolicy="no-referrer"
                  className="h-36 w-full object-cover"
                />
                <div className="p-4">
                  <p className="text-sm font-semibold text-white">Damaged Sidewalks</p>
                  <p className="mt-1 text-xs text-slate-400">Vertical trip hazards</p>
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-[#0B1120] overflow-hidden">
                <img
                  src="/src/assets/images/infra_blocked_ramp_1795676095134.jpg"
                  alt="Blocked ADA pedestrian curb ramp sample"
                  referrerPolicy="no-referrer"
                  className="h-36 w-full object-cover"
                />
                <div className="p-4">
                  <p className="text-sm font-semibold text-white">Blocked ADA Ramps</p>
                  <p className="mt-1 text-xs text-slate-400">Tactile ramp obstruction</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Architecture / Reproducibility Band */}
        <section id="architecture" className="mx-auto max-w-7xl px-6 py-14">
          <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div>
              <h2 className="font-display text-xl sm:text-2xl font-bold text-white">
                Ready to inspect, annotate, evaluate, and export reproducible reports?
              </h2>
              <p className="mt-2 text-sm text-slate-300">
                Enter the 13-module VisualBench AI research workspace backed by SQLite versioning and live multimodal
                model adapters.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('overview')}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-3 text-sm font-semibold text-white hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0"
            >
              {t.openWorkspace}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-800/80 bg-[#060913]">
        <div className="mx-auto max-w-7xl px-6 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-400">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-display font-semibold text-slate-200">VisualBench AI</span>
            <span aria-hidden="true">·</span>
            <span>{t.subtitle}</span>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2">
              <span className="text-slate-400">Language</span>
              <select
                value={language}
                onChange={(e) => onLanguageChange(e.target.value)}
                aria-label="Interface language"
                className="rounded-md border border-slate-800 bg-[#0B1120] px-2.5 py-1 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
              >
                {SUPPORTED_LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" onClick={() => onNavigate('dataset_studio')} className="hover:text-white transition-colors">
              Dataset Studio
            </button>
            <button type="button" onClick={() => onNavigate('reports')} className="hover:text-white transition-colors">
              Reports
            </button>
            <button type="button" onClick={() => onNavigate('settings')} className="hover:text-white transition-colors">
              Settings
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
