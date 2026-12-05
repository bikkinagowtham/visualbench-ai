import { Suspense, lazy, useEffect, useState } from 'react';
import { LandingPage } from './components/LandingPage';
import { WorkspaceShell } from './components/WorkspaceShell';
import { api } from './lib/api';
import type {
  AnalyticsSummary,
  BenchmarkRunRecord,
  DatasetRecord,
  ExperimentRecord,
  ModelOption,
  UserSettingsRecord,
  ViewId,
} from './types';

const DashboardView = lazy(() =>
  import('./components/DashboardView').then((m) => ({ default: m.DashboardView })),
);
const ImageIntelligenceView = lazy(() =>
  import('./components/ImageIntelligenceView').then((m) => ({ default: m.ImageIntelligenceView })),
);
const DatasetStudioView = lazy(() =>
  import('./components/DatasetStudioView').then((m) => ({ default: m.DatasetStudioView })),
);
const AnnotationCenterView = lazy(() =>
  import('./components/AnnotationCenterView').then((m) => ({ default: m.AnnotationCenterView })),
);
const TaskFactoryView = lazy(() =>
  import('./components/TaskFactoryView').then((m) => ({ default: m.TaskFactoryView })),
);
const GroundTruthManagerView = lazy(() =>
  import('./components/GroundTruthManagerView').then((m) => ({ default: m.GroundTruthManagerView })),
);
const ModelEvaluationArenaView = lazy(() =>
  import('./components/ModelEvaluationArenaView').then((m) => ({ default: m.ModelEvaluationArenaView })),
);
const BenchmarkExplorerView = lazy(() =>
  import('./components/BenchmarkExplorerView').then((m) => ({ default: m.BenchmarkExplorerView })),
);
const ErrorDetectiveView = lazy(() =>
  import('./components/ErrorDetectiveView').then((m) => ({ default: m.ErrorDetectiveView })),
);
const ResearchAssistantView = lazy(() =>
  import('./components/ResearchAssistantView').then((m) => ({ default: m.ResearchAssistantView })),
);
const ExperimentHistoryView = lazy(() =>
  import('./components/ExperimentHistoryView').then((m) => ({ default: m.ExperimentHistoryView })),
);
const ReportsView = lazy(() =>
  import('./components/ReportsView').then((m) => ({ default: m.ReportsView })),
);
const SettingsView = lazy(() =>
  import('./components/SettingsView').then((m) => ({ default: m.SettingsView })),
);

function WorkspaceViewSkeleton() {
  return (
    <div className="space-y-4 animate-pulse">
      <div className="h-8 w-64 rounded-lg bg-[#0B1120] border border-slate-800" />
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="h-32 rounded-xl bg-[#0B1120] border border-slate-800" />
        <div className="h-32 rounded-xl bg-[#0B1120] border border-slate-800" />
        <div className="h-32 rounded-xl bg-[#0B1120] border border-slate-800" />
      </div>
      <div className="h-64 rounded-xl bg-[#0B1120] border border-slate-800" />
    </div>
  );
}

export default function App() {
  const [activeView, setActiveView] = useState<ViewId>('landing');
  const [language, setLanguage] = useState('en');
  const [models, setModels] = useState<ModelOption[]>([]);
  const [defaultModel, setDefaultModel] = useState('');
  const [geminiConfigured, setGeminiConfigured] = useState(false);
  const [externalProvidersCount, setExternalProvidersCount] = useState(0);

  const [analytics, setAnalytics] = useState<AnalyticsSummary | null>(null);
  const [datasets, setDatasets] = useState<DatasetRecord[]>([]);
  const [runs, setRuns] = useState<BenchmarkRunRecord[]>([]);
  const [experiments, setExperiments] = useState<ExperimentRecord[]>([]);
  const [settings, setSettings] = useState<UserSettingsRecord | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshWorkspaceData = async () => {
    try {
      const [configRes, analyticsRes, dsRes, runsRes, expRes, settingsRes] = await Promise.all([
        api.getModelsConfig(),
        api.getAnalytics(),
        api.getDatasets(),
        api.getBenchmarks(),
        api.getExperiments(),
        api.getSettings(),
      ]);
      setModels(configRes.models);
      setDefaultModel(settingsRes.settings.defaultModel || configRes.defaultModel);
      setGeminiConfigured(configRes.geminiConfigured);
      setExternalProvidersCount(configRes.externalProvidersCount || 0);
      setAnalytics(analyticsRes);
      setDatasets(dsRes.datasets);
      setRuns(runsRes.runs);
      setExperiments(expRes.experiments);
      setSettings(settingsRes.settings);
      setLanguage(settingsRes.settings.preferredLanguage || 'en');
    } catch (err) {
      console.error('Failed to load workspace bootstrap data:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refreshWorkspaceData();
  }, []);

  const handleLanguageChange = async (lang: string) => {
    setLanguage(lang);
    try {
      const res = await api.updateSettings({ preferredLanguage: lang });
      setSettings(res.settings);
    } catch {
      // Keep client selection even if persistence call fails
    }
  };

  if (activeView === 'landing') {
    return (
      <LandingPage
        onNavigate={setActiveView}
        language={language}
        onLanguageChange={handleLanguageChange}
        analytics={analytics}
      />
    );
  }

  return (
    <WorkspaceShell
      activeView={activeView}
      onNavigate={setActiveView}
      language={language}
      onLanguageChange={handleLanguageChange}
      geminiConfigured={geminiConfigured}
    >
      <Suspense fallback={<WorkspaceViewSkeleton />}>
        {activeView === 'overview' && (
          <DashboardView
            analytics={analytics}
            recentRuns={runs}
            experiments={experiments}
            onNavigate={setActiveView}
            loading={loading}
          />
        )}

        {activeView === 'image_intelligence' && (
          <ImageIntelligenceView
            datasets={datasets}
            models={models}
            defaultModel={defaultModel}
            language={language}
            geminiConfigured={geminiConfigured}
            onRefresh={refreshWorkspaceData}
          />
        )}

        {activeView === 'dataset_studio' && (
          <DatasetStudioView datasets={datasets} onRefresh={refreshWorkspaceData} />
        )}

        {activeView === 'annotation_center' && (
          <AnnotationCenterView
            annotatorName={settings?.displayName || 'Human Inspector'}
            onRefresh={refreshWorkspaceData}
          />
        )}

        {activeView === 'task_factory' && (
          <TaskFactoryView datasets={datasets} onRefresh={refreshWorkspaceData} />
        )}

        {activeView === 'ground_truth' && (
          <GroundTruthManagerView
            reviewerName={settings?.displayName || 'Lead Reviewer'}
            onRefresh={refreshWorkspaceData}
          />
        )}

        {activeView === 'eval_arena' && (
          <ModelEvaluationArenaView
            datasets={datasets}
            models={models}
            defaultModel={defaultModel}
            geminiConfigured={geminiConfigured}
            onExperimentCompleted={refreshWorkspaceData}
          />
        )}

        {activeView === 'benchmark_explorer' && (
          <BenchmarkExplorerView
            experiments={experiments}
            datasets={datasets}
            models={models}
            defaultModel={defaultModel}
            geminiConfigured={geminiConfigured}
            runs={runs}
            analytics={analytics}
            onRefresh={refreshWorkspaceData}
          />
        )}

        {activeView === 'error_detective' && <ErrorDetectiveView experiments={experiments} />}

        {activeView === 'research_assistant' && (
          <ResearchAssistantView
            runs={runs}
            experiments={experiments}
            models={models}
            defaultModel={defaultModel}
            language={language}
            geminiConfigured={geminiConfigured}
          />
        )}

        {activeView === 'experiment_history' && (
          <ExperimentHistoryView experiments={experiments} onRefresh={refreshWorkspaceData} />
        )}

        {activeView === 'reports' && <ReportsView />}

        {activeView === 'settings' && settings && (
          <SettingsView
            settings={settings}
            models={models}
            geminiConfigured={geminiConfigured}
            externalProvidersCount={externalProvidersCount}
            onSettingsUpdated={(next) => {
              setSettings(next);
              setLanguage(next.preferredLanguage);
              setDefaultModel(next.defaultModel);
            }}
            onHistoryCleared={refreshWorkspaceData}
          />
        )}
      </Suspense>
    </WorkspaceShell>
  );
}
