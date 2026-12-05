import { BookOpen, ChevronDown, ChevronUp, HelpCircle, Lightbulb, MousePointerClick } from 'lucide-react';
import { useState } from 'react';

export interface ButtonGuideItem {
  button: string;
  effect: string;
}

export interface BeginnerGuideCardProps {
  featureName: string;
  whatIsIt: string;
  whyUseful: string;
  steps: string[];
  example: string;
  buttonGuides: ButtonGuideItem[];
  defaultOpen?: boolean;
}

export function BeginnerGuideCard({
  featureName,
  whatIsIt,
  whyUseful,
  steps,
  example,
  buttonGuides,
  defaultOpen = false,
}: BeginnerGuideCardProps) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <section
      aria-label={`How to use ${featureName}`}
      className="rounded-xl border border-blue-500/25 bg-[#0B1120] overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-[#0E1629] border-b border-slate-800/80">
        <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-blue-300">
          <HelpCircle className="h-4 w-4 text-blue-400 shrink-0" aria-hidden="true" />
          <span>How to Use: {featureName}</span>
        </div>
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-[#060913] px-2.5 py-1 text-xs font-medium text-slate-300 hover:text-white hover:border-slate-600 transition-colors"
        >
          {open ? (
            <>
              <span>Hide Guide</span>
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            </>
          ) : (
            <>
              <span>Show Guide</span>
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            </>
          )}
        </button>
      </div>

      {open && (
        <div className="p-4 sm:p-5 space-y-4 text-xs leading-relaxed text-slate-300">
          {/* What & Why */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="rounded-lg border border-slate-800 bg-[#060913] p-3.5 space-y-1">
              <p className="font-semibold text-white flex items-center gap-1.5">
                <BookOpen className="h-3.5 w-3.5 text-blue-400 shrink-0" aria-hidden="true" />
                <span>What is this feature?</span>
              </p>
              <p className="text-slate-300">{whatIsIt}</p>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#060913] p-3.5 space-y-1">
              <p className="font-semibold text-white flex items-center gap-1.5">
                <Lightbulb className="h-3.5 w-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                <span>Why is this useful?</span>
              </p>
              <p className="text-slate-300">{whyUseful}</p>
            </div>
          </div>

          {/* Steps + Real-World Example */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
            <div className="lg:col-span-7 rounded-lg border border-slate-800 bg-[#060913] p-3.5 space-y-1.5">
              <p className="font-semibold text-white">Step-by-step instructions for beginners</p>
              <ol className="list-decimal pl-4 space-y-1 text-slate-300">
                {steps.map((step, idx) => (
                  <li key={idx}>{step}</li>
                ))}
              </ol>
            </div>
            <div className="lg:col-span-5 rounded-lg border border-emerald-500/25 bg-emerald-950/10 p-3.5 space-y-1.5">
              <p className="font-semibold text-emerald-300">Simple real-world example</p>
              <p className="text-slate-200">{example}</p>
            </div>
          </div>

          {/* What important buttons do */}
          <div className="rounded-lg border border-slate-800 bg-[#060913] p-3.5 space-y-2">
            <p className="font-semibold text-white flex items-center gap-1.5">
              <MousePointerClick className="h-3.5 w-3.5 text-violet-400 shrink-0" aria-hidden="true" />
              <span>What happens when you click each button?</span>
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {buttonGuides.map((bg, idx) => (
                <div key={idx} className="rounded border border-slate-800/80 bg-[#0B1120] p-2.5">
                  <span className="font-semibold text-blue-300 block">{bg.button}</span>
                  <span className="text-slate-400">{bg.effect}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
