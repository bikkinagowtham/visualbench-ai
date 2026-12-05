import { ChevronLeft, ChevronRight, Download, History, Plus, Search, Upload } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { CATEGORY_LABELS } from '../i18n/translations';
import { api } from '../lib/api';
import type { DatasetRecord, TaskRecord } from '../types';
import { DragDropUploadZone } from './DragDropUploadZone';

interface DatasetExplorerViewProps {
  datasets: DatasetRecord[];
  onRefresh: () => void;
}

const TASK_PAGE_SIZE = 20;

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function csvToTasks(text: string): unknown[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) {
    throw new Error('CSV must have a header row and at least one task row.');
  }
  const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
  return lines.slice(1).map((line, idx) => {
    const cols = parseCsvLine(line);
    const get = (key: string) => {
      const i = headers.indexOf(key);
      return i >= 0 ? cols[i] || '' : '';
    };
    return {
      title: get('title') || `Imported Task ${idx + 1}`,
      category: get('category') || 'object_counting',
      difficulty: get('difficulty') || 'easy',
      question: get('question'),
      groundTruth: get('groundtruth') || get('ground_truth') || get('answer'),
      answerType: get('answertype') || get('answer_type') || 'string',
      options: get('options') ? get('options').split('|').map((s) => s.trim()).filter(Boolean) : [],
      spec: get('spec') ? JSON.parse(get('spec')) : { source: 'csv_import', row: idx + 1 },
    };
  });
}

export function DatasetExplorerView({ datasets, onRefresh }: DatasetExplorerViewProps) {
  const [selectedDataset, setSelectedDataset] = useState(datasets[0]?.id || 'all');
  const [category, setCategory] = useState('all');
  const [difficulty, setDifficulty] = useState('all');
  const [validationStatus, setValidationStatus] = useState('all');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(0);

  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedTask, setSelectedTask] = useState<TaskRecord | null>(null);
  const [versions, setVersions] = useState<
    Array<{ id: string; version: number; question: string; ground_truth: string; changed_by: string; created_at: string }>
  >([]);

  // Edit state
  const [editQuestion, setEditQuestion] = useState('');
  const [editGroundTruth, setEditGroundTruth] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Create dataset modal
  const [showNewDataset, setShowNewDataset] = useState(false);
  const [newDsName, setNewDsName] = useState('');
  const [newDsDomain, setNewDsDomain] = useState('Multimodal Reasoning');
  const [newDsDesc, setNewDsDesc] = useState('');

  // Import JSON/CSV modal
  const [showImport, setShowImport] = useState(false);
  const [importJsonText, setImportJsonText] = useState('');
  const [importResult, setImportResult] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(0);
    }, 250);
    return () => clearTimeout(t);
  }, [search]);

  const selectTask = useCallback(async (task: TaskRecord) => {
    setSelectedTask(task);
    setEditQuestion(task.question);
    setEditGroundTruth(task.groundTruth);
    setStatusMessage(null);
    try {
      const v = await api.getTaskVersions(task.id);
      setVersions(v.versions);
    } catch {
      setVersions([]);
    }
  }, []);

  const loadTasks = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      try {
        const res = await api.getTasks(
          {
            datasetId: selectedDataset,
            category,
            difficulty,
            validationStatus,
            search: debouncedSearch,
            limit: TASK_PAGE_SIZE,
            offset: page * TASK_PAGE_SIZE,
          },
          signal,
        );
        setTasks(res.tasks);
        setTotal(res.total);
        setErrorMsg(null);
        if (res.tasks.length > 0 && (!selectedTask || !res.tasks.some((t) => t.id === selectedTask.id))) {
          selectTask(res.tasks[0]);
        }
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        setErrorMsg(err instanceof Error ? err.message : 'Failed to load tasks.');
      } finally {
        setLoading(false);
      }
    },
    [selectedDataset, category, difficulty, validationStatus, debouncedSearch, page, selectTask, selectedTask],
  );

  useEffect(() => {
    const controller = new AbortController();
    loadTasks(controller.signal);
    return () => controller.abort();
  }, [selectedDataset, category, difficulty, validationStatus, debouncedSearch, page]);

  const handleSaveEdit = async () => {
    if (!selectedTask) return;
    setSavingEdit(true);
    setStatusMessage(null);
    try {
      const res = await api.updateTask(selectedTask.id, {
        question: editQuestion,
        groundTruth: editGroundTruth,
      });
      setSelectedTask(res.task);
      setStatusMessage(`Saved v${res.task.version} · Independent validation: ${res.validation.status.toUpperCase()}`);
      await loadTasks();
      const v = await api.getTaskVersions(res.task.id);
      setVersions(v.versions);
      onRefresh();
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleCreateDataset = async () => {
    if (!newDsName.trim()) return;
    try {
      const res = await api.createDataset({
        name: newDsName,
        description: newDsDesc || 'Custom visual benchmark suite',
        domain: newDsDomain,
        language: 'en',
      });
      setShowNewDataset(false);
      setNewDsName('');
      setNewDsDesc('');
      setSelectedDataset(res.dataset.id);
      setPage(0);
      onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create dataset.');
    }
  };

  const runTasksImport = async (tasksArr: unknown[]) => {
    const targetDs = selectedDataset === 'all' ? datasets[0]?.id || 'ds_core_calibration' : selectedDataset;
    const res = await api.importDatasetTasks({ datasetId: targetDs, tasks: tasksArr });
    setImportResult(
      `Imported ${res.importedCount} task(s). Skipped ${res.skippedDuplicates.length} duplicate(s). Rejected ${res.rejected.length}.`,
    );
    setPage(0);
    await loadTasks();
    onRefresh();
  };

  const handleImportJson = async () => {
    setImportResult(null);
    try {
      const parsed = JSON.parse(importJsonText);
      const tasksArr = Array.isArray(parsed) ? parsed : parsed.tasks;
      if (!Array.isArray(tasksArr)) {
        setImportResult('JSON must be an array of tasks or an object with a "tasks" array.');
        return;
      }
      await runTasksImport(tasksArr);
    } catch (err) {
      setImportResult(err instanceof Error ? err.message : 'Invalid JSON payload.');
    }
  };

  const handleDatasetFileUpload = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    setImportResult(null);
    try {
      const text = await file.text();
      if (file.name.toLowerCase().endsWith('.csv')) {
        const tasksArr = csvToTasks(text);
        await runTasksImport(tasksArr);
      } else {
        setImportJsonText(text);
        const parsed = JSON.parse(text);
        const tasksArr = Array.isArray(parsed) ? parsed : parsed.tasks;
        if (!Array.isArray(tasksArr)) {
          setImportResult('JSON file must contain an array of tasks or a "tasks" array property.');
          return;
        }
        await runTasksImport(tasksArr);
      }
    } catch (err) {
      setImportResult(err instanceof Error ? err.message : 'Could not import dataset file.');
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / TASK_PAGE_SIZE));

  const exportDsId = selectedDataset === 'all' ? datasets[0]?.id || 'ds_core_calibration' : selectedDataset;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">Dataset Workspace &amp; Explorer</h2>
          <p className="mt-1 text-sm text-slate-400">
            Browse calibrated visual suites, inspect task version history, import JSON batches, and export CSV/JSON.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowNewDataset((s) => !s)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            <Plus className="h-3.5 w-3.5" /> New Dataset
          </button>
          <button
            type="button"
            onClick={() => setShowImport((s) => !s)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            <Upload className="h-3.5 w-3.5" /> Import JSON / CSV
          </button>
          <a
            href={`/api/datasets/${encodeURIComponent(exportDsId)}/export?format=json`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5" /> Export JSON
          </a>
          <a
            href={`/api/datasets/${encodeURIComponent(exportDsId)}/export?format=csv`}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-500"
          >
            <Download className="h-3.5 w-3.5" /> Export CSV
          </a>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">{errorMsg}</div>
      )}

      {showNewDataset && (
        <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-5 grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
          <div>
            <label className="block text-xs text-slate-300 mb-1">Dataset Name</label>
            <input
              type="text"
              value={newDsName}
              onChange={(e) => setNewDsName(e.target.value)}
              placeholder="e.g., Spatial Grid v2"
              className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-300 mb-1">Domain</label>
            <input
              type="text"
              value={newDsDomain}
              onChange={(e) => setNewDsDomain(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-300 mb-1">Description</label>
            <input
              type="text"
              value={newDsDesc}
              onChange={(e) => setNewDsDesc(e.target.value)}
              placeholder="Benchmark focus"
              className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white"
            />
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleCreateDataset}
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
            >
              Create
            </button>
            <button
              type="button"
              onClick={() => setShowNewDataset(false)}
              className="rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {showImport && (
        <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">Import Tasks JSON or CSV (Duplicate-Checked &amp; Validated)</h3>
            <button type="button" onClick={() => setShowImport(false)} className="text-xs text-slate-400 hover:text-white">
              Close
            </button>
          </div>
          <DragDropUploadZone
            compact
            multiple={false}
            accept=".json,.csv,application/json,text/csv"
            allowedMimeTypes={['application/json', 'text/csv', 'text/plain']}
            allowedExtensions={['.json', '.csv']}
            label="Drop a .json or .csv task dataset file here, or click to upload"
            helperText="CSV columns: title, category, difficulty, question, groundTruth, answerType"
            onFilesSelected={handleDatasetFileUpload}
            onValidationError={(msg) => setImportResult(`Unsupported file: ${msg}`)}
          />
          <textarea
            rows={4}
            value={importJsonText}
            onChange={(e) => setImportJsonText(e.target.value)}
            placeholder='Or paste exported JSON ({ "tasks": [...] }) to import into the selected dataset...'
            className="w-full rounded-lg border border-slate-700 bg-[#060913] p-3 font-mono text-xs text-slate-200"
          />
          <div className="flex items-center justify-between gap-4">
            <button
              type="button"
              onClick={handleImportJson}
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
            >
              Validate &amp; Import Pasted JSON
            </button>
            {importResult && <p className="text-xs text-slate-200">{importResult}</p>}
          </div>
        </div>
      )}

      {/* Filter Bar */}
      <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <select
          value={selectedDataset}
          onChange={(e) => setSelectedDataset(e.target.value)}
          className="rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white"
        >
          <option value="all">All Datasets</option>
          {datasets.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name} ({d.taskCount})
            </option>
          ))}
        </select>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white"
        >
          <option value="all">All Categories</option>
          {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <select
          value={difficulty}
          onChange={(e) => setDifficulty(e.target.value)}
          className="rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white"
        >
          <option value="all">All Difficulties</option>
          <option value="easy">Easy</option>
          <option value="medium">Medium</option>
          <option value="hard">Hard</option>
        </select>
        <select
          value={validationStatus}
          onChange={(e) => setValidationStatus(e.target.value)}
          className="rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white"
        >
          <option value="all">All Validation States</option>
          <option value="verified">Verified</option>
          <option value="ambiguous">Ambiguous</option>
          <option value="rejected">Rejected</option>
        </select>
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadTasks()}
            placeholder="Search title or question..."
            className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white"
          />
          <button
            type="button"
            onClick={() => loadTasks()}
            aria-label="Search tasks"
            className="rounded-lg border border-slate-700 bg-[#060913] p-2 text-slate-300 hover:text-white"
          >
            <Search className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Master-Detail Task Explorer */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 rounded-xl border border-slate-800 bg-[#0B1120] p-4 space-y-2 max-h-[640px] flex flex-col">
          <div className="flex items-center justify-between px-1 pb-2 border-b border-slate-800 text-xs text-slate-400">
            <span>Matching Tasks</span>
            <span className="font-mono tabular-nums">{total} total</span>
          </div>
          <div className="space-y-2 overflow-y-auto flex-1 pr-1">
            {loading ? (
              <div className="py-10 text-center text-xs text-slate-400">Loading tasks...</div>
            ) : tasks.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400">No tasks match the current filters.</div>
            ) : (
              tasks.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => selectTask(t)}
                  className={`w-full text-left rounded-lg border p-3 transition-colors ${
                    selectedTask?.id === t.id
                      ? 'border-blue-500/50 bg-blue-950/20'
                      : 'border-slate-800/80 bg-[#060913] hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-white truncate">{t.title}</span>
                    <span
                      className={`font-mono uppercase text-[11px] ${
                        t.validationStatus === 'verified'
                          ? 'text-emerald-400'
                          : t.validationStatus === 'ambiguous'
                            ? 'text-amber-400'
                            : 'text-rose-400'
                      }`}
                    >
                      {t.validationStatus}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-400">
                    {CATEGORY_LABELS[t.category]} · {t.difficulty} · v{t.version}
                  </p>
                </button>
              ))
            )}
          </div>
          {total > TASK_PAGE_SIZE && (
            <div className="flex items-center justify-between pt-2 border-t border-slate-800 text-xs text-slate-400">
              <button
                type="button"
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-1 text-slate-300 hover:text-white disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" /> Prev
              </button>
              <span className="font-mono tabular-nums">
                Page {page + 1} / {totalPages}
              </span>
              <button
                type="button"
                disabled={page + 1 >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-1 text-slate-300 hover:text-white disabled:opacity-40"
              >
                Next <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        <div className="lg:col-span-7 rounded-xl border border-slate-800 bg-[#0B1120] p-6">
          {!selectedTask ? (
            <div className="py-16 text-center text-xs text-slate-400">Select a task to inspect details and versions.</div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-800">
                <div>
                  <h3 className="font-display text-lg font-semibold text-white">{selectedTask.title}</h3>
                  <p className="text-xs text-slate-400 font-mono">
                    ID: {selectedTask.id} · Spec Hash: {selectedTask.specHash} · Version {selectedTask.version}
                  </p>
                </div>
                <span
                  className={`text-xs font-semibold uppercase ${
                    selectedTask.validationStatus === 'verified'
                      ? 'text-emerald-400'
                      : selectedTask.validationStatus === 'ambiguous'
                        ? 'text-amber-400'
                        : 'text-rose-400'
                  }`}
                >
                  {selectedTask.validationStatus}
                </span>
              </div>

              <div
                className="rounded-lg border border-slate-800 bg-[#060913] p-3 [&_svg]:w-full [&_svg]:h-auto"
                dangerouslySetInnerHTML={{ __html: selectedTask.svg }}
              />

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Question (Edit &amp; Re-validate)</label>
                  <textarea
                    rows={2}
                    value={editQuestion}
                    onChange={(e) => setEditQuestion(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white"
                  />
                </div>
                <div className="flex flex-col sm:flex-row sm:items-end gap-3">
                  <div className="flex-1">
                    <label className="block text-xs font-medium text-slate-300 mb-1">Ground Truth</label>
                    <input
                      type="text"
                      value={editGroundTruth}
                      onChange={(e) => setEditGroundTruth(e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 font-mono text-xs text-white"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={savingEdit}
                    onClick={handleSaveEdit}
                    className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50 whitespace-nowrap"
                  >
                    {savingEdit ? 'Saving...' : 'Save New Version & Verify'}
                  </button>
                </div>
                {statusMessage && <p className="text-xs text-blue-300">{statusMessage}</p>}
              </div>

              {/* Version History */}
              <div className="pt-4 border-t border-slate-800">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-300 mb-2">
                  <History className="h-3.5 w-3.5" aria-hidden="true" />
                  Task Version History ({versions.length})
                </div>
                <div className="space-y-1.5 max-h-36 overflow-y-auto">
                  {versions.map((v) => (
                    <div key={v.id} className="rounded-md border border-slate-800/80 bg-[#060913] px-3 py-2 text-xs">
                      <div className="flex items-center justify-between text-slate-400">
                        <span className="font-mono text-slate-200">v{v.version}</span>
                        <span>{v.changed_by}</span>
                      </div>
                      <p className="mt-0.5 text-slate-300 truncate">GT: {v.ground_truth} — {v.question}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
