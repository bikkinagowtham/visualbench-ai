import {
  BarChart3,
  Bot,
  Bug,
  CheckSquare,
  Database,
  Eye,
  FileText,
  FlaskConical,
  History,
  Home,
  LayoutDashboard,
  Menu,
  PenTool,
  Settings,
  Sparkles,
  X,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { getT, SUPPORTED_LANGUAGES } from '../i18n/translations';
import type { ViewId } from '../types';

interface WorkspaceShellProps {
  activeView: ViewId;
  onNavigate: (view: ViewId) => void;
  language: string;
  onLanguageChange: (lang: string) => void;
  geminiConfigured: boolean;
  children: ReactNode;
}

export function WorkspaceShell({
  activeView,
  onNavigate,
  language,
  onLanguageChange,
  geminiConfigured,
  children,
}: WorkspaceShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const t = getT(language);

  const navGroups: Array<{
    group: string;
    items: Array<{ id: ViewId; label: string; icon: typeof LayoutDashboard }>;
  }> = [
    {
      group: 'Workspace',
      items: [
        { id: 'overview', label: t.nav.overview, icon: LayoutDashboard },
        { id: 'image_intelligence', label: t.nav.image_intelligence, icon: Eye },
        { id: 'dataset_studio', label: t.nav.dataset_studio, icon: Database },
      ],
    },
    {
      group: 'Ground Truth & Tasks',
      items: [
        { id: 'annotation_center', label: t.nav.annotation_center, icon: PenTool },
        { id: 'ground_truth', label: t.nav.ground_truth, icon: CheckSquare },
        { id: 'task_factory', label: t.nav.task_factory, icon: Sparkles },
      ],
    },
    {
      group: 'Evaluation & Diagnostics',
      items: [
        { id: 'eval_arena', label: t.nav.eval_arena, icon: FlaskConical },
        { id: 'benchmark_explorer', label: t.nav.benchmark_explorer, icon: BarChart3 },
        { id: 'error_detective', label: t.nav.error_detective, icon: Bug },
        { id: 'research_assistant', label: t.nav.research_assistant, icon: Bot },
      ],
    },
    {
      group: 'Reproducibility & Lab',
      items: [
        { id: 'experiment_history', label: t.nav.experiment_history, icon: History },
        { id: 'reports', label: t.nav.reports, icon: FileText },
        { id: 'settings', label: t.nav.settings, icon: Settings },
      ],
    },
  ];

  const allItems = navGroups.flatMap((g) => g.items);
  const currentLabel = allItems.find((n) => n.id === activeView)?.label || 'Workspace';

  const handleSelect = (id: ViewId) => {
    onNavigate(id);
    setMobileMenuOpen(false);
  };

  const renderNav = () => (
    <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="Workspace modules">
      {navGroups.map((grp) => (
        <div key={grp.group}>
          <p className="px-3 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">{grp.group}</p>
          <div className="space-y-0.5">
            {grp.items.map((item) => {
              const Icon = item.icon;
              const active = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelect(item.id)}
                  className={`w-full flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-blue-600/15 text-blue-300 border border-blue-500/30'
                      : 'text-slate-300 hover:bg-slate-800/60 hover:text-white border border-transparent'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );

  return (
    <div className="min-h-screen bg-[#060913] text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-slate-800/80 bg-[#080D1A]">
        <div className="flex h-16 items-center px-6 border-b border-slate-800/80">
          <button
            type="button"
            onClick={() => handleSelect('landing')}
            className="text-left hover:opacity-90 transition-opacity"
          >
            <span className="block font-display text-lg font-bold tracking-tight text-white whitespace-nowrap">
              VisualBench AI
            </span>
            <span className="block text-[11px] text-blue-400">Model Evaluation Lab</span>
          </button>
        </div>

        {renderNav()}

        <div className="border-t border-slate-800/80 p-4 space-y-3">
          <div className="text-xs text-slate-400">
            <span className="block font-medium text-slate-300">
              {geminiConfigured ? 'Multimodal API Connected' : 'Baseline Mode Active'}
            </span>
            <span className="block mt-0.5">
              {geminiConfigured ? 'Gemini + configured adapters ready' : 'Configure GEMINI_API_KEY in Secrets'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => handleSelect('landing')}
            className="w-full flex items-center justify-center gap-2 rounded-lg border border-slate-800 bg-[#0B1120] px-3 py-2 text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <Home className="h-3.5 w-3.5" aria-hidden="true" />
            {t.nav.landing}
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/70" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative z-10 w-68 max-w-[82vw] bg-[#080D1A] border-r border-slate-800 flex flex-col">
            <div className="flex h-16 items-center justify-between px-5 border-b border-slate-800">
              <span className="font-display text-lg font-bold text-white">VisualBench AI</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="p-2 text-slate-300 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderNav()}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 h-16 border-b border-slate-800/80 bg-[#060913]/90 backdrop-blur-md px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-lg border border-slate-800 text-slate-300 hover:text-white"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-slate-400">VisualBench AI</span>
              <span className="hidden sm:inline text-slate-600" aria-hidden="true">/</span>
              <h1 className="font-display font-semibold text-white truncate">{currentLabel}</h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <select
              value={language}
              onChange={(e) => onLanguageChange(e.target.value)}
              aria-label="Select workspace language"
              className="rounded-lg border border-slate-800 bg-[#0B1120] px-2.5 py-1.5 text-xs font-medium text-slate-200 focus:outline-none focus:border-blue-500"
            >
              {SUPPORTED_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => onNavigate(activeView === 'eval_arena' ? 'reports' : 'eval_arena')}
              className="rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0"
            >
              {activeView === 'eval_arena' ? 'Research Reports' : 'Evaluation Arena'}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
