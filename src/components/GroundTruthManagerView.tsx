import { AlertTriangle, CheckCircle2, History, ShieldCheck, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { INFRA_CATEGORY_LABELS } from '../i18n/translations';
import { api } from '../lib/api';
import type { AnnotationRecord, AnnotationReviewRecord, InfraImageRecord } from '../types';
import { BeginnerGuideCard } from './BeginnerGuideCard';
import { ValidationCenterView } from './ValidationCenterView';

interface GroundTruthManagerViewProps {
  reviewerName: string;
  onRefresh: () => void;
}

export function GroundTruthManagerView({ reviewerName, onRefresh }: GroundTruthManagerViewProps) {
  const [tab, setTab] = useState<'queue' | 'deterministic'>('queue');
  const [images, setImages] = useState<InfraImageRecord[]>([]);
  const [annotations, setAnnotations] = useState<AnnotationRecord[]>([]);
  const [reviews, setReviews] = useState<AnnotationReviewRecord[]>([]);
  const [selectedImageId, setSelectedImageId] = useState('');
  const [disagreementReason, setDisagreementReason] = useState('');
  const [reviewer, setReviewer] = useState(reviewerName || 'Lead Reviewer');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadData = async (signal?: AbortSignal) => {
    try {
      const [imgsRes, annsRes, revRes] = await Promise.all([
        api.getInfraImages({ datasetId: 'all' }, signal),
        api.getAnnotations(),
        api.getAnnotationReviews(),
      ]);
      setImages(imgsRes.images);
      setAnnotations(annsRes.annotations);
      setReviews(revRes.reviews);
      if (imgsRes.images.length > 0) {
        setSelectedImageId((prev) => (prev && imgsRes.images.some((i) => i.id === prev) ? prev : imgsRes.images[0].id));
      }
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to load Ground Truth review queue.');
      }
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    loadData(controller.signal);
    return () => controller.abort();
  }, []);

  const activeImage = images.find((i) => i.id === selectedImageId) || null;
  const imageAnns = annotations.filter((a) => a.imageId === selectedImageId);
  const imageReviews = reviews.filter((r) => r.imageId === selectedImageId);

  const handleReview = async (
    annId: string,
    decision: 'approved' | 'rejected' | 'disagreement_flagged',
  ) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await api.reviewAnnotation(annId, {
        decision,
        reviewerName: reviewer,
        disagreementReason:
          decision === 'disagreement_flagged'
            ? disagreementReason || 'Severity or bounding-box boundary discrepancy flagged.'
            : '',
      });
      const labelMap = {
        approved: 'Approved as official Ground Truth',
        rejected: 'Marked as Rejected',
        disagreement_flagged: 'Flagged for reviewer disagreement',
      };
      setStatusMsg(`Done! ${labelMap[decision]} (ID: ${annId}).`);
      setDisagreementReason('');
      await loadData();
      onRefresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Review action failed.';
      setErrorMsg(
        msg.toLowerCase().includes('ai') || msg.toLowerCase().includes('human')
          ? `Blocked for safety: ${msg} AI guesses cannot become Ground Truth directly. Open Annotation Center, click "Load AI Draft", verify it, and save as a human label.`
          : `Could not complete review: ${msg}`,
      );
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">Ground Truth &amp; Validation Manager</h2>
          <p className="mt-1 text-sm text-slate-400">
            Multi-annotator verification queue, disagreement resolution, version history, and deterministic solver audit.
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-slate-800 bg-[#0B1120] p-1">
          <button
            type="button"
            onClick={() => setTab('queue')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium ${
              tab === 'queue' ? 'bg-blue-600 text-white' : 'text-slate-300 hover:text-white'
            }`}
          >
            Human Ground Truth Queue
          </button>
          <button
            type="button"
            onClick={() => setTab('deterministic')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium ${
              tab === 'deterministic' ? 'bg-blue-600 text-white' : 'text-slate-300 hover:text-white'
            }`}
          >
            Deterministic Task Verifier
          </button>
        </div>
      </div>

      <BeginnerGuideCard
        featureName="Ground Truth Manager"
        whatIsIt="This is the quality-control desk for photo labels. Here, reviewers approve human labels as the official answer key (Ground Truth), flag disagreements, or reject mistakes."
        whyUseful="If an AI model wrote its own answer key, grading would be biased. This tool guarantees only human-checked answers are used to score AI models."
        steps={[
          'Select any photo from the Inspection Images list on the left.',
          'Type your name in the Reviewer box on the right.',
          'Read each label card. Green labels were drawn by humans. Orange labels are AI guesses (locked from becoming Ground Truth).',
          'Click Approve as Ground Truth for accurate human labels, Flag Disagreement if reviewers disagree, or Reject if the label is wrong.',
        ]}
        example="Two students disagree whether a blocked ramp is Severity 3 or 4. A teacher opens the photo here, clicks Flag Disagreement with a short note, and then approves the final human label."
        buttonGuides={[
          { button: 'Approve as Ground Truth', effect: 'Promotes a human label to the official answer key used in tests.' },
          { button: 'Flag Disagreement', effect: 'Marks a label as disputed and records your note in the audit history.' },
          { button: 'Reject', effect: 'Marks an inaccurate or incomplete label so it is not used for testing.' },
        ]}
      />

      {tab === 'deterministic' ? (
        <ValidationCenterView onValidationRun={onRefresh} />
      ) : (
        <div className="space-y-6">
          {/* Governance Policy Banner */}
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/15 p-4 flex items-start gap-3 text-xs text-emerald-200">
            <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <strong>Official Answer Key Rule:</strong> AI guesses (
              <span className="font-mono">ai_prediction</span>) are safely locked and cannot be approved directly as Ground Truth. Only labels drawn or verified by a human can be approved.
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Image Queue List */}
            <div className="lg:col-span-4 rounded-xl border border-slate-800 bg-[#0B1120] p-4 space-y-2.5 max-h-[600px] overflow-y-auto">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400 px-1">
                Inspection Images ({images.length})
              </p>
              {images.length === 0 ? (
                <p className="text-xs text-slate-400 px-1 py-4">
                  No photos uploaded yet. Add photos in <strong className="text-white">Image Intelligence</strong> first.
                </p>
              ) : (
                images.map((img) => {
                  const count = annotations.filter((a) => a.imageId === img.id).length;
                  const disputed = annotations.some((a) => a.imageId === img.id && a.status === 'disputed');
                  return (
                    <button
                      key={img.id}
                      type="button"
                      onClick={() => setSelectedImageId(img.id)}
                      className={`w-full text-left rounded-lg border p-3 transition-colors ${
                        selectedImageId === img.id
                          ? 'border-blue-500 bg-blue-950/25'
                          : 'border-slate-800 bg-[#060913] hover:border-slate-700'
                      }`}
                    >
                      <p className="text-xs font-semibold text-white truncate">{img.title}</p>
                      <p className="mt-1 text-[11px] font-mono text-slate-400">
                        {count} annotation(s) ·{' '}
                        <span className={img.hasGroundTruth ? 'text-emerald-400' : 'text-amber-300'}>
                          {img.hasGroundTruth ? 'GT Verified' : 'No GT'}
                        </span>
                        {disputed ? ' · DISPUTED' : ''}
                      </p>
                    </button>
                  );
                })
              )}
            </div>

            {/* Review Panel */}
            <div className="lg:col-span-8 space-y-5">
              {!activeImage ? (
                <div className="rounded-xl border border-dashed border-slate-700 bg-[#0B1120] p-10 text-center text-xs text-slate-400">
                  Pick a photo on the left to review its human labels and AI guesses.
                </div>
              ) : (
                <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="font-display text-base font-semibold text-white">{activeImage.title}</h3>
                      <p className="text-xs text-slate-400">
                        {INFRA_CATEGORY_LABELS[activeImage.category]} · {activeImage.split} split
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-slate-400">Reviewer:</span>
                      <input
                        type="text"
                        value={reviewer}
                        onChange={(e) => setReviewer(e.target.value)}
                        className="rounded-lg border border-slate-700 bg-[#060913] px-2.5 py-1 text-xs text-white"
                      />
                    </div>
                  </div>

                  <div>
                    <input
                      type="text"
                      value={disagreementReason}
                      onChange={(e) => setDisagreementReason(e.target.value)}
                      placeholder="Optional disagreement note (used when flagging multi-annotator conflict)..."
                      className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white"
                    />
                  </div>

                  {errorMsg && (
                    <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">
                      {errorMsg}
                    </div>
                  )}
                  {statusMsg && <p className="text-xs text-emerald-400">{statusMsg}</p>}

                  {/* Candidate Annotations List */}
                  <div className="space-y-3">
                    {imageAnns.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-slate-700 p-6 text-center text-xs text-slate-400">
                        No labels saved for this photo yet. Open <strong className="text-white">Annotation Center</strong> to draw a human label first.
                      </div>
                    ) : (
                      imageAnns.map((ann) => (
                      <div
                        key={ann.id}
                        className={`rounded-xl border p-4 space-y-2 ${
                          ann.isGroundTruth
                            ? 'border-emerald-500/40 bg-emerald-950/10'
                            : ann.source === 'ai_prediction'
                              ? 'border-amber-500/30 bg-amber-950/10'
                              : 'border-slate-800 bg-[#060913]'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="text-xs">
                            <span
                              className={`font-semibold ${
                                ann.source === 'human' ? 'text-emerald-400' : 'text-amber-300'
                              }`}
                            >
                              {ann.source === 'human' ? 'HUMAN ANNOTATION' : 'AI PREDICTION (LOCKED FROM GT)'}
                            </span>
                            <span className="text-slate-400">
                              {' '}
                              · v{ann.version} · {ann.annotatorName}
                            </span>
                          </div>
                          <span className="font-mono text-xs text-slate-300">
                            {ann.status.toUpperCase()}
                            {ann.isGroundTruth ? ' · ACTIVE GROUND TRUTH' : ''}
                          </span>
                        </div>

                        <p className="text-xs text-slate-200">
                          Category: <strong>{INFRA_CATEGORY_LABELS[ann.category]}</strong> · Severity:{' '}
                          <strong>{ann.severity}/5</strong> · Confidence:{' '}
                          <span className="font-mono">{Math.round(ann.confidence * 100)}%</span> · Boxes:{' '}
                          {ann.bboxes.length} · Polygons: {ann.polygons.length}
                        </p>
                        {ann.notes && <p className="text-xs text-slate-400">{ann.notes}</p>}

                        <div className="flex flex-wrap items-center gap-2 pt-2">
                          <button
                            type="button"
                            onClick={() => handleReview(ann.id, 'approved')}
                            className="inline-flex items-center gap-1 rounded-md bg-emerald-600/20 border border-emerald-500/40 px-2.5 py-1 text-xs font-medium text-emerald-300 hover:bg-emerald-600/30"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" /> Approve as Ground Truth
                          </button>
                          <button
                            type="button"
                            onClick={() => handleReview(ann.id, 'disagreement_flagged')}
                            className="inline-flex items-center gap-1 rounded-md bg-amber-600/20 border border-amber-500/40 px-2.5 py-1 text-xs font-medium text-amber-300 hover:bg-amber-600/30"
                          >
                            <AlertTriangle className="h-3.5 w-3.5" /> Flag Disagreement
                          </button>
                          <button
                            type="button"
                            onClick={() => handleReview(ann.id, 'rejected')}
                            className="inline-flex items-center gap-1 rounded-md bg-rose-600/20 border border-rose-500/40 px-2.5 py-1 text-xs font-medium text-rose-300 hover:bg-rose-600/30"
                          >
                            <XCircle className="h-3.5 w-3.5" /> Reject
                          </button>
                        </div>
                      </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {/* Review Audit Trail */}
              <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-5">
                <div className="flex items-center gap-2 mb-3">
                  <History className="h-4 w-4 text-blue-400" />
                  <h3 className="text-sm font-semibold text-white">
                    Review &amp; Disagreement Log ({imageReviews.length})
                  </h3>
                </div>
                {imageReviews.length === 0 ? (
                  <p className="text-xs text-slate-400">No review actions recorded for this image yet.</p>
                ) : (
                  <div className="space-y-2">
                    {imageReviews.map((r) => (
                      <div
                        key={r.id}
                        className="rounded-lg border border-slate-800 bg-[#060913] px-3 py-2 flex flex-wrap justify-between gap-2 text-xs"
                      >
                        <span className="text-slate-200">
                          <strong>{r.reviewerName}</strong> → <span className="font-mono">{r.decision}</span>
                          {r.disagreementReason ? ` (${r.disagreementReason})` : ''}
                        </span>
                        <span className="font-mono text-slate-500">{new Date(r.createdAt).toLocaleString()}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
