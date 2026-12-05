import { AlertTriangle, CheckCircle2, RefreshCw, ShieldCheck, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { CATEGORY_LABELS } from '../i18n/translations';
import { api } from '../lib/api';
import type { TaskRecord, ValidationReport } from '../types';

interface ValidationCenterViewProps {
  onValidationRun: () => void;
}

export function ValidationCenterView({ onValidationRun }: ValidationCenterViewProps) {
  const [logs, setLogs] = useState<
    Array<{
      id: string;
      taskId: string;
      taskTitle: string;
      taskCategory: string;
      taskDifficulty: string;
      status: string;
      computedAnswer: string | null;
      ambiguityScore: number;
      isReproducible: boolean;
      checks: Array<{ name: string; passed: boolean; detail: string }>;
      notes: string;
      verifiedAt: string;
    }>
  >([]);
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [selectedTaskId, setSelectedTaskId] = useState('');
  const [liveReport, setLiveReport] = useState<ValidationReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [verifying, setVerifying] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [logsRes, tasksRes] = await Promise.all([api.getValidationLogs(), api.getTasks({ limit: 50 })]);
      setLogs(logsRes.logs);
      setTasks(tasksRes.tasks);
      if (tasksRes.tasks.length > 0 && !selectedTaskId) {
        setSelectedTaskId(tasksRes.tasks[0].id);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleVerifySelected = async () => {
    if (!selectedTaskId) return;
    setVerifying(true);
    try {
      const res = await api.validateTaskById(selectedTaskId);
      setLiveReport(res.report);
      await loadData();
      onValidationRun();
    } finally {
      setVerifying(false);
    }
  };

  const handleTamperTest = async () => {
    const task = tasks.find((t) => t.id === selectedTaskId);
    if (!task) return;
    setVerifying(true);
    try {
      const res = await api.validateCustomSpec({
        question: 'Approximately how many maybe items are shown?',
        groundTruth: '99999',
        answerType: task.answerType,
        options: task.options,
        spec: task.spec,
      });
      setLiveReport(res.report);
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold text-white">Independent Validation Center</h2>
        <p className="mt-1 text-sm text-slate-400">
          Deterministic answer verification engine. Independently recomputes scene ground truth, detects ambiguous
          prompts, and rejects invalid tasks.
        </p>
      </div>

      {/* Interactive Deterministic Verifier Panel */}
      <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="flex-1">
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Select Task for Independent Audit</label>
            <select
              value={selectedTaskId}
              onChange={(e) => setSelectedTaskId(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-sm text-white"
            >
              {tasks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title} ({CATEGORY_LABELS[t.category]} · GT: {t.groundTruth})
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={verifying || !selectedTaskId}
              onClick={handleVerifySelected}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${verifying ? 'animate-spin' : ''}`} />
              Run Independent Solver
            </button>
            <button
              type="button"
              disabled={verifying || !selectedTaskId}
              onClick={handleTamperTest}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-[#060913] px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              Test Ambiguity &amp; Tamper Rejection
            </button>
          </div>
        </div>

        {liveReport && (
          <div className="rounded-lg border border-slate-800 bg-[#060913] p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {liveReport.status === 'verified' ? (
                  <CheckCircle2 className="h-5 w-5 text-emerald-400" />
                ) : liveReport.status === 'ambiguous' ? (
                  <AlertTriangle className="h-5 w-5 text-amber-400" />
                ) : (
                  <XCircle className="h-5 w-5 text-rose-400" />
                )}
                <span className="font-display text-base font-semibold text-white capitalize">
                  Validation Verdict: {liveReport.status}
                </span>
              </div>
              <div className="flex items-center gap-4 text-xs font-mono text-slate-300 tabular-nums">
                <span>Computed Answer: {liveReport.computedAnswer ?? 'null'}</span>
                <span>Ambiguity Score: {liveReport.ambiguityScore}</span>
                <span>Reproducible: {liveReport.isReproducible ? 'YES' : 'NO'}</span>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {liveReport.checks.map((c, idx) => (
                <div key={idx} className="rounded-md border border-slate-800/80 bg-[#0B1120] p-3 text-xs">
                  <div className="flex items-center justify-between font-medium">
                    <span className="text-slate-200">{c.name}</span>
                    <span className={c.passed ? 'text-emerald-400' : 'text-rose-400'}>
                      {c.passed ? 'PASS' : 'FAIL'}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-400">{c.detail}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Stored Validation Audit Trail */}
      <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-6">
        <div className="flex items-center gap-2 mb-4">
          <ShieldCheck className="h-5 w-5 text-emerald-400" aria-hidden="true" />
          <h3 className="font-display text-base font-semibold text-white">Deterministic Validation Audit Trail</h3>
        </div>

        {loading ? (
          <div className="py-8 text-center text-xs text-slate-400">Loading validation records...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="pb-2.5 font-medium">Task</th>
                  <th className="pb-2.5 font-medium">Category</th>
                  <th className="pb-2.5 font-medium">Computed GT</th>
                  <th className="pb-2.5 font-medium">Ambiguity</th>
                  <th className="pb-2.5 font-medium">Verdict</th>
                  <th className="pb-2.5 font-medium">Audit Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-800/30">
                    <td className="py-2.5 pr-3 font-medium text-white">{log.taskTitle}</td>
                    <td className="py-2.5 pr-3 text-slate-300">
                      {CATEGORY_LABELS[log.taskCategory] || log.taskCategory}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-blue-300">{log.computedAnswer ?? '—'}</td>
                    <td className="py-2.5 pr-3 font-mono text-slate-300 tabular-nums">{log.ambiguityScore}</td>
                    <td className="py-2.5 pr-3">
                      <span
                        className={`font-semibold uppercase ${
                          log.status === 'verified'
                            ? 'text-emerald-400'
                            : log.status === 'ambiguous'
                              ? 'text-amber-400'
                              : 'text-rose-400'
                        }`}
                      >
                        {log.status}
                      </span>
                    </td>
                    <td className="py-2.5 text-slate-400 max-w-md truncate">{log.notes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
