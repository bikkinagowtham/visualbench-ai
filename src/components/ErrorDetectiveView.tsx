import { Bug, CheckCircle2, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { ExperimentRecord, ExperimentResultRecord, InfraImageRecord } from '../types';
import { BeginnerGuideCard } from './BeginnerGuideCard';

interface ErrorDetectiveViewProps {
  experiments: ExperimentRecord[];
}

const ERROR_CATEGORIES = [
  'all',
  'false_positive',
  'false_negative',
  'incorrect_classification',
  'localization_error',
  'missed_defect',
  'incorrect_severity',
  'invalid_structured_output',
  'low_confidence_prediction',
  'verified_match',
];

export function ErrorDetectiveView({ experiments }: ErrorDetectiveViewProps) {
  const [selectedExpId, setSelectedExpId] = useState(experiments[0]?.id || '');
  const [results, setResults] = useState<ExperimentResultRecord[]>([]);
  const [imagesById, setImagesById] = useState<Map<string, InfraImageRecord>>(new Map());
  const [errorFilter, setErrorFilter] = useState('all');
  const [selectedResultId, setSelectedResultId] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api
      .getInfraImages({ datasetId: 'all' }, controller.signal)
      .then((res) => {
        setImagesById(new Map(res.images.map((i) => [i.id, i])));
      })
      .catch((err) => {
        if ((err as Error)?.name !== 'AbortError') {
          setErrorMsg(err instanceof Error ? err.message : 'Failed to load reference images.');
        }
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (experiments.length > 0 && !selectedExpId) {
      setSelectedExpId(experiments[0].id);
    }
  }, [experiments]);

  useEffect(() => {
    if (!selectedExpId) return;
    const controller = new AbortController();
    api
      .getExperimentDetails(selectedExpId, controller.signal)
      .then((res) => {
        setResults(res.results);
        setErrorMsg(null);
        const firstErr = res.results.find((r) => !r.isCorrect) || res.results[0];
        setSelectedResultId(firstErr?.id || '');
      })
      .catch((err) => {
        if ((err as Error)?.name !== 'AbortError') {
          setErrorMsg(err instanceof Error ? err.message : 'Failed to load experiment results.');
        }
      });
    return () => controller.abort();
  }, [selectedExpId]);

  const filtered = results.filter((r) => errorFilter === 'all' || r.errorCategory === errorFilter);
  const activeResult = filtered.find((r) => r.id === selectedResultId) || filtered[0] || null;
  const activeImage = activeResult?.imageId ? imagesById.get(activeResult.imageId) || null : null;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold text-white">AI Error Detective</h2>
        <p className="mt-1 text-sm text-slate-400">
          Evidence-based failure inspector comparing original infrastructure imagery, verified ground truth, and
          predicted bounding boxes across 8 failure categories.
        </p>
      </div>

      <BeginnerGuideCard
        featureName="Error Detective"
        whatIsIt="This tool works like a magnifying glass for AI mistakes. It shows you the exact photo, the green human answer box, and the red AI guess box side by side."
        whyUseful="Knowing an AI failed is not enough—seeing why it failed helps you collect better photos or improve your prompt."
        steps={[
          'Choose a saved experiment from the first dropdown menu.',
          'Filter by a mistake type (such as false_positive or missed_defect) or keep All Outcomes.',
          'Click any case on the left to inspect the photo and see the plain-text explanation on the right.',
        ]}
        example="You filter by 'missed_defect' and see that the AI missed a faded crosswalk because the street was in deep shadow."
        buttonGuides={[
          { button: 'Experiment Dropdown', effect: 'Switches between your saved AI test runs.' },
          { button: 'Outcome Filter', effect: 'Filters the list to show only one kind of mistake or only right answers.' },
        ]}
        defaultOpen={false}
      />

      {errorMsg && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">{errorMsg}</div>
      )}

      {experiments.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-12 text-center space-y-2">
          <Bug className="h-8 w-8 text-rose-400 mx-auto" />
          <p className="text-sm font-medium text-white">No experiments available to audit</p>
          <p className="text-xs text-slate-400">
            Execute an experiment in the Model Evaluation Arena first to inspect individual model failures.
          </p>
        </div>
      ) : (
        <>
          <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-4 flex flex-wrap items-center gap-3">
            <select
              value={selectedExpId}
              onChange={(e) => setSelectedExpId(e.target.value)}
              className="rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white max-w-sm"
            >
              {experiments.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name} ({e.modelId})
                </option>
              ))}
            </select>
            <select
              value={errorFilter}
              onChange={(e) => setErrorFilter(e.target.value)}
              className="rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white"
            >
              {ERROR_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c === 'all' ? 'All Outcomes' : c}
                </option>
              ))}
            </select>
            <span className="text-xs font-mono text-slate-400 ml-auto">
              Showing {filtered.length} / {results.length} tasks
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Case List */}
            <div className="lg:col-span-4 rounded-xl border border-slate-800 bg-[#0B1120] p-4 space-y-2 max-h-[580px] overflow-y-auto">
              {filtered.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelectedResultId(r.id)}
                  className={`w-full text-left rounded-lg border p-3 transition-colors ${
                    activeResult?.id === r.id
                      ? 'border-blue-500 bg-blue-950/25'
                      : 'border-slate-800 bg-[#060913] hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono text-blue-300">{r.taskFamily}</span>
                    <span className={r.isCorrect ? 'text-emerald-400' : 'text-rose-400 font-semibold'}>
                      {r.errorCategory}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-300 line-clamp-2">{r.explanation}</p>
                </button>
              ))}
            </div>

            {/* Visual Evidence Inspector */}
            <div className="lg:col-span-8 space-y-4">
              {activeResult ? (
                <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-800">
                    <div className="flex items-center gap-2 text-sm font-semibold text-white">
                      {activeResult.isCorrect ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                      ) : (
                        <XCircle className="h-4 w-4 text-rose-400" />
                      )}
                      <span>{activeResult.errorCategory}</span>
                    </div>
                    <div className="font-mono text-xs text-slate-400">
                      {activeResult.iouScore != null ? `IoU: ${activeResult.iouScore} · ` : ''}
                      {activeResult.severityError != null ? `Sev Err: ${activeResult.severityError} · ` : ''}
                      {activeResult.confidence != null ? `Conf: ${Math.round(activeResult.confidence * 100)}% · ` : ''}
                      {activeResult.latencyMs}ms
                    </div>
                  </div>

                  {activeImage && (
                    <div className="relative rounded-xl border border-slate-800 bg-[#060913] overflow-hidden">
                      <img
                        src={activeImage.dataUrl}
                        alt={activeImage.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-auto max-h-[380px] object-contain mx-auto block"
                      />
                      <svg
                        viewBox="0 0 1000 1000"
                        preserveAspectRatio="none"
                        className="pointer-events-none absolute inset-0 h-full w-full"
                      >
                        {(activeResult.groundTruth.bboxes || []).map((b, i) => (
                          <g key={`gt_${i}`}>
                            <rect
                              x={b.xmin}
                              y={b.ymin}
                              width={Math.max(4, b.xmax - b.xmin)}
                              height={Math.max(4, b.ymax - b.ymin)}
                              fill="none"
                              stroke="#10B981"
                              strokeWidth="5"
                            />
                            <text x={b.xmin + 6} y={Math.max(24, b.ymin - 6)} fill="#34D399" fontSize="22" fontWeight="700">
                              GT: {b.label}
                            </text>
                          </g>
                        ))}
                        {(activeResult.prediction.bboxes || []).map((b, i) => (
                          <g key={`pr_${i}`}>
                            <rect
                              x={b.xmin}
                              y={b.ymin}
                              width={Math.max(4, b.xmax - b.xmin)}
                              height={Math.max(4, b.ymax - b.ymin)}
                              fill="none"
                              stroke="#F43F5E"
                              strokeDasharray="10 6"
                              strokeWidth="5"
                            />
                            <text x={b.xmin + 6} y={Math.min(980, b.ymax + 24)} fill="#FB7185" fontSize="22" fontWeight="700">
                              PRED: {b.label}
                            </text>
                          </g>
                        ))}
                      </svg>
                    </div>
                  )}

                  <div className="rounded-lg border border-slate-800 bg-[#060913] p-4 space-y-2 text-xs">
                    <p className="text-slate-200 font-medium">Evidence-Based Explanation</p>
                    <p className="text-slate-300">{activeResult.explanation}</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-800 font-mono text-[11px]">
                      <div>
                        <span className="text-emerald-400 block mb-1">Human-Verified Ground Truth</span>
                        <pre className="whitespace-pre-wrap text-slate-300">
                          {JSON.stringify(activeResult.groundTruth, null, 2)}
                        </pre>
                      </div>
                      <div>
                        <span className="text-rose-400 block mb-1">Model Prediction</span>
                        <pre className="whitespace-pre-wrap text-slate-300">
                          {JSON.stringify(activeResult.prediction, null, 2)}
                        </pre>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-12 text-center text-xs text-slate-400">
                  No results matched the selected error category.
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
