import { useEffect, useMemo, useRef, useState } from 'react';
import Chart from 'chart.js/auto';
import { AlertCircle, BarChart2, ChevronUp, RefreshCw } from 'lucide-react';
import { getProcessCardTheme } from './processCardThemes';
import {
  fetchQuarterlyGoals,
  fetchQuarterLogSummary
} from '../services/quarterlyApi';

const QUARTERS_META = [
  { id: 'Q1', number: '01', range: 'JAN – MAR' },
  { id: 'Q2', number: '02', range: 'APR – JUN' },
  { id: 'Q3', number: '03', range: 'JUL – SEP' },
  { id: 'Q4', number: '04', range: 'OCT – DEC' }
];

const barValueLabelPlugin = {
  id: 'barValueLabel',
  afterDatasetsDraw(chart) {
    const { ctx } = chart;
    ctx.save();
    ctx.font = '600 10px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    chart.data.datasets.forEach((ds, dsIdx) => {
      const meta = chart.getDatasetMeta(dsIdx);
      if (meta.hidden) return;
      meta.data.forEach((bar, i) => {
        const val = ds.data[i];
        if (typeof val !== 'number') return;
        const colors = { Goal: '#334155', Plan: '#1D4ED8', Implementation: '#047857' };
        ctx.fillStyle = colors[ds.label] || '#64748B';
        ctx.fillText(String(val), bar.x + (val === 0 ? 8 : 6), bar.y);
      });
    });
    ctx.restore();
  }
};

const CHART_COLORS = {
  goal: { main: '#94A3B8', hover: '#64748B', label: '#334155' },
  plan: { main: '#3B82F6', hover: '#2563EB', label: '#1D4ED8' },
  implementation: { main: '#10B981', hover: '#059669', label: '#047857' }
};

export default function QuarterGoalGraph({
  user,
  year,
  monthIndex,
  quarter,
  refreshKey = 0
}) {
  const qMeta = quarter
    ? QUARTERS_META.find((item) => item.id === quarter) || QUARTERS_META[0]
    : QUARTERS_META[Math.floor(monthIndex / 3)] || QUARTERS_META[0];
  const [goals, setGoals] = useState([]);
  const [summary, setSummary] = useState({});
  const [collapsed, setCollapsed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [summaryWarning, setSummaryWarning] = useState('');
  const [retryKey, setRetryKey] = useState(0);

  const canvasRef = useRef(null);
  const chartRef = useRef(null);

  useEffect(() => {
    if (!user?.email) return;
    let mounted = true;
    queueMicrotask(() => {
      if (!mounted) return;
      setLoading(true);
      setError('');
      setSummaryWarning('');
      setGoals([]);
      setSummary({});
    });

    Promise.allSettled([
      fetchQuarterlyGoals(user.email, year, qMeta.id),
      fetchQuarterLogSummary(user.email, year, qMeta.id)
    ])
      .then(([goalsResult, summaryResult]) => {
        if (!mounted) return;
        if (goalsResult.status === 'rejected') {
          throw goalsResult.reason;
        }

        const gRows = goalsResult.value || [];
        setGoals(gRows.filter((g) => Number(g.target_count) > 0));

        if (summaryResult.status === 'fulfilled') {
          setSummary(summaryResult.value || {});
        } else {
          setSummary({});
          setSummaryWarning('Plan and implementation summary could not be loaded. Targets are still available.');
        }
      })
      .catch((err) => {
        if (!mounted) return;
        setGoals([]);
        setSummary({});
        setError(err?.message || 'Unable to load quarter data.');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [user, year, qMeta.id, refreshKey, retryKey]);

  useEffect(() => {
    const desktopQuery = window.matchMedia('(min-width: 1024px)');
    const resetCollapsedState = (event) => {
      if (event.matches) setCollapsed(false);
    };
    desktopQuery.addEventListener?.('change', resetCollapsedState);
    return () => desktopQuery.removeEventListener?.('change', resetCollapsedState);
  }, []);

  const metrics = useMemo(() => {
    const rows = goals.map((g) => {
      const s = summary[g.process_id] || { planned: 0, actual: 0 };
      const goal = Math.max(0, Number(g.target_count) || 0);
      const plan = Math.max(0, Number(s.planned) || 0);
      const impl = Math.max(0, Number(s.actual) || 0);
      const completion = goal > 0 ? Math.round((impl / goal) * 100) : 0;
      const planCoverage = goal > 0 ? Math.round((plan / goal) * 100) : 0;
      const status = impl >= goal
        ? 'Ahead'
        : completion >= 75
          ? 'On Track'
          : 'Behind';
      return {
        id: g.process_id,
        name: g.process_name,
        goal,
        plan,
        impl,
        completion,
        planCoverage,
        status
      };
    });
    const totalGoal = rows.reduce((a, r) => a + r.goal, 0);
    const totalPlan = rows.reduce((a, r) => a + r.plan, 0);
    const totalImpl = rows.reduce((a, r) => a + r.impl, 0);
    const totalRem = rows.reduce((a, r) => a + Math.max(0, r.goal - r.impl), 0);
    const overallCompletion = totalGoal > 0 ? Math.round((totalImpl / totalGoal) * 100) : 0;
    const overallPlanCoverage = totalGoal > 0 ? Math.round((totalPlan / totalGoal) * 100) : 0;
    return { rows, totalGoal, totalPlan, totalImpl, totalRem, overallCompletion, overallPlanCoverage };
  }, [goals, summary]);

  useEffect(() => {
    if (collapsed || metrics.rows.length === 0 || !canvasRef.current) return;

    const labels = metrics.rows.map((r) => r.id);
    const fullNames = metrics.rows.map((r) => `${r.id} — ${r.name}`);
    const goalData = metrics.rows.map((r) => r.goal);
    const planData = metrics.rows.map((r) => r.plan);
    const implData = metrics.rows.map((r) => r.impl);
    const maxVal = Math.max(3, ...goalData, ...planData, ...implData);

    if (chartRef.current) {
      chartRef.current.destroy();
    }

    chartRef.current = new Chart(canvasRef.current.getContext('2d'), {
      type: 'bar',
      plugins: [barValueLabelPlugin],
      data: {
        labels,
        datasets: [
          {
            label: 'Goal',
            data: goalData,
            backgroundColor: CHART_COLORS.goal.main,
            hoverBackgroundColor: CHART_COLORS.goal.hover,
            borderRadius: 6,
            barPercentage: 0.78,
            categoryPercentage: 0.74
          },
          {
            label: 'Plan',
            data: planData,
            backgroundColor: CHART_COLORS.plan.main,
            hoverBackgroundColor: CHART_COLORS.plan.hover,
            borderRadius: 6,
            barPercentage: 0.78,
            categoryPercentage: 0.74
          },
          {
            label: 'Implementation',
            data: implData,
            backgroundColor: CHART_COLORS.implementation.main,
            hoverBackgroundColor: CHART_COLORS.implementation.hover,
            borderRadius: 6,
            barPercentage: 0.78,
            categoryPercentage: 0.74
          }
        ]
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        layout: { padding: { right: 26 } },
        animation: { duration: 400 },
        interaction: { mode: 'index', axis: 'y', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#FFFFFF',
            borderColor: 'rgba(15,23,42,0.14)',
            borderWidth: 1,
            padding: 10,
            cornerRadius: 12,
            titleColor: '#0F172A',
            bodyColor: '#334155',
            titleFont: { family: 'system-ui, sans-serif', size: 12, weight: '700' },
            bodyFont: { family: 'system-ui, sans-serif', size: 11 },
            callbacks: {
              title: (items) => (items?.length ? fullNames[items[0].dataIndex] : '')
            }
          }
        },
        scales: {
          x: {
            beginAtZero: true,
            suggestedMax: Math.ceil(maxVal * 1.2),
            grid: { color: 'rgba(15,23,42,0.08)' },
            ticks: { precision: 0, color: '#64748B', font: { family: 'system-ui, sans-serif', size: 10 } }
          },
          y: {
            grid: { display: false },
            ticks: { color: '#334155', font: { family: 'system-ui, sans-serif', size: 11, weight: '600' } }
          }
        }
      }
    });

    return () => {
      if (chartRef.current) {
        chartRef.current.destroy();
        chartRef.current = null;
      }
    };
  }, [metrics, collapsed]);

  const chartHeight = Math.max(220, Math.min(400, metrics.rows.length * 36 + 20));

  return (
    <div>
      <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-gradient-to-r from-emerald-50 via-white to-sky-50 px-5 py-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
            <h2 className="truncate text-lg font-bold tracking-tight text-slate-900">
              {qMeta.number} // {qMeta.range}
            </h2>
          </div>
          <p className="mt-1 text-xs font-medium text-slate-600">
            Quarter Goals vs Monthly Plan & Implementation
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          className="rounded-full border border-slate-200 bg-white p-1.5 text-slate-600 transition hover:bg-slate-100 lg:hidden"
          aria-label={collapsed ? 'Expand quarter goal chart' : 'Collapse quarter goal chart'}
          aria-expanded={!collapsed}
          aria-controls="quarter-goal-content"
        >
          <ChevronUp className={`w-4 h-4 transition-transform ${collapsed ? 'rotate-180' : ''}`} />
        </button>
      </div>

      <div className="grid grid-cols-4 divide-x divide-slate-200 border-b border-slate-200 bg-slate-50">
        <div className="min-w-0 px-1.5 py-3 text-center sm:px-3">
          <div className="truncate text-[8px] font-semibold uppercase tracking-wider text-slate-500 sm:text-[9px]">Q-Goal</div>
          <div className="mt-0.5 text-lg font-bold text-slate-900 sm:text-2xl">{loading ? '—' : metrics.totalGoal}</div>
        </div>
        <div className="min-w-0 px-1.5 py-3 text-center sm:px-3">
          <div className="truncate text-[8px] font-semibold uppercase tracking-wider text-slate-500 sm:text-[9px]">Q-Plan</div>
          <div className="mt-0.5 text-lg font-bold text-blue-700 sm:text-2xl">{loading ? '—' : metrics.totalPlan}</div>
        </div>
        <div className="min-w-0 px-1.5 py-3 text-center sm:px-3">
          <div className="truncate text-[8px] font-semibold uppercase tracking-wider text-slate-500 sm:text-[9px]">Q-Impl</div>
          <div className="mt-0.5 text-lg font-bold text-emerald-700 sm:text-2xl">{loading ? '—' : metrics.totalImpl}</div>
        </div>
        <div className="min-w-0 px-1.5 py-3 text-center sm:px-3">
          <div className="truncate text-[8px] font-semibold uppercase tracking-wider text-slate-500 sm:text-[9px]">Left</div>
          <div className="mt-0.5 text-lg font-bold text-amber-700 sm:text-2xl">{loading ? '—' : metrics.totalRem}</div>
        </div>
      </div>

      {!collapsed && (
        <div id="quarter-goal-content" className="p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wide text-slate-700">
              Quarterly Goal Processes
            </span>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-semibold uppercase">
              <span className="flex items-center gap-1.5 text-slate-600">
                <span className="h-2.5 w-2.5 rounded-full bg-slate-400" />Goal
              </span>
              <span className="flex items-center gap-1.5 text-blue-700">
                <span className="h-2.5 w-2.5 rounded-full bg-blue-500" />Plan
              </span>
              <span className="flex items-center gap-1.5 text-emerald-700">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />Impl
              </span>
            </div>
          </div>

          {summaryWarning && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900" role="status">
              <AlertCircle className="h-4 w-4 shrink-0 text-amber-700" />
              <span>{summaryWarning}</span>
            </div>
          )}

          {loading ? (
            <div className="animate-pulse space-y-3 rounded-2xl border border-slate-200 p-4" role="status" aria-live="polite">
              <span className="sr-only">Loading quarter data</span>
              {[0, 1, 2].map((item) => (
                <div key={item} className="h-10 rounded-lg bg-slate-100" />
              ))}
            </div>
          ) : error ? (
            <div className="space-y-3 rounded-2xl border border-red-200 bg-red-50 p-5 text-center" role="alert">
              <AlertCircle className="mx-auto h-7 w-7 text-red-600" />
              <p className="text-sm font-medium text-red-800">{error}</p>
              <button
                type="button"
                onClick={() => setRetryKey((key) => key + 1)}
                className="inline-flex items-center gap-2 rounded-full border border-red-200 bg-white px-4 py-2 text-xs font-bold text-red-700 transition hover:bg-red-100"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Retry
              </button>
            </div>
          ) : metrics.rows.length === 0 ? (
            <div className="space-y-2 rounded-2xl border border-dashed border-slate-300 p-6 text-center">
              <BarChart2 className="mx-auto h-7 w-7 text-slate-400" />
              <p className="text-xs font-medium text-slate-700">
                No targets have been set for this quarter yet.
              </p>
              <p className="text-[11px] text-slate-500">
                Set targets on the right side and save.
              </p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-3">
                <div>
                  <div className="flex items-center justify-between text-[10px] font-semibold uppercase text-slate-600">
                    <span>Overall Progress</span>
                    <span className="text-emerald-700">{metrics.overallCompletion}%</span>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-all"
                      style={{ width: `${Math.min(100, metrics.overallCompletion)}%` }}
                    />
                  </div>
                </div>
                <div>
                  <div className="flex items-center justify-between text-[10px] font-semibold uppercase text-slate-600">
                    <span>Plan Coverage</span>
                    <span className="text-blue-700">{metrics.overallPlanCoverage}%</span>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="h-full rounded-full bg-blue-500 transition-all"
                      style={{ width: `${Math.min(100, metrics.overallPlanCoverage)}%` }}
                    />
                  </div>
                </div>
              </div>

              <section className="space-y-2" aria-labelledby="quarter-process-status-title">
                <div className="flex items-center justify-between gap-2">
                  <h3 id="quarter-process-status-title" className="text-xs font-bold uppercase tracking-wide text-slate-700">
                    Process Status
                  </h3>
                  <span className="text-[10px] font-medium text-slate-500">
                    {metrics.rows.length} processes
                  </span>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {metrics.rows.map((row) => {
                    const theme = getProcessCardTheme(row.id);
                    const statusColor = row.status === 'Ahead'
                      ? 'bg-emerald-100 text-emerald-800'
                      : row.status === 'On Track'
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-slate-200 text-slate-700';

                    return (
                      <div
                        key={row.id}
                        className={`min-h-[84px] rounded-2xl border p-2.5 shadow-sm ${theme.card}`}
                      >
                        <div className="flex items-center gap-2">
                          <span className={`shrink-0 rounded-lg px-2 py-1 font-mono-tech text-xs font-bold ${theme.goal}`}>
                            {row.goal}
                          </span>
                          <p className="min-w-0 flex-1 truncate text-xs font-semibold text-slate-900" title={row.name}>
                            {row.id} — {row.name}
                          </p>
                          <span className={`shrink-0 rounded-full px-2 py-1 text-[9px] font-bold ${statusColor}`}>
                            {row.status} · {row.completion}%
                          </span>
                        </div>
                        <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] font-medium text-slate-700">
                          <span>Plan <b className="text-blue-800">{row.plan}</b></span>
                          <span>Done <b className="text-emerald-800">{row.impl}</b></span>
                          <span>{row.completion}%</span>
                        </div>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/80">
                          <div
                            className={`h-full rounded-full ${theme.progress}`}
                            style={{ width: `${row.completion}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              <div className="relative w-full" style={{ height: `${chartHeight}px` }}>
                <canvas
                  ref={canvasRef}
                  role="img"
                  aria-label={`${qMeta.id} quarter goal, plan, and implementation chart`}
                />
              </div>

              <table className="sr-only">
                <caption>{qMeta.id} quarterly goal progress summary</caption>
                <thead>
                  <tr>
                    <th>Process</th><th>Goal</th><th>Plan</th><th>Implementation</th><th>Completion</th><th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {metrics.rows.map((row) => (
                    <tr key={row.id}>
                      <td>{row.id} — {row.name}</td>
                      <td>{row.goal}</td>
                      <td>{row.plan}</td>
                      <td>{row.impl}</td>
                      <td>{row.completion}%</td>
                      <td>{row.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>
      )}
      </section>
    </div>
  );
}