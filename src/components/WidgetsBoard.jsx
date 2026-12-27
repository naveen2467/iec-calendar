import { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { fetchQuarterlyGoals, fetchQuarterLogSummary } from '../services/quarterlyApi';
import CalendarView from './CalendarView';

const MONTHS_SHORT = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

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
  onSwitchTab,
  onOpenDate,
  onChangeMonth
}) {
  const quarterId = ['Q1', 'Q2', 'Q3', 'Q4'][Math.floor(monthIndex / 3)] || 'Q1';
  const [qTotals, setQTotals] = useState({ goal: 0, plan: 0, impl: 0 });
  const [visibleWidgets, setVisibleWidgets] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('iec_widgets_home_v1') || 'null') || {
        today: true,
        quarter: true,
        month: true,
        leave: true,
        calendar: true
      };
    } catch {
      return { today: true, quarter: true, month: true, leave: true, calendar: true };
    }
  });

  const toggleWidget = (key) => {
    setVisibleWidgets((current) => {
      const next = { ...current, [key]: !current[key] };
      localStorage.setItem('iec_widgets_home_v1', JSON.stringify(next));
      return next;
    });
  };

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
      <div>
        <h2 className="font-dot text-lg font-extrabold text-[#111111] tracking-tight">QUICK WIDGETS</h2>
        <div className="mt-2 flex flex-wrap gap-2">
          {[
            ['today', 'Today'],
            ['quarter', 'Quarter'],
            ['month', 'Month'],
            ['leave', 'Leave'],
            ['calendar', 'Calendar']
          ].map(([key, label]) => (
            <label key={key} className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-white px-2.5 py-1 text-[10px] font-semibold text-slate-600">
              <input
                type="checkbox"
                checked={visibleWidgets[key]}
                onChange={() => toggleWidget(key)}
                className="accent-slate-900"
              />
              {label}
            </label>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {/* WIDGET 1: TODAY DARK CARD */}
        {visibleWidgets.today && (
        <div className="n-dark-surface n-widget-dark p-4 flex flex-col justify-between min-h-[170px]">
          <div className="flex items-start justify-between">
            <div>
              <span className="inline-flex items-center gap-1.5 text-[10px] font-mono-tech uppercase tracking-widest text-neutral-400">
                <span className="w-2 h-2 rounded-full bg-[#D71921] pulse-red" /> TODAY // PLAN
              </span>
              <div className="font-dot text-3xl font-extrabold text-white mt-1.5 leading-none">
                {dd} {MONTHS_SHORT[Number(mm) - 1]}
              </div>
            </div>
            <span
              className={`px-2.5 py-1 rounded-full text-[10px] font-mono-tech font-bold uppercase ${
                hasActual
                  ? 'bg-emerald-500/20 text-emerald-400'
                  : s1?.plan_process_id
                    ? 'bg-[#D71921]/25 text-[#FF4D55]'
                    : 'bg-white/10 text-neutral-300'
              }`}
            >
              {hasActual ? '✓ DONE' : s1?.plan_process_id ? 'PLANNED' : 'OPEN'}
            </span>
          </div>

          <div className="my-4">
            <div className="text-sm font-bold text-white leading-snug">
              {s1?.actual_process_name || s1?.plan_process_name || 'No activity scheduled for this date'}
            </div>
            {(s1?.actual_details || s1?.plan_details) && (
              <div className="text-xs text-neutral-400 mt-1 line-clamp-2">
                {s1.actual_details || planDetailsSummary}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => onOpenDate(todayStr)}
            className="w-full py-2.5 rounded-full bg-white hover:bg-[#D71921] text-[#111111] hover:text-white font-mono-tech text-xs font-bold uppercase tracking-wider transition active:scale-95"
          >
            Log Daily Work →
          </button>
        </div>
        )}

        {/* WIDGET 2: QUARTER GOAL RING */}
        {visibleWidgets.quarter && (
        <div
          onClick={() => onSwitchTab('quarterly')}
          className="n-widget-card p-4 flex flex-col justify-between min-h-[170px] cursor-pointer group"
        >
          <div className="flex items-center justify-between">
            <span className="font-mono-tech text-[11px] font-bold uppercase tracking-widest text-neutral-500">
              {quarterId} GOAL RING
            </span>
            <ArrowUpRight className="w-4 h-4 text-neutral-400 group-hover:text-[#D71921] transition" />
          </div>

          <div className="flex items-center justify-between gap-4 my-3">
            <div className="relative w-24 h-24 shrink-0">
              <svg className="w-24 h-24 -rotate-90" viewBox="0 0 100 100">
                <circle cx="50" cy="50" r="40" fill="none" stroke="#EAEAE6" strokeWidth="10" strokeDasharray="4 4" />
                <circle
                  cx="50" cy="50" r="40" fill="none" stroke="#D71921" strokeWidth="10" strokeLinecap="round"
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
                <span className="font-dot text-xl font-extrabold text-[#111111]">{implPct}%</span>
              </div>
            </div>

            <div className="flex-1 space-y-2 font-mono-tech text-xs">
              <div className="flex justify-between"><span className="text-neutral-500">GOAL</span><b>{qTotals.goal}</b></div>
              <div className="flex justify-between"><span className="text-[#D71921]">PLAN</span><b className="text-[#D71921]">{qTotals.plan}</b></div>
              <div className="flex justify-between"><span className="text-emerald-600">IMPL</span><b className="text-emerald-600">{qTotals.impl}</b></div>
            </div>
          </div>

          <div className="font-mono-tech text-[10px] uppercase tracking-wider text-neutral-400">
            Tap to open Quarterly Plan & Graph
          </div>
        </div>
        )}

        {/* WIDGET 3: 2-TILE STACK (MONTH + LEAVE) */}
        <div className="grid grid-cols-2 gap-4">
          {visibleWidgets.month && (
          <div
            onClick={() => onSwitchTab('calendar')}
            className="n-widget-card p-4 flex flex-col justify-between min-h-[170px] cursor-pointer group"
          >
            <div className="flex items-center justify-between">
              <span className="font-mono-tech text-[10px] font-bold uppercase tracking-widest text-neutral-500">MONTH</span>
              <span className="w-2.5 h-2.5 rounded-full bg-[#D71921] pulse-red" />
            </div>
            <div>
              <div className="font-mono-tech text-xs font-bold uppercase text-neutral-400">
                {MONTHS_SHORT[monthIndex]} {year}
              </div>
              <div className="font-dot text-4xl font-extrabold text-[#111111] mt-1">{monthPlanCount}</div>
              <div className="font-mono-tech text-[10px] text-neutral-500 uppercase mt-1">Planned</div>
            </div>
            <div className="font-mono-tech text-[10px] font-bold uppercase text-[#D71921] group-hover:underline">
              Open Monthly Plan →
            </div>
          </div>
          )}

          {visibleWidgets.leave && (
          <div
            onClick={() => onSwitchTab('leaves')}
            className="n-dark-surface n-widget-dark p-4 flex flex-col justify-between min-h-[170px] cursor-pointer group"
          >
            <div className="flex items-center justify-between">
              <span className="font-mono-tech text-[10px] font-bold uppercase tracking-widest text-neutral-400">LEAVE</span>
              <span className="w-2.5 h-2.5 rounded-full bg-[#D71921]" />
            </div>
            <div>
              <div className="font-dot text-5xl font-extrabold text-white leading-none">{leavesLeft}</div>
              <div className="font-mono-tech text-[10px] text-neutral-400 uppercase mt-2">Remaining</div>
            </div>
            <div className="font-mono-tech text-[10px] font-bold uppercase text-neutral-300 group-hover:text-white">
              Apply Leave →
            </div>
          </div>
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