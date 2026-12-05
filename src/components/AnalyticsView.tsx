import { Download } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CATEGORY_LABELS } from '../i18n/translations';
import type { AnalyticsSummary } from '../types';
import { BeginnerGuideCard } from './BeginnerGuideCard';

interface AnalyticsViewProps {
  analytics: AnalyticsSummary | null;
}

const CHART_COLORS = ['#3B82F6', '#8B5CF6', '#10B981', '#F59E0B', '#EF4444', '#06B6D4', '#6366F1', '#EC4899'];

export function AnalyticsView({ analytics }: AnalyticsViewProps) {
  if (!analytics) {
    return (
      <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-12 text-center text-sm text-slate-400">
        Loading database analytics...
      </div>
    );
  }

  const categoryChartData = analytics.tasksByCategory.map((item) => ({
    name: CATEGORY_LABELS[item.category] || item.category,
    count: item.count,
  }));

  const validationPieData = analytics.validationBreakdown.map((item) => ({
    name: item.status.toUpperCase(),
    value: item.count,
  }));

  const trendData = analytics.accuracyTrend.map((run, idx) => ({
    label: `#${idx + 1} ${run.isDemo ? '(Demo)' : '(Live)'}`,
    accuracy: run.accuracy,
    model: run.model,
    name: run.name,
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">Visual Analytics &amp; Reports</h2>
          <p className="mt-1 text-sm text-slate-400">
            Real-time charts computed exclusively from stored SQLite task, validation, and benchmark records.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <a
            href="/api/analytics/report?format=json"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0B1120] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5" /> Report JSON
          </a>
          <a
            href="/api/analytics/report?format=csv"
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-500"
          >
            <Download className="h-3.5 w-3.5" /> Report CSV
          </a>
        </div>
      </div>

      <BeginnerGuideCard
        featureName="Analytics"
        whatIsIt="This section displays live charts made from all the tasks, verification checks, and benchmark tests stored in your database."
        whyUseful="Charts make it easy for anyone—students, teachers, or managers—to spot trends and see if AI accuracy is improving over time."
        steps={[
          'Look at the Bar Chart to see how many quiz tasks you have in each category.',
          'Check the Pie Chart to verify that tasks passed validation (Green = Verified).',
          'Scroll to the Line Chart and Model Comparison Table to compare accuracy and speed across runs.',
          'Click Report JSON or Report CSV at the top right to download these analytics.',
        ]}
        example="A teacher opens Analytics after a class workshop and checks the Line Chart to show students how accuracy jumped from 65% to 90% after fixing blurry photos."
        buttonGuides={[
          { button: 'Report JSON', effect: 'Downloads the raw analytics numbers in JSON format for developers.' },
          { button: 'Report CSV', effect: 'Downloads a spreadsheet file you can open in Excel or Google Sheets.' },
        ]}
      />

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-xl border border-slate-800 bg-[#0B1120] p-6">
          <h3 className="font-display text-base font-semibold text-white mb-4">Task Corpus Distribution by Category</h3>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={categoryChartData} margin={{ top: 8, right: 16, left: -12, bottom: 32 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                <XAxis
                  dataKey="name"
                  tick={{ fill: '#94A3B8', fontSize: 10 }}
                  interval={0}
                  angle={-20}
                  textAnchor="end"
                />
                <YAxis tick={{ fill: '#94A3B8', fontSize: 11 }} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#060913',
                    borderColor: '#334155',
                    fontSize: '12px',
                    color: '#F8FAFC',
                  }}
                />
                <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                  {categoryChartData.map((_, idx) => (
                    <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-xl border border-slate-800 bg-[#0B1120] p-6">
          <h3 className="font-display text-base font-semibold text-white mb-4">Validation Integrity Breakdown</h3>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={validationPieData}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={56}
                  outerRadius={92}
                  paddingAngle={3}
                  label={({ name, value }) => `${name}: ${value}`}
                >
                  {validationPieData.map((entry, idx) => (
                    <Cell
                      key={idx}
                      fill={
                        entry.name === 'VERIFIED'
                          ? '#10B981'
                          : entry.name === 'AMBIGUOUS'
                            ? '#F59E0B'
                            : '#EF4444'
                      }
                    />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#060913',
                    borderColor: '#334155',
                    fontSize: '12px',
                    color: '#F8FAFC',
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Benchmark Accuracy Trend */}
        <div className="lg:col-span-7 rounded-xl border border-slate-800 bg-[#0B1120] p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display text-base font-semibold text-white">Evaluation Accuracy Trend</h3>
            <span className="text-xs text-slate-400">
              {analytics.counts.measuredBenchmarks} live ·{' '}
              {analytics.counts.benchmarks - analytics.counts.measuredBenchmarks} demo
            </span>
          </div>

          {trendData.length === 0 ? (
            <div className="h-64 flex items-center justify-center rounded-lg border border-dashed border-slate-800 text-xs text-slate-400">
              Execute a benchmark run in Benchmark Lab to populate real accuracy telemetry.
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trendData} margin={{ top: 10, right: 16, left: -10, bottom: 10 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                  <XAxis dataKey="label" tick={{ fill: '#94A3B8', fontSize: 11 }} />
                  <YAxis domain={[0, 100]} tick={{ fill: '#94A3B8', fontSize: 11 }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#060913',
                      borderColor: '#334155',
                      fontSize: '12px',
                      color: '#F8FAFC',
                    }}
                  />
                  <Line type="monotone" dataKey="accuracy" stroke="#3B82F6" strokeWidth={2.5} dot={{ r: 4 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Model Comparison & Error Distribution */}
        <div className="lg:col-span-5 rounded-xl border border-slate-800 bg-[#0B1120] p-6 space-y-5">
          <div>
            <h3 className="font-display text-base font-semibold text-white mb-3">Model Comparison Table</h3>
            {analytics.modelComparison.length === 0 ? (
              <p className="text-xs text-slate-400">No recorded model evaluations yet.</p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="pb-2 font-medium">Model</th>
                    <th className="pb-2 font-medium text-right">Runs</th>
                    <th className="pb-2 font-medium text-right">Accuracy</th>
                    <th className="pb-2 font-medium text-right">Latency</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {analytics.modelComparison.map((m, idx) => (
                    <tr key={idx}>
                      <td className="py-2 pr-2 font-mono text-slate-200">
                        {m.model} {m.isDemo ? '(Demo)' : ''}
                      </td>
                      <td className="py-2 text-right font-mono text-slate-300 tabular-nums">{m.runs}</td>
                      <td className="py-2 text-right font-mono text-emerald-400 tabular-nums">{m.avg_accuracy}%</td>
                      <td className="py-2 text-right font-mono text-slate-400 tabular-nums">{m.avg_latency_ms}ms</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="pt-4 border-t border-slate-800">
            <h4 className="text-xs font-semibold text-slate-300 mb-2">Error Classification Breakdown</h4>
            {analytics.errorDistribution.length === 0 ? (
              <p className="text-xs text-slate-400">Zero failure classifications recorded.</p>
            ) : (
              <div className="space-y-1.5">
                {analytics.errorDistribution.map((err, idx) => (
                  <div key={idx} className="flex items-center justify-between text-xs">
                    <span className="font-mono text-rose-300">{err.errorType}</span>
                    <span className="font-mono text-slate-200 tabular-nums">{err.count}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
