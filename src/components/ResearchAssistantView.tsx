import { Bot, Loader2, Send } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { BenchmarkRunRecord, ExperimentRecord, ModelOption } from '../types';
import { BeginnerGuideCard } from './BeginnerGuideCard';

interface ResearchAssistantViewProps {
  runs: BenchmarkRunRecord[];
  experiments: ExperimentRecord[];
  models: ModelOption[];
  defaultModel: string;
  language: string;
  geminiConfigured: boolean;
}

const SUGGESTED_PROMPTS = [
  'Compare our latest infrastructure model experiments on classification F1, Mean IoU, and mAP@0.5.',
  'Analyze the top failure categories in our Error Detective logs and propose targeted dataset improvements.',
  'Identify dataset class imbalance or missing degraded-visibility samples across our road infrastructure images.',
  'Explain why human-verified ground truth separation prevents self-grading bias in Task Families A–E.',
];

export function ResearchAssistantView({
  runs,
  experiments,
  models,
  defaultModel,
  language,
  geminiConfigured,
}: ResearchAssistantViewProps) {
  const [prompt, setPrompt] = useState('');
  const [selectedFocus, setSelectedFocus] = useState('');
  const [selectedModel, setSelectedModel] = useState(defaultModel);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<
    Array<{
      id: string;
      runId: string | null;
      model: string;
      prompt: string;
      responseText: string;
      isAiGenerated: boolean;
      createdAt: string;
    }>
  >([]);

  useEffect(() => {
    setSelectedModel(defaultModel);
  }, [defaultModel]);

  useEffect(() => {
    api
      .getResearchNotes()
      .then((res) => setNotes(res.notes))
      .catch(() => {});
  }, []);

  const handleAsk = async (customPrompt?: string) => {
    const q = (customPrompt ?? prompt).trim();
    if (q.length < 3) return;
    setLoading(true);
    setError(null);
    try {
      const isExp = selectedFocus.startsWith('exp_');
      const res = await api.askResearchAssistant({
        prompt: q,
        experimentId: isExp ? selectedFocus : undefined,
        runId: !isExp && selectedFocus ? selectedFocus : undefined,
        model: selectedModel,
        language,
      });
      setNotes((prev) => [res.note, ...prev]);
      if (!customPrompt) setPrompt('');
    } catch (err) {
      setError(
        err instanceof Error
          ? `Could not get an answer: ${err.message}. Make sure your GEMINI_API_KEY is set in Settings.`
          : 'The Research Assistant could not reply right now. Please try again.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold text-white">AI Research Assistant</h2>
        <p className="mt-1 text-sm text-slate-400">
          Grounded strictly in your SQLite experiments, Error Detective failure logs, dataset telemetry, and benchmark
          records. All responses are explicitly labeled as AI-generated research analysis.
        </p>
      </div>

      <BeginnerGuideCard
        featureName="Research Assistant"
        whatIsIt="This is your AI study partner. It reads your real saved test scores, mistake logs, and dataset numbers to answer questions in plain words."
        whyUseful="Instead of reading hundreds of rows by hand, you can ask what went wrong, which model won, and how to improve your photo dataset."
        steps={[
          'Optional: Choose one saved Experiment or Run in the top dropdown to focus on it (or leave it on All Stored Database Telemetry).',
          'Pick an Assistant Model.',
          'Type your own question in the Research Query box, or simply click one of the Suggested Research Prompts below.',
          'Click Analyze Database Telemetry to generate and save a written summary on the right.',
        ]}
        example="A student clicks the suggested prompt about top failure categories, and the assistant explains that the model confused faded crosswalks with surface cracks on 3 photos."
        buttonGuides={[
          { button: 'Analyze Database Telemetry', effect: 'Sends your question plus your real saved test numbers to the AI assistant.' },
          { button: 'Suggested Research Prompts', effect: 'One-click starter questions that run immediately without typing.' },
        ]}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 space-y-4">
          <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-5 space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Focus Experiment or Benchmark Run (Optional)
              </label>
              <select
                value={selectedFocus}
                onChange={(e) => setSelectedFocus(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white"
              >
                <option value="">All Stored Database Telemetry</option>
                {experiments.map((exp) => (
                  <option key={exp.id} value={exp.id}>
                    [Experiment] {exp.name} ({exp.modelId})
                  </option>
                ))}
                {runs.map((r) => (
                  <option key={r.id} value={r.id}>
                    [Legacy Run] {r.name} ({r.accuracy}% · {r.model})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Assistant Model</label>
              <select
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white"
              >
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label} ({m.provider})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Research Query</label>
              <textarea
                rows={4}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Ask to compare experiments, analyze Error Detective failures, or evaluate dataset coverage..."
                className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
              />
            </div>

            {!geminiConfigured && (
              <p className="text-xs text-amber-300">
                Requires GEMINI_API_KEY in Settings &gt; Secrets to generate AI research summaries.
              </p>
            )}

            {error && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">{error}</div>
            )}

            <button
              type="button"
              disabled={loading || prompt.trim().length < 3}
              onClick={() => handleAsk()}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              {loading ? 'Analyzing Your Results...' : 'Analyze Database Telemetry'}
            </button>
            <p className="text-[11px] text-slate-400">
              {prompt.trim().length < 3
                ? 'Type at least 3 letters above, or click any Suggested Prompt below to start.'
                : 'Ready! Clicking this saves a new AI research note on the right.'}
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-5 space-y-2.5">
            <p className="text-xs font-semibold text-slate-300">Suggested Research Prompts</p>
            {SUGGESTED_PROMPTS.map((sp, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => handleAsk(sp)}
                className="w-full text-left rounded-lg border border-slate-800 bg-[#060913] p-3 text-xs text-slate-300 hover:border-slate-700 hover:text-white transition-colors"
              >
                {sp}
              </button>
            ))}
          </div>
        </div>

        <div className="lg:col-span-7 space-y-4">
          {notes.length === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-12 text-center">
              <Bot className="h-8 w-8 text-blue-400 mx-auto mb-3" aria-hidden="true" />
              <p className="text-sm font-medium text-slate-200">No research notes generated yet</p>
              <p className="mt-1 text-xs text-slate-400">
                Submit a query on the left to inspect experiment trends, failure modes, and dataset coverage gaps.
              </p>
            </div>
          ) : (
            notes.map((n) => (
              <article key={n.id} className="rounded-xl border border-slate-800 bg-[#0B1120] p-6 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-800">
                  <span className="text-xs font-semibold text-violet-300">
                    AI-Generated Research Analysis · {n.model}
                  </span>
                  <span className="text-xs font-mono text-slate-500">{new Date(n.createdAt).toLocaleString()}</span>
                </div>
                <p className="text-xs font-medium text-blue-300">Query: {n.prompt}</p>
                <div className="text-sm leading-relaxed text-slate-200 whitespace-pre-wrap">{n.responseText}</div>
              </article>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
