import { CheckCircle2, Pentagon, RotateCcw, Save, Sparkles, Square, Trash2, ZoomIn, ZoomOut } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { INFRA_CATEGORY_LABELS } from '../i18n/translations';
import { api } from '../lib/api';
import type {
  BoundingBox,
  InfraCategory,
  InfraImageRecord,
  PolygonAnnotation,
} from '../types';
import { BeginnerGuideCard } from './BeginnerGuideCard';

interface AnnotationCenterViewProps {
  annotatorName: string;
  onRefresh: () => void;
}

const INFRA_CATS: InfraCategory[] = [
  'potholes',
  'road_cracks',
  'damaged_sidewalks',
  'blocked_pedestrian_ramps',
  'faded_road_markings',
  'surface_deterioration',
  'damaged_pedestrian_infrastructure',
];

const SEVERITY_LEVELS = [
  { val: 1, desc: 'Minor: superficial wear or hairline crack <5mm' },
  { val: 2, desc: 'Low: localized fading or shallow cracking' },
  { val: 3, desc: 'Moderate: distinct defect requiring scheduled repair' },
  { val: 4, desc: 'High: deep pothole or >2cm sidewalk heave' },
  { val: 5, desc: 'Critical: severe structural or ADA hazard' },
];

export function AnnotationCenterView({ annotatorName, onRefresh }: AnnotationCenterViewProps) {
  const [images, setImages] = useState<InfraImageRecord[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [tool, setTool] = useState<'bbox' | 'polygon'>('bbox');
  const [zoom, setZoom] = useState(1);

  const [category, setCategory] = useState<InfraCategory>('potholes');
  const [severity, setSeverity] = useState(4);
  const [notes, setNotes] = useState('');
  const [inspector, setInspector] = useState(annotatorName || 'Human Inspector');
  const [approveAsGt, setApproveAsGt] = useState(false);

  const [bboxes, setBboxes] = useState<BoundingBox[]>([]);
  const [polygons, setPolygons] = useState<PolygonAnnotation[]>([]);
  const [draftBoxStart, setDraftBoxStart] = useState<{ x: number; y: number } | null>(null);
  const [draftBoxCurrent, setDraftBoxCurrent] = useState<{ x: number; y: number } | null>(null);
  const [draftPolyPoints, setDraftPolyPoints] = useState<Array<{ x: number; y: number }>>([]);

  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const svgRef = useRef<SVGSVGElement | null>(null);

  const loadImages = async () => {
    try {
      const res = await api.getInfraImages({ datasetId: 'all' });
      setImages(res.images);
      if (res.images.length > 0) {
        setSelectedId((prev) => (prev && res.images.some((i) => i.id === prev) ? prev : res.images[0].id));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load annotation images.');
    }
  };

  useEffect(() => {
    loadImages();
  }, []);

  const activeImage = images.find((i) => i.id === selectedId) || null;

  useEffect(() => {
    if (!activeImage) return;
    setCategory(activeImage.category);
    if (activeImage.groundTruthAnnotation) {
      setSeverity(activeImage.groundTruthAnnotation.severity);
      setBboxes(activeImage.groundTruthAnnotation.bboxes);
      setPolygons(activeImage.groundTruthAnnotation.polygons);
      setNotes(activeImage.groundTruthAnnotation.notes);
    } else {
      setSeverity(3);
      setBboxes([]);
      setPolygons([]);
      setNotes('');
    }
    setDraftPolyPoints([]);
    setDraftBoxStart(null);
    setDraftBoxCurrent(null);
    setStatusMsg(null);
    setError(null);
  }, [selectedId, activeImage?.id]);

  const toNormalizedCoords = (e: PointerEvent<SVGSVGElement>): { x: number; y: number } => {
    const rect = svgRef.current!.getBoundingClientRect();
    const x = Math.max(0, Math.min(1000, Math.round(((e.clientX - rect.left) / rect.width) * 1000)));
    const y = Math.max(0, Math.min(1000, Math.round(((e.clientY - rect.top) / rect.height) * 1000)));
    return { x, y };
  };

  const handleSvgPointerDown = (e: PointerEvent<SVGSVGElement>) => {
    if (!svgRef.current) return;
    const pt = toNormalizedCoords(e);
    if (tool === 'bbox') {
      try {
        svgRef.current.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if synthetic pointer event
      }
      setDraftBoxStart(pt);
      setDraftBoxCurrent(pt);
    } else {
      setDraftPolyPoints((prev) => [...prev, pt]);
    }
  };

  const handleSvgPointerMove = (e: PointerEvent<SVGSVGElement>) => {
    if (tool !== 'bbox' || !draftBoxStart || !svgRef.current) return;
    setDraftBoxCurrent(toNormalizedCoords(e));
  };

  const handleSvgPointerUp = (e: PointerEvent<SVGSVGElement>) => {
    if (tool !== 'bbox' || !draftBoxStart || !draftBoxCurrent) return;
    try {
      if (svgRef.current?.hasPointerCapture(e.pointerId)) {
        svgRef.current.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore synthetic pointer event cleanup
    }
    const xmin = Math.min(draftBoxStart.x, draftBoxCurrent.x);
    const xmax = Math.max(draftBoxStart.x, draftBoxCurrent.x);
    const ymin = Math.min(draftBoxStart.y, draftBoxCurrent.y);
    const ymax = Math.max(draftBoxStart.y, draftBoxCurrent.y);
    if (xmax - xmin >= 18 && ymax - ymin >= 18) {
      setBboxes((prev) => [
        ...prev,
        { id: `box_${Date.now().toString().slice(-4)}`, label: category, xmin, ymin, xmax, ymax },
      ]);
    }
    setDraftBoxStart(null);
    setDraftBoxCurrent(null);
  };

  const handleUndoLast = () => {
    if (tool === 'polygon' && draftPolyPoints.length > 0) {
      setDraftPolyPoints((prev) => prev.slice(0, -1));
      return;
    }
    if (tool === 'polygon' && polygons.length > 0) {
      setPolygons((prev) => prev.slice(0, -1));
      return;
    }
    if (bboxes.length > 0) {
      setBboxes((prev) => prev.slice(0, -1));
    } else if (polygons.length > 0) {
      setPolygons((prev) => prev.slice(0, -1));
    }
  };

  const handleFinishPolygon = () => {
    if (draftPolyPoints.length < 3) {
      setError('A polygon requires at least 3 vertices.');
      return;
    }
    setError(null);
    setPolygons((prev) => [
      ...prev,
      { id: `poly_${Date.now().toString().slice(-4)}`, label: category, points: draftPolyPoints },
    ]);
    setDraftPolyPoints([]);
  };

  const handleLoadAiDraft = () => {
    if (!activeImage?.latestAiPrediction) {
      setError('This photo does not have an AI guess yet. Open Image Intelligence and click "Inspect Image with AI" first.');
      return;
    }
    const ai = activeImage.latestAiPrediction;
    setCategory(ai.category);
    setSeverity(ai.severity);
    setBboxes(ai.bboxes.map((b, i) => ({ ...b, id: `draft_box_${i + 1}`, confidence: undefined })));
    setPolygons(ai.polygons.map((p, i) => ({ ...p, id: `draft_poly_${i + 1}`, confidence: undefined })));
    setNotes(`Human-edited draft from AI prediction (${ai.annotatorName}): ${ai.notes}`);
    setStatusMsg('Copied the AI guess into your editor. Please check and fix the boxes before saving.');
  };

  const handleSaveHumanAnnotation = async () => {
    if (!activeImage) return;
    setSaving(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await api.createAnnotation({
        imageId: activeImage.id,
        annotatorName: inspector,
        source: 'human',
        category,
        severity,
        bboxes,
        polygons,
        notes,
        approveAsGroundTruth: approveAsGt,
      });
      setStatusMsg(
        approveAsGt
          ? `Saved! Your human label (v${res.annotation.version}) is now the official Ground Truth answer key.`
          : `Saved! Your human label (v${res.annotation.version}) was sent to the Ground Truth Manager for review.`,
      );
      await loadImages();
      onRefresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? `Could not save your annotation: ${err.message}`
          : 'Could not save your annotation. Please check your entries and try again.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold text-white">Human-in-the-Loop Annotation Center</h2>
        <p className="mt-1 text-sm text-slate-400">
          Draw precision bounding boxes and polygon outlines, assign defect category &amp; severity (1–5), or correct AI
          draft detections before submitting to Ground Truth review.
        </p>
      </div>

      <BeginnerGuideCard
        featureName="Annotation Center"
        whatIsIt="This is your drawing workspace. You mark exactly where damage is on a photo using boxes or outlines, pick the damage type, and rate how bad it is from 1 to 5."
        whyUseful="Computers need accurate human examples (called Ground Truth) so we can grade AI models fairly instead of guessing."
        steps={[
          'Pick a photo from the dropdown list above the canvas.',
          'Click Draw Box (drag a rectangle around damage) or Draw Polygon (click points around irregular shapes, then click Close Polygon).',
          'On the right panel, choose the Defect Category and Severity Level (1 = tiny, 5 = urgent danger).',
          'Click Save Human Annotation to send it to the review queue (or check the box to approve it right away).',
        ]}
        example="A student opens a pothole photo, drags a blue box around the hole, chooses 'Potholes', picks Severity 4 (deep hazard), and clicks Save Human Annotation."
        buttonGuides={[
          { button: 'Draw Box', effect: 'Lets you click and drag a simple rectangle around a damaged area.' },
          { button: 'Draw Polygon', effect: 'Lets you click corner-by-corner around uneven cracks or puddles.' },
          { button: 'Close Polygon', effect: 'Connects your last dot back to the start to finish the outline.' },
          { button: 'Zoom +/-', effect: 'Makes the photo bigger or smaller so you can trace small cracks easily.' },
          { button: 'Load AI Draft', effect: 'Fills in the AI model’s guess so you can fix it instead of starting from zero.' },
          { button: 'Save Human Annotation', effect: 'Saves your drawing and rating into the database.' },
        ]}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Interactive Canvas Column */}
        <div className="lg:col-span-8 space-y-4">
          <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-4 flex flex-wrap items-center justify-between gap-3">
            <select
              value={selectedId}
              onChange={(e) => setSelectedId(e.target.value)}
              className="rounded-lg border border-slate-700 bg-[#060913] px-3 py-1.5 text-xs text-white max-w-xs"
            >
              {images.map((img) => (
                <option key={img.id} value={img.id}>
                  {img.title} ({img.hasGroundTruth ? 'GT Verified' : 'Needs GT'})
                </option>
              ))}
            </select>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setTool('bbox')}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium ${
                  tool === 'bbox'
                    ? 'border-blue-500 bg-blue-600/20 text-blue-300'
                    : 'border-slate-700 text-slate-300 hover:text-white'
                }`}
              >
                <Square className="h-3.5 w-3.5" /> Draw Box
              </button>
              <button
                type="button"
                onClick={() => setTool('polygon')}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium ${
                  tool === 'polygon'
                    ? 'border-violet-500 bg-violet-600/20 text-violet-300'
                    : 'border-slate-700 text-slate-300 hover:text-white'
                }`}
              >
                <Pentagon className="h-3.5 w-3.5" /> Draw Polygon
              </button>
              {tool === 'polygon' && draftPolyPoints.length >= 3 && (
                <button
                  type="button"
                  onClick={handleFinishPolygon}
                  className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                >
                  Close Polygon ({draftPolyPoints.length})
                </button>
              )}
              <button
                type="button"
                onClick={handleUndoLast}
                disabled={bboxes.length === 0 && polygons.length === 0 && draftPolyPoints.length === 0}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs text-slate-300 hover:text-white disabled:opacity-40"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Undo
              </button>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(1, Number((z - 0.25).toFixed(2))))}
                aria-label="Zoom out"
                className="rounded-lg border border-slate-700 p-1.5 text-slate-300 hover:text-white"
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <span className="font-mono text-xs text-slate-300 tabular-nums">{Math.round(zoom * 100)}%</span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))))}
                aria-label="Zoom in"
                className="rounded-lg border border-slate-700 p-1.5 text-slate-300 hover:text-white"
              >
                <ZoomIn className="h-4 w-4" />
              </button>
            </div>
          </div>

          {!activeImage ? (
            <div className="rounded-xl border border-dashed border-slate-700 bg-[#0B1120] p-12 text-center text-xs text-slate-400">
              No photos found yet. Upload a photo in <strong className="text-white">Image Intelligence</strong> first, then return here to draw labels.
            </div>
          ) : (
            <div className="rounded-xl border border-slate-800 bg-[#060913] overflow-auto max-h-[540px] p-2">
              <div
                className="relative mx-auto select-none"
                style={{ width: `${Math.round(zoom * 100)}%`, maxWidth: 'none' }}
              >
                <img
                  src={activeImage.dataUrl}
                  alt={activeImage.title}
                  referrerPolicy="no-referrer"
                  draggable={false}
                  className="w-full h-auto block pointer-events-none"
                />
                <svg
                  ref={svgRef}
                  viewBox="0 0 1000 1000"
                  preserveAspectRatio="none"
                  onPointerDown={handleSvgPointerDown}
                  onPointerMove={handleSvgPointerMove}
                  onPointerUp={handleSvgPointerUp}
                  className="absolute inset-0 h-full w-full cursor-crosshair touch-none"
                >
                  {polygons.map((p) => (
                    <polygon
                      key={p.id}
                      points={p.points.map((pt) => `${pt.x},${pt.y}`).join(' ')}
                      fill="rgba(16, 185, 129, 0.2)"
                      stroke="#10B981"
                      strokeWidth="4"
                    />
                  ))}
                  {bboxes.map((b) => (
                    <g key={b.id}>
                      <rect
                        x={b.xmin}
                        y={b.ymin}
                        width={Math.max(4, b.xmax - b.xmin)}
                        height={Math.max(4, b.ymax - b.ymin)}
                        fill="rgba(59, 130, 246, 0.12)"
                        stroke="#3B82F6"
                        strokeWidth="4"
                      />
                      <text x={b.xmin + 6} y={Math.max(24, b.ymin - 6)} fill="#93C5FD" fontSize="22" fontWeight="700">
                        {b.label}
                      </text>
                    </g>
                  ))}
                  {draftBoxStart && draftBoxCurrent && (
                    <rect
                      x={Math.min(draftBoxStart.x, draftBoxCurrent.x)}
                      y={Math.min(draftBoxStart.y, draftBoxCurrent.y)}
                      width={Math.abs(draftBoxCurrent.x - draftBoxStart.x)}
                      height={Math.abs(draftBoxCurrent.y - draftBoxStart.y)}
                      fill="rgba(59, 130, 246, 0.18)"
                      stroke="#60A5FA"
                      strokeDasharray="8 4"
                      strokeWidth="4"
                    />
                  )}
                  {draftPolyPoints.length > 0 && (
                    <>
                      <polyline
                        points={draftPolyPoints.map((pt) => `${pt.x},${pt.y}`).join(' ')}
                        fill="none"
                        stroke="#A78BFA"
                        strokeWidth="4"
                      />
                      {draftPolyPoints.map((pt, idx) => (
                        <circle key={idx} cx={pt.x} cy={pt.y} r="8" fill="#A78BFA" />
                      ))}
                    </>
                  )}
                </svg>
              </div>
            </div>
          )}

          <p className="text-xs text-slate-400">
            Instructions: In <strong>Draw Box</strong> mode, click and drag across a defect. In{' '}
            <strong>Draw Polygon</strong> mode, click vertices around irregular damage and press{' '}
            <strong>Close Polygon</strong>.
          </p>
        </div>

        {/* Annotation Metadata & Geometry Inspector */}
        <div className="lg:col-span-4 space-y-4">
          <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-white">Annotation Spec</h3>
              {activeImage?.latestAiPrediction && (
                <button
                  type="button"
                  onClick={handleLoadAiDraft}
                  className="inline-flex items-center gap-1 text-xs font-medium text-amber-300 hover:text-amber-200"
                >
                  <Sparkles className="h-3.5 w-3.5" /> Load AI Draft
                </button>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Human Annotator Name</label>
              <input
                type="text"
                value={inspector}
                onChange={(e) => setInspector(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Defect Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as InfraCategory)}
                className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white"
              >
                {INFRA_CATS.map((c) => (
                  <option key={c} value={c}>
                    {INFRA_CATEGORY_LABELS[c]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Severity Level (1–5)</label>
              <select
                value={severity}
                onChange={(e) => setSeverity(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white"
              >
                {SEVERITY_LEVELS.map((s) => (
                  <option key={s.val} value={s.val}>
                    {s.val} — {s.desc}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Field Inspection Notes</label>
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Document crack depth, safety obstruction, or measurement cues..."
                className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white"
              />
            </div>

            {/* Geometry List */}
            <div className="space-y-2 border-t border-slate-800 pt-3">
              <p className="text-xs font-semibold text-slate-300">
                Shapes Drawn: {bboxes.length} Box(es) · {polygons.length} Polygon(s)
              </p>
              {bboxes.length === 0 && polygons.length === 0 && (
                <p className="text-[11px] text-slate-400">
                  No shapes drawn yet. Select <strong className="text-white">Draw Box</strong> above the photo, then click and drag over a damaged area.
                </p>
              )}
              <div className="max-h-36 overflow-y-auto space-y-1.5">
                {bboxes.map((b, i) => (
                  <div key={b.id} className="flex items-center justify-between rounded bg-[#060913] px-2.5 py-1.5 text-[11px] font-mono">
                    <span className="text-blue-300">
                      Box #{i + 1} [{b.ymin},{b.xmin},{b.ymax},{b.xmax}]
                    </span>
                    <button
                      type="button"
                      onClick={() => setBboxes((prev) => prev.filter((x) => x.id !== b.id))}
                      aria-label="Remove box"
                      className="text-slate-400 hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
                {polygons.map((p, i) => (
                  <div key={p.id} className="flex items-center justify-between rounded bg-[#060913] px-2.5 py-1.5 text-[11px] font-mono">
                    <span className="text-emerald-300">
                      Polygon #{i + 1} ({p.points.length} vertices)
                    </span>
                    <button
                      type="button"
                      onClick={() => setPolygons((prev) => prev.filter((x) => x.id !== p.id))}
                      aria-label="Remove polygon"
                      className="text-slate-400 hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <label className="flex items-start gap-2.5 text-xs text-slate-300 cursor-pointer pt-2 border-t border-slate-800">
              <input
                type="checkbox"
                checked={approveAsGt}
                onChange={(e) => setApproveAsGt(e.target.checked)}
                className="mt-0.5 rounded border-slate-700 bg-[#060913]"
              />
              <span>Approve immediately as verified Human Ground Truth (or leave unchecked to queue for review)</span>
            </label>

            {error && <p className="text-xs text-rose-300">{error}</p>}
            {statusMsg && (
              <div className="flex items-start gap-2 text-xs text-emerald-400">
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{statusMsg}</span>
              </div>
            )}

            <button
              type="button"
              disabled={saving || !activeImage}
              onClick={handleSaveHumanAnnotation}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Saving Annotation...' : 'Save Human Annotation'}
            </button>
            <p className="text-[11px] text-slate-400">
              Saves your labels safely. Leave the approval box unchecked if another reviewer should double-check it first.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
