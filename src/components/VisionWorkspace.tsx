import { AlertCircle, CheckCircle2, Loader2, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { SUPPORTED_LANGUAGES } from '../i18n/translations';
import { api } from '../lib/api';
import { compressImageFile } from '../lib/imageUtils';
import type { ModelOption, VisionAnalysisMode, VisionAnalysisOutput } from '../types';
import { DragDropUploadZone } from './DragDropUploadZone';

interface VisionWorkspaceProps {
  models: ModelOption[];
  defaultModel: string;
  language: string;
  geminiConfigured: boolean;
  onAnalysisSaved: () => void;
}

const VISION_MODES: Array<{ id: VisionAnalysisMode; label: string; defaultPrompt: string }> = [
  { id: 'image_understanding', label: 'Image Understanding', defaultPrompt: 'Provide a detailed structural and visual analysis of this image.' },
  { id: 'object_identification', label: 'Object & Scene Identification', defaultPrompt: 'List every distinct object, color, shape, and spatial zone visible.' },
  { id: 'visual_qa', label: 'Visual Question Answering', defaultPrompt: 'What is the total count of items and how are they grouped?' },
  { id: 'relationship_analysis', label: 'Visual Relationship Analysis', defaultPrompt: 'Describe the spatial and structural relationships between objects.' },
  { id: 'chart_interpretation', label: 'Chart & Graph Interpretation', defaultPrompt: 'Extract all axis labels, numeric bar values, and quarter-over-quarter changes.' },
  { id: 'diagram_explanation', label: 'Diagram Explanation', defaultPrompt: 'Explain each labeled component and trace optical or signal paths A, B, and C.' },
  { id: 'document_understanding', label: 'Document Understanding', defaultPrompt: 'Extract headings, structured fields, annotations, and metadata from this document.' },
  { id: 'pattern_recognition', label: 'Visual Pattern Recognition', defaultPrompt: 'Identify any symmetries, grids, repeating progressions, or visual anomalies.' },
  { id: 'image_comparison', label: 'Image Comparison (2 Images)', defaultPrompt: 'Compare Image 1 and Image 2: highlight differences in structure, values, and objects.' },
  { id: 'image_summarization', label: 'Image Summarization', defaultPrompt: 'Summarize the key visual takeaway in 2-3 clear sentences.' },
];

interface SelectedImageSlot {
  dataUrl: string;
  mimeType: string;
  name: string;
  byteSize: number;
}

export function VisionWorkspace({
  models,
  defaultModel,
  language,
  geminiConfigured,
  onAnalysisSaved,
}: VisionWorkspaceProps) {
  const [mode, setMode] = useState<VisionAnalysisMode>('image_understanding');
  const [selectedModel, setSelectedModel] = useState(defaultModel);
  const [outputLang, setOutputLang] = useState(language);
  const [prompt, setPrompt] = useState(VISION_MODES[0].defaultPrompt);
  const [image1, setImage1] = useState<SelectedImageSlot | null>(null);
  const [image2, setImage2] = useState<SelectedImageSlot | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<VisionAnalysisOutput | null>(null);
  const [history, setHistory] = useState<
    Array<{
      id: string;
      mode: VisionAnalysisMode;
      model: string;
      prompt: string;
      result: VisionAnalysisOutput;
      latencyMs: number;
      createdAt: string;
    }>
  >([]);

  useEffect(() => {
    setSelectedModel(defaultModel);
  }, [defaultModel]);

  useEffect(() => {
    setOutputLang(language);
  }, [language]);

  useEffect(() => {
    api
      .getVisionHistory()
      .then((res) => setHistory(res.history))
      .catch(() => {});
  }, []);

  const handleFilesForSlot = async (slot: 1 | 2, files: File[]) => {
    const file = files[0];
    if (!file) return;
    setError(null);
    try {
      const compressed = await compressImageFile(file);
      const next: SelectedImageSlot = {
        dataUrl: compressed.dataUrl,
        mimeType: compressed.mimeType,
        name: file.name,
        byteSize: compressed.compressedBytes,
      };
      if (slot === 1) setImage1(next);
      else setImage2(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to process image upload.');
    }
  };

  const loadSample = async (key: 'chart_telemetry' | 'diagram_optics' | 'spatial_blocks', slot: 1 | 2 = 1) => {
    setError(null);
    try {
      const sample = await api.getSampleImage(key);
      const next: SelectedImageSlot = {
        dataUrl: sample.dataUrl,
        mimeType: sample.mimeType,
        name: `Sample: ${key}`,
        byteSize: Math.ceil((sample.dataUrl.length * 3) / 4),
      };
      if (slot === 1) {
        setImage1(next);
        if (key === 'chart_telemetry') {
          setMode('chart_interpretation');
          setPrompt('Extract all Q1-Q4 accuracy percentages for Control and Experimental groups.');
        } else if (key === 'diagram_optics') {
          setMode('diagram_explanation');
          setPrompt('Explain the optical components and trace Ray Paths A, B, and C.');
        } else {
          setMode('object_identification');
          setPrompt('Count and locate each colored geometric object on the calibrated grid.');
        }
      } else {
        setImage2(next);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load sample image.');
    }
  };

  const handleAnalyze = async () => {
    if (!image1) {
      setError('Please upload an image or load a calibrated studio sample first.');
      return;
    }
    if (mode === 'image_comparison' && !image2) {
      setError('Image Comparison mode requires a second image.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const images = mode === 'image_comparison' && image2 ? [image1, image2] : [image1];
      const res = await api.analyzeVision({
        images: images.map((im) => ({ dataUrl: im.dataUrl, mimeType: im.mimeType })),
        mode,
        prompt,
        model: selectedModel,
        language: outputLang,
      });
      setResult(res.analysis);
      const hist = await api.getVisionHistory();
      setHistory(hist.history);
      onAnalysisSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Vision analysis failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">Multimodal AI Vision Workspace</h2>
          <p className="mt-1 text-sm text-slate-400">
            Analyze real images, charts, schematics, and comparison pairs via server-side Gemini multimodal inference.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
          <span>Sample Inputs:</span>
          <button
            type="button"
            onClick={() => loadSample('chart_telemetry', 1)}
            className="rounded-md border border-slate-700 bg-[#0B1120] px-2.5 py-1.5 text-slate-200 hover:bg-slate-800 transition-colors"
          >
            Chart Telemetry
          </button>
          <button
            type="button"
            onClick={() => loadSample('diagram_optics', 1)}
            className="rounded-md border border-slate-700 bg-[#0B1120] px-2.5 py-1.5 text-slate-200 hover:bg-slate-800 transition-colors"
          >
            Optical Schematic
          </button>
          <button
            type="button"
            onClick={() => loadSample('spatial_blocks', 1)}
            className="rounded-md border border-slate-700 bg-[#0B1120] px-2.5 py-1.5 text-slate-200 hover:bg-slate-800 transition-colors"
          >
            Spatial Blocks
          </button>
        </div>
      </div>

      {!geminiConfigured && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-950/20 p-4 flex items-start gap-3 text-sm text-amber-200">
          <AlertCircle className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <p className="font-semibold">GEMINI_API_KEY is not currently configured</p>
            <p className="mt-0.5 text-xs text-amber-300/90">
              Live Gemini Vision calls require a valid key in Settings &gt; Secrets. For offline testing without an API
              key, use the Benchmark Lab&apos;s Deterministic Baseline Demonstration or Task Generator.
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Control & Image Input Panel */}
        <div className="lg:col-span-5 space-y-5">
          <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-5 space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Vision Intelligence Mode</label>
              <select
                value={mode}
                onChange={(e) => {
                  const nextMode = e.target.value as VisionAnalysisMode;
                  setMode(nextMode);
                  const found = VISION_MODES.find((m) => m.id === nextMode);
                  if (found) setPrompt(found.defaultPrompt);
                }}
                className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
              >
                {VISION_MODES.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Model Provider</label>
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
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Response Language</label>
                <select
                  value={outputLang}
                  onChange={(e) => setOutputLang(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                >
                  {SUPPORTED_LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Primary Image Slot */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-medium text-slate-300">Primary Image (PNG / JPEG / WEBP · Max 5MB)</span>
                {image1 && (
                  <button
                    type="button"
                    onClick={() => setImage1(null)}
                    className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Clear
                  </button>
                )}
              </div>
              {image1 ? (
                <div className="rounded-lg border border-slate-700 bg-[#060913] overflow-hidden">
                  <img
                    src={image1.dataUrl}
                    alt={image1.name}
                    referrerPolicy="no-referrer"
                    className="max-h-56 w-full object-contain bg-[#060913]"
                  />
                  <div className="px-3 py-2 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400">
                    <span className="truncate">{image1.name}</span>
                    <span className="font-mono tabular-nums">{Math.round(image1.byteSize / 1024)} KB</span>
                  </div>
                </div>
              ) : (
                <DragDropUploadZone
                  multiple={false}
                  accept="image/png,image/jpeg,image/webp"
                  allowedMimeTypes={['image/png', 'image/jpeg', 'image/webp']}
                  allowedExtensions={['.png', '.jpg', '.jpeg', '.webp']}
                  label="Drag & drop primary image, or click to upload"
                  helperText="Supports PNG, JPEG, WEBP (auto-compressed for rapid inference)"
                  onFilesSelected={(files) => handleFilesForSlot(1, files)}
                  onValidationError={(msg) => setError(`Unsupported file: ${msg}`)}
                />
              )}
            </div>

            {/* Secondary Image Slot for Image Comparison */}
            {mode === 'image_comparison' && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-medium text-slate-300">Comparison Image 2</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => loadSample('spatial_blocks', 2)}
                      className="text-xs text-blue-400 hover:text-blue-300"
                    >
                      Load Sample 2
                    </button>
                    {image2 && (
                      <button
                        type="button"
                        onClick={() => setImage2(null)}
                        className="text-xs text-slate-400 hover:text-rose-400"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
                {image2 ? (
                  <div className="rounded-lg border border-slate-700 bg-[#060913] overflow-hidden">
                    <img
                      src={image2.dataUrl}
                      alt={image2.name}
                      referrerPolicy="no-referrer"
                      className="max-h-44 w-full object-contain"
                    />
                  </div>
                ) : (
                  <DragDropUploadZone
                    compact
                    multiple={false}
                    accept="image/png,image/jpeg,image/webp"
                    allowedMimeTypes={['image/png', 'image/jpeg', 'image/webp']}
                    allowedExtensions={['.png', '.jpg', '.jpeg', '.webp']}
                    label="Drag & drop second image to compare"
                    helperText="PNG, JPEG, or WEBP"
                    onFilesSelected={(files) => handleFilesForSlot(2, files)}
                    onValidationError={(msg) => setError(`Unsupported file: ${msg}`)}
                  />
                )}
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Prompt / Question</label>
              <textarea
                rows={3}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Ask a visual reasoning question or specify extraction instructions..."
                className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
              />
            </div>

            {error && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">
                {error}
              </div>
            )}

            <button
              type="button"
              disabled={loading}
              onClick={handleAnalyze}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-50 transition-colors"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Analyzing visual input...
                </>
              ) : (
                'Run Multimodal Analysis'
              )}
            </button>
          </div>
        </div>

        {/* Right Structured Output Panel */}
        <div className="lg:col-span-7 space-y-6">
          <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-800">
              <h3 className="font-display text-base font-semibold text-white">Structured Vision Output</h3>
              {result && (
                <div className="flex items-center gap-2 text-xs text-slate-400 font-mono tabular-nums">
                  <span>{result.model}</span>
                  <span aria-hidden="true">·</span>
                  <span>{result.latencyMs} ms</span>
                </div>
              )}
            </div>

            {!result ? (
              <div className="py-16 text-center">
                <p className="text-sm font-medium text-slate-300">No analysis executed in this session yet</p>
                <p className="mt-1 text-xs text-slate-400 max-w-md mx-auto">
                  Select a studio sample above or upload your own chart, diagram, document, or photograph, then click Run
                  Multimodal Analysis.
                </p>
              </div>
            ) : (
              <div className="mt-5 space-y-5">
                <div>
                  <p className="text-xs font-medium text-blue-400">Direct Answer</p>
                  <p className="mt-1.5 text-sm leading-relaxed text-white bg-[#060913] rounded-lg border border-slate-800 p-4">
                    {result.answer}
                  </p>
                </div>

                <div>
                  <p className="text-xs font-medium text-slate-400">Scene Summary</p>
                  <p className="mt-1 text-sm leading-relaxed text-slate-200">{result.summary}</p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="rounded-lg border border-slate-800 bg-[#060913] p-4">
                    <p className="text-xs font-semibold text-slate-200 mb-2">Detected Objects &amp; Elements</p>
                    {result.objects.length === 0 ? (
                      <p className="text-xs text-slate-500">None itemized.</p>
                    ) : (
                      <ul className="space-y-1.5 text-xs text-slate-300 list-disc pl-4">
                        {result.objects.map((o, idx) => (
                          <li key={idx}>{o}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-[#060913] p-4">
                    <p className="text-xs font-semibold text-slate-200 mb-2">Visual Relationships</p>
                    {result.relationships.length === 0 ? (
                      <p className="text-xs text-slate-500">None itemized.</p>
                    ) : (
                      <ul className="space-y-1.5 text-xs text-slate-300 list-disc pl-4">
                        {result.relationships.map((r, idx) => (
                          <li key={idx}>{r}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>

                {result.insights.length > 0 && (
                  <div>
                    <p className="text-xs font-medium text-slate-400 mb-2">Quantitative &amp; Structural Insights</p>
                    <ul className="space-y-1.5 text-xs text-slate-200">
                      {result.insights.map((ins, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                          <span>{ins}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {result.confidenceNotes && (
                  <p className="text-xs text-slate-400 pt-3 border-t border-slate-800">
                    Verification Notes: {result.confidenceNotes}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Saved Analysis History */}
          {history.length > 0 && (
            <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-6">
              <h3 className="font-display text-sm font-semibold text-white mb-3">Recent Saved Analyses</h3>
              <div className="space-y-2.5">
                {history.slice(0, 5).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setResult(item.result)}
                    className="w-full text-left rounded-lg border border-slate-800/80 bg-[#060913] p-3 hover:border-slate-700 transition-colors"
                  >
                    <div className="flex items-center justify-between text-xs text-slate-400">
                      <span className="font-medium text-slate-200">{item.mode.replace(/_/g, ' ')}</span>
                      <span className="font-mono tabular-nums">{item.latencyMs} ms</span>
                    </div>
                    <p className="mt-1 text-xs text-slate-400 truncate">{item.prompt}</p>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
