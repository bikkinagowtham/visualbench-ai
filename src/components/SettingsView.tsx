import { CheckCircle2, ShieldAlert, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { SUPPORTED_LANGUAGES } from '../i18n/translations';
import { api } from '../lib/api';
import type { ModelOption, UserSettingsRecord } from '../types';

interface SettingsViewProps {
  settings: UserSettingsRecord;
  models: ModelOption[];
  geminiConfigured: boolean;
  externalProvidersCount: number;
  onSettingsUpdated: (next: UserSettingsRecord) => void;
  onHistoryCleared: () => void;
}

export function SettingsView({
  settings,
  models,
  geminiConfigured,
  externalProvidersCount,
  onSettingsUpdated,
  onHistoryCleared,
}: SettingsViewProps) {
  const [displayName, setDisplayName] = useState(settings.displayName);
  const [role, setRole] = useState(settings.role);
  const [preferredLanguage, setPreferredLanguage] = useState(settings.preferredLanguage);
  const [defaultModel, setDefaultModel] = useState(settings.defaultModel);
  const [privacySaveHistory, setPrivacySaveHistory] = useState(settings.privacySaveHistory);
  const [maxUploadMb, setMaxUploadMb] = useState(settings.maxUploadMb);

  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    setDisplayName(settings.displayName);
    setRole(settings.role);
    setPreferredLanguage(settings.preferredLanguage);
    setDefaultModel(settings.defaultModel);
    setPrivacySaveHistory(settings.privacySaveHistory);
    setMaxUploadMb(settings.maxUploadMb);
  }, [settings]);

  const handleSave = async () => {
    setSaving(true);
    setSavedNotice(null);
    setErrorMsg(null);
    try {
      const res = await api.updateSettings({
        displayName,
        role,
        preferredLanguage,
        defaultModel,
        privacySaveHistory,
        maxUploadMb,
      });
      onSettingsUpdated(res.settings);
      setSavedNotice('Settings saved to SQLite configuration store.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleClearHistory = async () => {
    setErrorMsg(null);
    try {
      await api.clearHistory();
      setConfirmClear(false);
      setSavedNotice('Cleared vision analyses, experiments, benchmark runs, and assistant notes from local database.');
      onHistoryCleared();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not clear history.');
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold text-white">Researcher Settings &amp; Lab Configuration</h2>
        <p className="mt-1 text-sm text-slate-400">
          Manage default annotator/researcher identity, model preferences, upload size limits, and privacy controls.
        </p>
      </div>

      <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-6 space-y-5">
        <h3 className="font-display text-base font-semibold text-white">Researcher &amp; Annotator Profile</h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Display Name (Used for GT Reviews)</label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-sm text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Research Role</label>
            <input
              type="text"
              value={role}
              onChange={(e) => setRole(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-sm text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Preferred Language</label>
            <select
              value={preferredLanguage}
              onChange={(e) => setPreferredLanguage(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-sm text-white"
            >
              {SUPPORTED_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Default Evaluation Model</label>
            <select
              value={defaultModel}
              onChange={(e) => setDefaultModel(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-sm text-white"
            >
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label} ({m.provider} · {m.tier})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">
            Upload Size Cap (1–5 MB · Magic-byte enforced)
          </label>
          <input
            type="number"
            min={1}
            max={5}
            value={maxUploadMb}
            onChange={(e) => setMaxUploadMb(Math.min(5, Math.max(1, Number(e.target.value) || 5)))}
            className="w-32 rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 font-mono text-sm text-white"
          />
        </div>

        <label className="flex items-start gap-3 pt-2 cursor-pointer">
          <input
            type="checkbox"
            checked={privacySaveHistory}
            onChange={(e) => setPrivacySaveHistory(e.target.checked)}
            className="mt-1 h-4 w-4 rounded border-slate-700 bg-[#060913] text-blue-600"
          />
          <span className="text-xs text-slate-300">
            <strong className="block text-white">Persist Vision Lab &amp; Assistant History</strong>
            When disabled, multimodal image analyses and assistant queries run ephemerally without storing records in
            SQLite.
          </span>
        </label>

        {errorMsg && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">{errorMsg}</div>
        )}

        {savedNotice && (
          <div className="flex items-center gap-2 text-xs text-emerald-400">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            <span>{savedNotice}</span>
          </div>
        )}

        <button
          type="button"
          disabled={saving}
          onClick={handleSave}
          className="rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
        >
          {saving ? 'Saving...' : 'Save Settings'}
        </button>
      </div>

      {/* Server Security & Model Providers Status */}
      <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-6 space-y-3">
        <h3 className="font-display text-base font-semibold text-white">Server Model Adapters &amp; Privacy Controls</h3>
        <div className="text-xs leading-relaxed text-slate-300 space-y-1.5">
          <p>
            API credentials are managed strictly on the server via environment secrets (Settings &gt; Secrets) and never
            exposed in browser code.
          </p>
          <p>
            Gemini API Key:{' '}
            <strong className={geminiConfigured ? 'text-emerald-400' : 'text-amber-300'}>
              {geminiConfigured ? 'Configured' : 'Not configured (Local Baseline Mode active)'}
            </strong>
            {' · '}Additional External Adapters (<span className="font-mono">ADDITIONAL_MODEL_API_KEYS</span>):{' '}
            <strong className="font-mono text-white">{externalProvidersCount}</strong>
          </p>
        </div>

        <div className="pt-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-white">Purge Evaluation, Experiment &amp; Vision History</p>
            <p className="text-xs text-slate-400">
              Preserves datasets, infrastructure images, human ground truth, and tasks while wiping run logs.
            </p>
          </div>
          {!confirmClear ? (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 px-3.5 py-2 text-xs font-medium text-rose-300 hover:bg-rose-950/30"
            >
              <Trash2 className="h-3.5 w-3.5" /> Clear History
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleClearHistory}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-500"
              >
                <ShieldAlert className="h-3.5 w-3.5" /> Confirm Purge
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
