import { History, Loader2, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { api } from '../lib/api';
import type { ExperimentRecord } from '../types';
import { BeginnerGuideCard } from './BeginnerGuideCard';

interface ExperimentHistoryViewProps {
  experiments: ExperimentRecord[];
  onRefresh: () => void;
}

export function ExperimentHistoryView({ experiments, onRefresh }: ExperimentHistoryViewProps) {
  const [reproducingId, setReproducingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleReproduce = async (id: string) => {
    setReproducingId(id);
    setNotice(null);
    setError(null);
    try {
      const res = await api.reproduceExperiment(id);
      setNotice(`Reproduced experiment as "${res.experiment.name}" (${res.experiment.id}).`);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reproduce experiment.');
    } finally {
      setReproducingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold text-white">Reproducible Experiment Ledger</h2>
        <p className="mt-1 text-sm text-slate-400">
          Every run logs dataset version, task version, model provider, prompt version, and error logs for 1-click
          reproducibility.
        </p>
      </div>

      <BeginnerGuideCard
        featureName="Experiment History"
        whatIsIt="This is your lab notebook. It saves every AI test you run, along with the dataset version, prompt version, model name, and scores."
        whyUseful="You can look back at older tests or click one button to repeat an exact test later to check if results stay consistent."
        steps={[
          'Browse your past experiments listed from newest to oldest.',
          'Compare Accuracy, Macro F1, and Mean IoU scores across cards.',
          'Click Reproduce Experiment on any card to re-run that exact setup again.',
        ]}
        example="After updating your prompt, you click Reproduce Experiment on last week's run to see if the new run gets a higher score on the exact same tasks."
        buttonGuides={[
          { button: 'Reproduce Experiment', effect: 'Repeats the exact same dataset, model, and settings to verify consistent results.' },
        ]}
        defaultOpen={false}
      />

      {error && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">{error}</div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/20 p-3 text-xs text-emerald-300">
          {notice}
        </div>
      )}

      {experiments.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-12 text-center space-y-2">
          <History className="h-8 w-8 text-slate-500 mx-auto" />
          <p className="text-sm font-medium text-white">No experiments recorded yet</p>
          <p className="text-xs text-slate-400">
            Execute an evaluation in the Model Evaluation Arena to populate the reproducibility ledger.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {experiments.map((exp) => (
            <div key={exp.id} className="rounded-xl border border-slate-800 bg-[#0B1120] p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-base font-semibold text-white">{exp.name}</h3>
                  <p className="mt-0.5 font-mono text-xs text-slate-400">
                    {exp.id} · Dataset {exp.datasetId} (v{exp.datasetVersion}) · Task v{exp.taskVersion} · Prompt{' '}
                    {exp.promptVersion}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={reproducingId === exp.id}
                  onClick={() => handleReproduce(exp.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#060913] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50"
                >
                  {reproducingId === exp.id ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5 text-blue-400" />
                  )}
                  Reproduce Experiment
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 rounded-lg border border-slate-800 bg-[#060913] p-3 text-xs font-mono">
                <div>
                  <span className="text-slate-500 block">Provider / Model</span>
                  <span className="text-white">{exp.modelId}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Cls Accuracy</span>
                  <span className="text-emerald-400">
                    {exp.metrics.classification ? `${exp.metrics.classification.accuracy}%` : 'N/A'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Macro F1</span>
                  <span className="text-blue-400">
                    {exp.metrics.classification ? `${exp.metrics.classification.macroF1}%` : 'N/A'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Mean IoU</span>
                  <span className="text-violet-300">
                    {exp.metrics.detection ? exp.metrics.detection.meanIoU : 'N/A'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">mAP@0.5</span>
                  <span className="text-violet-300">
                    {exp.metrics.detection ? `${exp.metrics.detection.mAP50}%` : 'N/A'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Timestamp</span>
                  <span className="text-slate-300">{new Date(exp.createdAt).toLocaleDateString()}</span>
                </div>
              </div>

              {exp.errorLog.length > 0 && (
                <div className="text-xs text-rose-300 font-mono">
                  Error Log ({exp.errorLog.length}): {exp.errorLog[0]}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
