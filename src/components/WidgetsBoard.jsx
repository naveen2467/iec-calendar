import { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, Check, Download, Plus, SlidersHorizontal } from 'lucide-react';
import { fetchQuarterlyGoals, fetchQuarterLogSummary } from '../services/quarterlyApi';
import CalendarView from './CalendarView';
import GoogleCalendarSyncCard from './GoogleCalendarSyncCard';

const MONTHS_SHORT = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const DEFAULT_VISIBLE_WIDGETS = {
  today: true,
  quarter: true,
  month: true,
  leave: true,
  calendar: true,
  sync: true
};
const WIDGET_OPTIONS = [
  { key: 'today', label: 'Today', description: 'Today’s planned and completed work.' },
  { key: 'quarter', label: 'Quarter progress', description: 'Goals, plan count and implementation progress.' },
  { key: 'month', label: 'Monthly plan', description: 'Monthly planned-work summary and quick link.' },
  { key: 'leave', label: 'Leave balance', description: 'Available leave days and leave application link.' },
  { key: 'calendar', label: 'Monthly calendar', description: 'Calendar with daily plan and implementation details.' },
  { key: 'sync', label: 'Google Calendar sync', description: 'Connection status and calendar sync controls.' }
];

function getPlanDetailsSummary(details) {
  const match = String(details || '').match(
    /^Unit: .+? — ([^\r\n]*)(?:\r?\nWork Plan Details: ([\s\S]*))?$/
  );
  return match
    ? [match[1], match[2]].filter(Boolean).join(' · ')
    : details;
}

export default function WidgetsBoard({
  user,
  year,
  monthIndex,
  logs = [],
  holidays = [],
  myLeaves = [],
  canInstall = false,
  isInstalled = false,
  installError = '',
  onInstall,
  onSwitchTab,
  onOpenDate,
  onLogDailyWork = onOpenDate,
  onChangeMonth
}) {
  const quarterId = ['Q1', 'Q2', 'Q3', 'Q4'][Math.floor(monthIndex / 3)] || 'Q1';
  const [qTotals, setQTotals] = useState({ goal: 0, plan: 0, impl: 0 });
  const widgetStorageKey = `iec_widgets_home_v1_${user?.email?.toLowerCase() || 'guest'}`;
  const [showWidgetManager, setShowWidgetManager] = useState(false);
  const [visibleWidgets, setVisibleWidgets] = useState(() => {
    try {
      const savedWidgets = JSON.parse(
        localStorage.getItem(widgetStorageKey) ||
        localStorage.getItem('iec_widgets_home_v1') ||
        'null'
      );
      return { ...DEFAULT_VISIBLE_WIDGETS, ...(savedWidgets || {}) };
    } catch {
      return DEFAULT_VISIBLE_WIDGETS;
    }
  });

  const toggleWidget = (key) => {
    setVisibleWidgets((current) => {
      const next = { ...current, [key]: !current[key] };
      localStorage.setItem(widgetStorageKey, JSON.stringify(next));
      return next;
    });
  };
  const visibleWidgetCount = WIDGET_OPTIONS.filter(({ key }) => visibleWidgets[key]).length;

  useEffect(() => {
    if (!user?.email) return;
    Promise.all([
      fetchQuarterlyGoals(user.email, year, quarterId),
      fetchQuarterLogSummary(user.email, year, quarterId)
    ])
      .then(([goals, summary]) => {
        let goal = 0, plan = 0, impl = 0;
        goals.forEach((g) => {
          const t = Number(g.target_count || 0);
          if (t > 0) {
            goal += t;
            plan += summary[g.process_id]?.planned || 0;
            impl += summary[g.process_id]?.actual || 0;
          }
        });
        setQTotals({ goal, plan, impl });
      })
      .catch(console.error);
  }, [user, year, quarterId]);

  const todayStr = useMemo(() => {
    const now = new Date();
    if (now.getFullYear() === year) {
      return `${year}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    }
    return `${year}-${String(monthIndex + 1).padStart(2, '0')}-01`;
  }, [year, monthIndex]);

  const todayLogs = useMemo(() => logs.filter((l) => l.log_date === todayStr), [logs, todayStr]);
  const s1 = todayLogs.find((l) => l.slot === 1);
  const planDetailsSummary = getPlanDetailsSummary(s1?.plan_details);
  const hasActual = todayLogs.some((l) => l.actual_process_id);

  const monthPlanCount = useMemo(
    () => logs.filter((l) => l.plan_process_id && l.plan_process_id !== 'LEAVE').length,
    [logs]
  );

  const leavesLeft = useMemo(() => {
    let used = 0;
    myLeaves
      .filter((l) => l.status === 'Approved' && l.start_date && l.end_date)
      .forEach((l) => {
        const diff =
          Math.round(
            (new Date(`${l.end_date}T00:00:00Z`) - new Date(`${l.start_date}T00:00:00Z`)) / 86400000
          ) + 1;
        used += Math.max(0, diff);
      });
    return Math.max(0, 14 - used);
  }, [myLeaves]);

  const planPct = qTotals.goal > 0 ? Math.min(100, Math.round((qTotals.plan / qTotals.goal) * 100)) : 0;
  const implPct = qTotals.goal > 0 ? Math.min(100, Math.round((qTotals.impl / qTotals.goal) * 100)) : 0;
  const [, mm, dd] = todayStr.split('-');

  return (
    <div className="space-y-4 animate-fade-in">
      <div className="app-panel p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="app-eyebrow">Your workspace</p>
            <h2 className="mt-1 text-xl font-bold tracking-tight text-[#14263A] sm:text-2xl">Home</h2>
            <p className="mt-1 text-xs text-slate-500">A quick view of today, quarterly progress and your month.</p>
          </div>
          <button
            type="button"
            onClick={() => setShowWidgetManager((open) => !open)}
            aria-expanded={showWidgetManager}
            aria-controls="home-widget-manager"
            className="inline-flex min-h-9 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#14263A] transition hover:border-teal-300 hover:bg-teal-50"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Add widgets
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] text-slate-600">
              {visibleWidgetCount}/{WIDGET_OPTIONS.length}
            </span>
          </button>
        </div>
        {showWidgetManager && (
          <section
            id="home-widget-manager"
            aria-label="Manage Home screen widgets"
            className="mt-4 rounded-2xl border border-slate-200 bg-slate-50/80 p-3 sm:p-4"
          >
            <div className="mb-3">
              <h3 className="text-sm font-bold text-slate-900">Customize your Home screen</h3>
              <p className="mt-0.5 text-xs text-slate-600">
                Add or remove each widget independently. Your choices are saved for this profile.
              </p>
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {WIDGET_OPTIONS.map(({ key, label, description }) => {
                const isVisible = visibleWidgets[key];
                return (
                  <div
                    key={key}
                    className="flex min-h-[92px] items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-800">{label}</p>
                      <p className="mt-1 text-[11px] leading-4 text-slate-500">{description}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleWidget(key)}
                      aria-pressed={isVisible}
                      aria-label={isVisible ? `Remove ${label} from screen` : `Add ${label} to screen`}
                      className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-2 text-[10px] font-bold transition ${
                        isVisible
                          ? 'border border-teal-200 bg-teal-50 text-teal-900 hover:bg-teal-100'
                          : 'bg-[#14263A] text-white hover:bg-[#1C344A]'
                      }`}
                    >
                      {isVisible
                        ? <><Check className="h-3 w-3" /> On screen</>
                        : <><Plus className="h-3 w-3" /> Add</>}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}
        {!isInstalled && (
          <div className="mt-4 rounded-2xl border border-sky-100 bg-gradient-to-r from-sky-50 to-white p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-sky-950">Add IEC Calendar to your Home Screen</p>
                <p className="mt-0.5 text-[11px] text-sky-800">
                  Launch the app directly to these widgets.
                </p>
              </div>
              {canInstall && (
                <button
                  type="button"
                  onClick={onInstall}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#14263A] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#1C344A]"
                >
                  <Download className="h-3.5 w-3.5" /> Add to Home
                </button>
              )}
            </div>
            {installError && (
              <p className="mt-2 text-xs text-red-700" role="alert">{installError}</p>
            )}
            {!canInstall && (
              <details className="mt-2 text-[11px] text-sky-950">
                <summary className="cursor-pointer font-semibold">Show install steps</summary>
                <p className="mt-1">
                  Android: open the browser menu and choose Install app or Add to Home screen.
                  iPhone/iPad: in Safari, tap Share, then Add to Home Screen.
                </p>
              </details>
            )}
          </div>
        )}
      </div>

      {visibleWidgets.sync && <GoogleCalendarSyncCard user={user} />}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {visibleWidgetCount === 0 && (
          <div className="app-panel p-5 text-sm text-slate-600 md:col-span-2 lg:col-span-3" role="status">
            No widgets are on your Home screen. Select <strong>Add widgets</strong> above to add one.
          </div>
        )}
        {/* WIDGET 1: TODAY */}
        {visibleWidgets.today && (
        <div className="n-dark-surface n-widget-dark p-4 flex flex-col justify-between min-h-[170px]">
          <div className="flex items-start justify-between">
            <div>
              <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-widest text-teal-100/80">
                <span className="w-2 h-2 rounded-full bg-teal-300 pulse-red" /> TODAY · PLAN
              </span>
              <div className="mt-1.5 text-3xl font-bold leading-none tracking-tight text-white">
                {dd} {MONTHS_SHORT[Number(mm) - 1]}
              </div>
            </div>
            <span
              className={`rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase ${
                hasActual
                  ? 'bg-emerald-500/20 text-emerald-400'
                  : s1?.plan_process_id
                    ? 'bg-amber-400/15 text-amber-200'
                    : 'bg-white/10 text-neutral-300'
              }`}
            >
              {hasActual ? '✓ DONE' : s1?.plan_process_id ? 'PLANNED' : 'OPEN'}
            </span>
          </div>

          <div className="my-4">
            <div className="text-sm font-semibold leading-snug text-white">
              {s1?.actual_process_name || s1?.plan_process_name || 'No activity scheduled for this date'}
            </div>
            {(s1?.actual_details || s1?.plan_details) && (
              <div className="mt-1 line-clamp-2 text-xs text-slate-300">
                {s1.actual_details || planDetailsSummary}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => onLogDailyWork(todayStr)}
            className="min-h-10 w-full rounded-xl bg-white/10 py-2.5 text-xs font-semibold text-white transition hover:bg-teal-500/30 active:scale-[0.99]"
          >
            Log Daily Work →
          </button>
        </div>
        )}

        {/* WIDGET 2: QUARTER GOAL RING */}
        {visibleWidgets.quarter && (
        <button
          type="button"
          onClick={() => onSwitchTab('quarterly')}
          aria-label={`Open ${quarterId} quarterly plan and progress`}
          className="n-widget-card group flex min-h-[170px] w-full flex-col justify-between p-4 text-left"
        >
          <div className="flex items-center justify-between">
            <span className="font-mono-tech text-[11px] font-bold uppercase tracking-widest text-neutral-500">
              {quarterId} GOAL RING
            </span>
            <ArrowUpRight className="w-4 h-4 text-neutral-400 group-hover:text-[#D71921] transition" />
          </div>

          <div className="flex items-center justify-between gap-4 my-3">
            <div className="relative h-24 w-24 shrink-0">
              <svg className="w-24 h-24 -rotate-90" viewBox="0 0 100 100">
              <circle cx="50" cy="50" r="40" fill="none" stroke="#E2E8F0" strokeWidth="10" strokeDasharray="4 4" />
                <circle
                cx="50" cy="50" r="40" fill="none" stroke="#0F766E" strokeWidth="10" strokeLinecap="round"
                  strokeDasharray="251.2" strokeDashoffset={251.2 * (1 - planPct / 100)}
                  className="transition-all duration-700"
                />
                <circle
                  cx="50" cy="50" r="28" fill="none" stroke="#16A34A" strokeWidth="7" strokeLinecap="round"
                  strokeDasharray="175.9" strokeDashoffset={175.9 * (1 - implPct / 100)}
                  className="transition-all duration-700"
                />
              </svg>
              <div className="absolute inset-0 flex items-center justify-center">
                <span className="text-xl font-bold text-[#14263A]">{implPct}%</span>
              </div>
            </div>

            <div className="flex-1 space-y-2 text-xs">
              <div className="flex justify-between"><span className="text-slate-500">GOAL</span><b className="text-slate-800">{qTotals.goal}</b></div>
              <div className="flex justify-between"><span className="text-teal-700">PLAN</span><b className="text-teal-700">{qTotals.plan}</b></div>
              <div className="flex justify-between"><span className="text-emerald-700">IMPL</span><b className="text-emerald-700">{qTotals.impl}</b></div>
            </div>
          </div>

          <div className="text-[10px] font-medium text-slate-500">
            Tap to open Quarterly Plan & Graph
          </div>
        </button>
        )}

        {/* WIDGET 3: 2-TILE STACK (MONTH + LEAVE) */}
        <div className="grid grid-cols-2 gap-4">
          {visibleWidgets.month && (
          <button
            type="button"
            onClick={() => onSwitchTab('calendar')}
            aria-label={`Open ${MONTHS_SHORT[monthIndex]} ${year} monthly plan`}
            className="n-widget-card group flex min-h-[170px] w-full flex-col justify-between p-4 text-left"
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-widest text-slate-500">MONTH</span>
              <span className="h-2.5 w-2.5 rounded-full bg-teal-600 pulse-red" />
            </div>
            <div>
              <div className="text-xs font-semibold uppercase text-slate-500">
                {MONTHS_SHORT[monthIndex]} {year}
              </div>
              <div className="mt-1 text-4xl font-bold tracking-tight text-[#14263A]">{monthPlanCount}</div>
              <div className="mt-1 text-[10px] font-semibold uppercase text-slate-500">Planned</div>
            </div>
            <div className="text-[10px] font-semibold text-teal-700 group-hover:underline">
              Open Monthly Plan →
            </div>
          </button>
          )}

          {visibleWidgets.leave && (
          <button
            type="button"
            onClick={() => onSwitchTab('leaves')}
            aria-label="Open leave applications"
            className="n-dark-surface n-widget-dark group flex min-h-[170px] w-full flex-col justify-between p-4 text-left"
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-widest text-teal-100/80">LEAVE</span>
              <span className="h-2.5 w-2.5 rounded-full bg-teal-300" />
            </div>
            <div>
              <div className="text-5xl font-bold leading-none text-white">{leavesLeft}</div>
              <div className="mt-2 text-[10px] font-medium uppercase text-slate-300">Days remaining</div>
            </div>
            <div className="text-[10px] font-semibold text-teal-100 group-hover:text-white">
              Apply Leave →
            </div>
          </button>
          )}
        </div>

        {visibleWidgets.calendar && (
        <section className="space-y-3 md:col-span-2 lg:col-span-3">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Monthly Calendar</h3>
              <p className="mt-0.5 text-xs text-slate-600">
                View and open planned work from your dashboard.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onSwitchTab('calendar')}
              className="inline-flex items-center gap-1 rounded-full border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              Open Calendar
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <CalendarView
            year={year}
            monthIndex={monthIndex}
            onChangeMonth={onChangeMonth}
            logs={logs}
            holidays={holidays}
            leaves={myLeaves}
            onSelectDate={onOpenDate}
          />
        </section>
        )}
      </div>
    </div>
  );
}