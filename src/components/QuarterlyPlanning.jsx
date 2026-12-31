import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Save, ArrowRight, Minus, Plus, CheckCircle2, Target
} from 'lucide-react';
import {
  fetchQuarterReachLogs,
  fetchQuarterlyGoals,
  fetchQuarterLogSummary,
  saveQuarterlyGoals,
  QUARTER_RANGES
} from '../services/quarterlyApi';
import { buildCoeReachSummary } from '../lib/coeReach';
import { isPrimaryProcessType } from '../lib/processRules';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

function formatScheduledDate(dateKey) {
  const [dateYear, dateMonth, dateDay] = dateKey.split('-').map(Number);
  return {
    label: `${dateDay} ${MONTHS[dateMonth - 1].slice(0, 3)}`,
    fullDate: `${dateDay} ${MONTHS[dateMonth - 1]} ${dateYear}`
  };
}

export default function QuarterlyPlanning({
  user,
  isAdmin = false,
  year,
  quarter,
  workMaster = [],
  locations = [],
  onProceedToCalendar,
  onSavingChange,
  onGoalsSaved,
  onScheduleProcess,
  onStartMonthlyPlan
}) {
  const [targets, setTargets] = useState({}); // { [process_id]: number }
  const [logSummary, setLogSummary] = useState({}); // { [process_id]: { planned, actual } }
  const [reachLogs, setReachLogs] = useState([]);
  const [reachLoading, setReachLoading] = useState(true);
  const [reachError, setReachError] = useState('');
  const [showMoreProcesses, setShowMoreProcesses] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [planLocked, setPlanLocked] = useState(false);
  const [editingSavedPlan, setEditingSavedPlan] = useState(false);
  const [showSaveConfirmation, setShowSaveConfirmation] = useState(false);
  const [showSavedPreview, setShowSavedPreview] = useState(false);
  const [monthlyPlanMonth, setMonthlyPlanMonth] = useState(null);
  const [error, setError] = useState('');
  const reviewSectionRef = useRef(null);

  const quarterRange = QUARTER_RANGES[quarter];
  const quarterMonths = useMemo(() => {
    const start = Number(quarterRange.start.slice(0, 2)) - 1;
    const end = Number(quarterRange.end.slice(0, 2)) - 1;
    return Array.from({ length: end - start + 1 }, (_, index) => start + index);
  }, [quarterRange]);
  const defaultPlanMonth = quarterMonths.includes(new Date().getMonth())
    ? new Date().getMonth()
    : quarterMonths[0];
  const selectedPlanMonth = quarterMonths.includes(monthlyPlanMonth)
    ? monthlyPlanMonth
    : defaultPlanMonth;

  const primaryWorks = useMemo(
    () => workMaster.filter((w) => isPrimaryProcessType(w.process_type)),
    [workMaster]
  );
  const secondaryWorks = useMemo(
    () => workMaster.filter((w) =>
      !isPrimaryProcessType(w.process_type) && w.process_id !== 'LEAVE'
    ),
    [workMaster]
  );

  useEffect(() => {
    if (showSaveConfirmation) {
      reviewSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [showSaveConfirmation]);

  useEffect(() => {
    if (!user?.email) return;
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      setLoading(true);
      setPlanLocked(false);
      setEditingSavedPlan(false);
      setShowSaveConfirmation(false);
      setShowSavedPreview(false);
      setError('');
      setTargets({});
      setLogSummary({});
    });

    Promise.all([
      fetchQuarterlyGoals(user.email, year, quarter),
      fetchQuarterLogSummary(user.email, year, quarter)
    ])
      .then(([goals, summary]) => {
        if (!active) return;
        const map = {};
        goals.forEach((g) => {
          map[g.process_id] = Number(g.target_count || 0);
        });
        setTargets(map);
        setLogSummary(summary);
        setPlanLocked(goals.length > 0);
      })
      .catch((err) => {
        if (active) setError(err.message || 'Unable to load quarterly goals.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [user, year, quarter]);

  useEffect(() => {
    if (!user?.email) return;
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      setReachLoading(true);
      setReachError('');
      setReachLogs([]);
    });

    fetchQuarterReachLogs(user.email, year, quarter)
      .then((logs) => {
        if (active) setReachLogs(logs);
      })
      .catch((err) => {
        if (active) setReachError(err.message || 'Unable to load COE reach data.');
      })
      .finally(() => {
        if (active) setReachLoading(false);
      });

    return () => {
      active = false;
    };
  }, [user, year, quarter]);

  const coeReach = useMemo(
    () => buildCoeReachSummary(locations, reachLogs, user?.district),
    [locations, reachLogs, user?.district]
  );

  const canEditTargets = Boolean(user?.email) &&
    (!planLocked || (isAdmin && editingSavedPlan));
  const canSchedulePlan = planLocked && !editingSavedPlan;

  const scheduledDatesByProcess = useMemo(() => {
    const assignments = {};
    const workById = new Map(workMaster.map((work) => [work.process_id, work]));
    reachLogs.forEach((log) => {
      if (!log.plan_process_id) return;
      const hasUnit = /^Unit:\s*.+?—\s*\S+/m.test(log.plan_details || '') ||
        Boolean(log.plan_block || log.plan_cluster || log.plan_gp || log.plan_school_name);
      if (
        (isPrimaryProcessType(workById.get(log.plan_process_id)?.process_type) && !hasUnit) ||
        !log.log_date
      ) return;
      if (!assignments[log.plan_process_id]) assignments[log.plan_process_id] = new Set();
      assignments[log.plan_process_id].add(log.log_date);
    });
    return assignments;
  }, [reachLogs, workMaster]);

  const scheduleReadyWorks = useMemo(
    () => workMaster.filter((work) =>
      work.process_id !== 'LEAVE' &&
      Number(targets[work.process_id] || 0) > 0
    ),
    [workMaster, targets]
  );
  const requiredScheduleWorks = scheduleReadyWorks.filter((work) =>
    isPrimaryProcessType(work.process_type)
  );
  const pendingPrimaryWorks = primaryWorks.filter((work) =>
    Number(targets[work.process_id] || 0) > 0 &&
    (scheduledDatesByProcess[work.process_id]?.size || 0) <
      Number(targets[work.process_id] || 0)
  );
  const orderedPrimaryWorks = [
    ...pendingPrimaryWorks,
    ...primaryWorks.filter((work) => !pendingPrimaryWorks.includes(work))
  ];
  const orderedScheduleWorks = [
    ...pendingPrimaryWorks,
    ...scheduleReadyWorks.filter((work) => !pendingPrimaryWorks.includes(work))
  ];
  const pendingPrimaryAssignmentCount = pendingPrimaryWorks.reduce(
    (total, work) => total + Math.max(
      0,
      Number(targets[work.process_id] || 0) -
        (scheduledDatesByProcess[work.process_id]?.size || 0)
    ),
    0
  );
  const allPrimaryTargetsScheduled = planLocked &&
    scheduleReadyWorks.length > 0 &&
    requiredScheduleWorks.every((work) =>
      (scheduledDatesByProcess[work.process_id]?.size || 0) >=
        Number(targets[work.process_id] || 0)
    );
  const scheduledAssignmentCount = requiredScheduleWorks.reduce(
    (total, work) => total + Math.min(
      Number(targets[work.process_id] || 0),
      scheduledDatesByProcess[work.process_id]?.size || 0
    ),
    0
  );
  const targetAssignmentCount = requiredScheduleWorks.reduce(
    (total, work) => total + Number(targets[work.process_id] || 0),
    0
  );

  const setCount = (processId, val) => {
    if (!canEditTargets) return;
    const num = Math.max(0, parseInt(val, 10) || 0);
    setTargets((prev) => ({ ...prev, [processId]: num }));
  };

  const stats = useMemo(() => {
    let totalGoal = 0;
    let activeProcesses = 0;

    workMaster.forEach((w) => {
      const t = Number(targets[w.process_id] || 0);
      if (t > 0) {
        totalGoal += t;
        activeProcesses += 1;
      }
    });

    return { totalGoal, activeProcesses };
  }, [workMaster, targets]);

  const confirmSave = async () => {
    if (!user?.email || (planLocked && !isAdmin)) {
      setError('You can create your quarterly plan, but only an admin can edit a saved plan.');
      return;
    }
    setSaving(true);
    onSavingChange?.(true);
    setError('');
    try {
      const payload = workMaster
        .filter((w) => w.process_id !== 'LEAVE')
        .map((w) => ({
          process_id: w.process_id,
          process_name: w.process_name,
          process_type: w.process_type,
          target_count: Number(targets[w.process_id] || 0)
        }));

      await saveQuarterlyGoals(user, year, quarter, payload);
      setPlanLocked(true);
      setEditingSavedPlan(false);
      setShowSaveConfirmation(false);
      setShowSavedPreview(true);
      onGoalsSaved?.(quarter);
    } catch (err) {
      setError(err.message || 'An error occurred while saving.');
    } finally {
      setSaving(false);
      onSavingChange?.(false);
    }
  };

  const renderProcessRow = (w) => {
    const goal = Number(targets[w.process_id] || 0);
    const planned = logSummary[w.process_id]?.planned || 0;
    const actual = logSummary[w.process_id]?.actual || 0;
    const scheduled = scheduledDatesByProcess[w.process_id]?.size || 0;
    const scheduledDates = [...(scheduledDatesByProcess[w.process_id] || [])].sort();
    const pct = goal > 0 ? Math.min(100, Math.round((actual / goal) * 100)) : 0;
    const canScheduleThisProcess = canSchedulePlan && goal > 0 && scheduled < goal;
    const Card = canScheduleThisProcess ? 'button' : 'div';

    return (
      <Card
        type={canScheduleThisProcess ? 'button' : undefined}
        key={w.process_id}
        onClick={canScheduleThisProcess ? () => onScheduleProcess?.(w, goal, quarter, year) : undefined}
        aria-label={canScheduleThisProcess ? `Select dates and units for ${w.process_name}` : undefined}
        title={canScheduleThisProcess ? `Select dates and units for ${w.process_name}` : undefined}
        className={canScheduleThisProcess
          ? 'h-full min-h-[132px] w-full cursor-pointer rounded-2xl border border-slate-300 bg-slate-50 p-3 text-left shadow-sm transition hover:-translate-y-0.5 hover:bg-slate-100 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500'
          : `w-full rounded-2xl border p-3.5 text-left transition ${
            goal > 0 ? 'border-slate-200 bg-white shadow-sm' : 'border-slate-100 bg-slate-50/70'
          }`}
      >
        {!canEditTargets ? (
          <div className="flex h-full min-w-0 flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="rounded-lg bg-slate-100 px-2 py-1 font-mono-tech text-sm font-bold text-slate-800">
                {goal}
              </span>
              {canScheduleThisProcess && (
                <span className="rounded-full bg-slate-800 px-2 py-1 text-[9px] font-bold text-white">
                  {isPrimaryProcessType(w.process_type) ? 'ACTION NEEDED' : 'OPTIONAL'}
                </span>
              )}
            </div>
            <div className="min-h-8 whitespace-normal break-words text-xs font-semibold leading-4 text-zinc-900">
              {w.process_name}
            </div>
            <div className="mt-auto">
              <div className="mb-1.5 flex items-center justify-between gap-1 text-[10px] font-medium text-zinc-700">
                <span>Dates <b className="text-slate-800">{scheduled}/{goal}</b></span>
                <span>Done <b className="text-slate-800">{actual}</b></span>
                <span>{pct}%</span>
              </div>
              {scheduledDates.length > 0 && (
                <div className="mb-2 flex flex-wrap gap-1" aria-label="Scheduled dates">
                  {scheduledDates.map((date) => {
                    const formattedDate = formatScheduledDate(date);
                    return (
                      <time
                        key={date}
                        dateTime={date}
                        title={formattedDate.fullDate}
                        className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[9px] font-semibold text-slate-700"
                      >
                        {formattedDate.label}
                      </time>
                    );
                  })}
                </div>
              )}
              {canScheduleThisProcess && (
                <p className="mb-1.5 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[10px] font-semibold text-slate-800">
                  {isPrimaryProcessType(w.process_type) ? 'Required · date + unit' : 'Optional · date + unit'} · {goal - scheduled} left
                </p>
              )}
              {planned > 0 && (
                <p className="mb-1 text-[9px] text-slate-500">{planned} total planned entries</p>
              )}
              <div className="h-1.5 overflow-hidden rounded-full bg-slate-200">
                <div className="h-full rounded-full bg-slate-600" style={{ width: `${pct}%` }} />
              </div>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <span className="whitespace-normal break-words text-xs font-semibold leading-4 text-zinc-900">
                {w.process_name}
              </span>
              <div className="mt-1 flex flex-wrap items-center gap-x-2.5 text-[10px] text-zinc-600">
                <span>Plan <b className="text-slate-800">{planned}</b></span>
                <span>Done <b className="text-slate-800">{actual}</b></span>
                {goal > 0 && <span>{pct}% complete</span>}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5 self-end sm:self-center">
              <button
                type="button"
                onClick={() => setCount(w.process_id, goal - 1)}
                aria-label={`Decrease ${w.process_name} target`}
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <input
                type="number"
                min="0"
                value={goal}
                onChange={(e) => setCount(w.process_id, e.target.value)}
                aria-label={`${w.process_name} quarterly target`}
                className="w-16 rounded-xl border border-slate-200 bg-slate-50 py-2 text-center text-sm font-bold text-slate-900 focus:border-slate-500 focus:bg-white focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setCount(w.process_id, goal + 1)}
                aria-label={`Increase ${w.process_name} target`}
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </Card>
    );
  };

  return (
    <div className="space-y-4">
      <div className="app-panel flex items-center gap-3 p-4 sm:p-5">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-slate-100 text-slate-700">
          <Target className="h-5 w-5" />
        </span>
        <div>
          <p className="app-eyebrow">Quarterly planning · {year}</p>
          <h2 className="mt-0.5 text-lg font-bold tracking-tight text-slate-900">
            Set your {quarter} targets
          </h2>
        </div>
      </div>
      {showSaveConfirmation && canEditTargets && (
        <section ref={reviewSectionRef} className="scroll-mt-6 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:p-5" aria-labelledby="quarter-plan-confirm-title">
          <h3 id="quarter-plan-confirm-title" className="text-sm font-bold text-slate-900">
            Review quarterly plan before saving
          </h3>
          <p className="mt-1 text-xs text-slate-700">
            Saving locks targets for regular users. An admin can reopen the plan to edit it later.
          </p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {workMaster
              .filter((work) => Number(targets[work.process_id] || 0) > 0)
              .map((work) => (
                <div
                  key={work.process_id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                >
                  <span className="min-w-0 truncate text-zinc-800">
                    {work.process_name}
                  </span>
                  <span className="shrink-0 font-mono-tech font-bold text-zinc-950">
                    {targets[work.process_id]}
                  </span>
                </div>
              ))}
            {stats.activeProcesses === 0 && (
              <p className="text-xs text-slate-700">No process targets have been entered.</p>
            )}
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs font-bold text-slate-900">Total quarterly goal: {stats.totalGoal}</p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowSaveConfirmation(false)}
                disabled={saving}
                className="rounded-full border border-zinc-300 bg-white px-4 py-2 text-xs font-bold text-zinc-800 hover:bg-zinc-100 disabled:opacity-50"
              >
                Back to editing
              </button>
              <button
                type="button"
                onClick={confirmSave}
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-full bg-[#111111] px-4 py-2 text-xs font-bold text-white hover:bg-black disabled:opacity-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {saving ? 'SAVING...' : 'CONFIRM & SAVE'}
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Quarterly process list */}
      <div className="app-panel space-y-4 p-4 sm:p-5">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-800">
            Choose processes
          </h3>
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
            {!canEditTargets
              ? workMaster.filter((work) => Number(targets[work.process_id] || 0) > 0).length
              : primaryWorks.length} processes
          </span>
        </div>

        {loading ? (
          <div className="py-8 text-center text-xs text-zinc-500">Loading quarterly plan...</div>
        ) : (
          <div className={!canEditTargets
            ? 'grid grid-cols-2 gap-2.5 sm:grid-cols-3'
            : 'space-y-2.5'}>
            {(!canEditTargets
              ? orderedScheduleWorks
              : orderedPrimaryWorks
            ).map(renderProcessRow)}
          </div>
        )}
        {!planLocked && stats.activeProcesses > 0 && (
          <p className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-700">
            Save the quarterly targets first. Then schedule each primary process date and reach unit before monthly planning. Secondary process dates are optional.
          </p>
        )}
        {canSchedulePlan && pendingPrimaryAssignmentCount > 0 && (
          <div className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5" role="status">
            <p className="text-xs font-bold text-slate-900">
              Primary process scheduling needed: {pendingPrimaryAssignmentCount} date and unit assignment{pendingPrimaryAssignmentCount === 1 ? '' : 's'} remaining.
            </p>
            <p className="mt-1 text-[11px] text-slate-700">
              Tap a highlighted primary process to select its quarter date and reach unit.
            </p>
          </div>
        )}

        {/* Additional processes */}
        {canEditTargets && secondaryWorks.length > 0 && (
          <div className="pt-3 border-t border-zinc-200">
            <button
              type="button"
              onClick={() => setShowMoreProcesses((prev) => !prev)}
              className="font-mono-tech text-xs font-bold tracking-[0.1em] uppercase text-zinc-600 hover:text-zinc-900"
            >
              {showMoreProcesses ? '− Hide' : '+ Show'} More Processes ({secondaryWorks.length})
            </button>
            {showMoreProcesses && (
              <div className="mt-3 space-y-2.5">{secondaryWorks.map(renderProcessRow)}</div>
            )}
          </div>
        )}

        {error && (
          <div className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
            {error}
          </div>
        )}
        {/* Sticky Footer Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          {canEditTargets && !showSaveConfirmation && (
            <button
              type="button"
              onClick={() => {
                setError('');
                setShowSaveConfirmation(true);
              }}
              disabled={saving || loading}
              className="inline-flex items-center gap-2 rounded-full bg-[#111111] hover:bg-black text-white px-5 py-2.5 font-mono-tech text-xs font-bold tracking-[0.12em] uppercase disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'SAVING...' : planLocked ? 'UPDATE QUARTERLY PLAN' : 'SAVE QUARTERLY PLAN'}
            </button>
          )}

          {!planLocked && (
            <button
              type="button"
              onClick={onProceedToCalendar}
              className="inline-flex items-center gap-1.5 rounded-full border border-zinc-300 bg-white hover:bg-zinc-50 text-zinc-900 px-4 py-2.5 font-mono-tech text-xs font-bold tracking-[0.1em] uppercase"
            >
              GO TO CALENDAR
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        {canSchedulePlan && (
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-bold text-slate-900">Next: create the monthly plan</h4>
                <p className="mt-1 text-xs text-slate-700">
                  {reachLoading
                    ? 'Checking quarterly date and unit assignments...'
                    : requiredScheduleWorks.length === 0
                      ? 'No primary process dates are required. Secondary process dates are optional.'
                      : `${scheduledAssignmentCount} of ${targetAssignmentCount} primary process target dates have a unit assigned.`}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="sr-only" htmlFor="monthly-plan-month">Month to plan</label>
                <select
                  id="monthly-plan-month"
                  value={selectedPlanMonth}
                  onChange={(event) => setMonthlyPlanMonth(Number(event.target.value))}
                  className="min-h-10 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800"
                >
                  {quarterMonths.map((month) => (
                    <option key={month} value={month}>{MONTHS[month]} {year}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => onStartMonthlyPlan?.(year, selectedPlanMonth, true)}
                  disabled={!allPrimaryTargetsScheduled || reachLoading}
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-slate-800 px-4 py-2 text-xs font-bold text-white transition hover:bg-slate-900 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Plan this month
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
            {!allPrimaryTargetsScheduled && !reachLoading && (
              <p className="mt-2 text-[11px] text-slate-700">
                Assign a distinct quarter date and unit for every primary process target before starting the monthly plan. Secondary process dates are optional.
              </p>
            )}
          </div>
        )}
      </div>

      {planLocked && !loading && (
        <section
          className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
          aria-labelledby="coe-reach-title"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 id="coe-reach-title" className="text-sm font-bold text-zinc-900">
                COE Cluster Reach
              </h3>
              <p className="mt-1 text-xs text-zinc-600">
                {quarter} {year} · {user?.district || 'District not assigned'} · Planned vs completed implementation
              </p>
            </div>
            {coeReach.hasDistrict && coeReach.clusterCount > 0 && (
              <span className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-700">
                {coeReach.clusterCount} COE clusters
              </span>
            )}
          </div>

          {reachLoading ? (
            <p className="mt-4 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600" role="status">
              Loading COE reach data...
            </p>
          ) : reachError ? (
            <p className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800" role="alert">
              {reachError}
            </p>
          ) : !coeReach.hasDistrict ? (
            <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              Assign a district to this account to calculate COE reach.
            </p>
          ) : coeReach.clusterCount === 0 ? (
            <p className="mt-4 rounded-xl border border-dashed border-zinc-300 bg-zinc-50 px-3 py-4 text-center text-xs text-zinc-600">
              No COE clusters were found in this district.
            </p>
          ) : (
            <>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
                  <h4 className="text-xs font-bold text-slate-900">GP Reach</h4>
                  <div className="mt-2 space-y-2.5">
                    <div>
                      <div className="flex items-center justify-between text-[11px] text-slate-700">
                        <span>Planned</span>
                        <b>{coeReach.gpPlannedPercent}% · {coeReach.gpPlanned}/{coeReach.gpTotal}</b>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white">
                        <div
                          className="h-full rounded-full bg-slate-500"
                          style={{ width: `${coeReach.gpPlannedPercent}%` }}
                        />
                      </div>
                    </div>
                    <div>
                      <div className="flex items-center justify-between text-[11px] text-slate-700">
                        <span>Actual</span>
                        <b>{coeReach.gpPercent}% · {coeReach.gpReached}/{coeReach.gpTotal}</b>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white">
                        <div
                          className="h-full rounded-full bg-slate-800"
                          style={{ width: `${coeReach.gpPercent}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
                  <h4 className="text-xs font-bold text-slate-900">School Reach</h4>
                  <div className="mt-2 space-y-2.5">
                    <div>
                      <div className="flex items-center justify-between text-[11px] text-slate-700">
                        <span>Planned</span>
                        <b>{coeReach.schoolPlannedPercent}% · {coeReach.schoolPlanned}/{coeReach.schoolTotal}</b>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white">
                        <div
                          className="h-full rounded-full bg-slate-500"
                          style={{ width: `${coeReach.schoolPlannedPercent}%` }}
                        />
                      </div>
                    </div>
                    <div>
                      <div className="flex items-center justify-between text-[11px] text-slate-700">
                        <span>Actual</span>
                        <b>{coeReach.schoolPercent}% · {coeReach.schoolReached}/{coeReach.schoolTotal}</b>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white">
                        <div
                          className="h-full rounded-full bg-slate-800"
                          style={{ width: `${coeReach.schoolPercent}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <section className="rounded-2xl border border-zinc-200 p-3" aria-label="GPs not reached">
                  <h4 className="text-xs font-bold text-zinc-800">
                    GPs Not Reached (Actual) ({coeReach.gpNotReached.length})
                  </h4>
                  <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto text-xs text-zinc-700">
                    {coeReach.gpNotReached.map((gp) => (
                      <li key={gp.key} className="rounded-lg bg-zinc-50 px-2.5 py-1.5">
                        {gp.label}
                      </li>
                    ))}
                    {coeReach.gpNotReached.length === 0 && (
                      <li className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-slate-700">
                        All COE GPs have actual implementation.
                      </li>
                    )}
                  </ul>
                </section>
                <section className="rounded-2xl border border-zinc-200 p-3" aria-label="Schools not reached">
                  <h4 className="text-xs font-bold text-zinc-800">
                    Schools Not Reached (Actual) ({coeReach.schoolNotReached.length})
                  </h4>
                  <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto text-xs text-zinc-700">
                    {coeReach.schoolNotReached.map((school) => (
                      <li key={school.key} className="rounded-lg bg-zinc-50 px-2.5 py-1.5">
                        {school.label}
                      </li>
                    ))}
                    {coeReach.schoolNotReached.length === 0 && (
                      <li className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-slate-700">
                        All COE schools have actual implementation.
                      </li>
                    )}
                  </ul>
                </section>
              </div>
            </>
          )}
        </section>
      )}

      {showSavedPreview && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/55 p-4">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="saved-quarter-plan-title"
            className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
          >
            <div className="flex items-start gap-3">
              <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-slate-700" />
              <div>
                <h2 id="saved-quarter-plan-title" className="text-lg font-bold text-slate-900">
                  Quarterly Plan Saved
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  {quarter} {year} targets are saved. Assign quarter dates and reach units for primary process targets. Secondary process dates are optional.
                </p>
              </div>
            </div>

            <div className="mt-4 space-y-2">
              {orderedScheduleWorks.map((work) => {
                  const goal = Number(targets[work.process_id] || 0);
                  const scheduled = scheduledDatesByProcess[work.process_id]?.size || 0;
                  return (
                  <div
                    key={work.process_id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm"
                  >
                    <span className="min-w-0 flex-1 whitespace-normal break-words font-medium leading-4 text-slate-800">
                      {work.process_name}
                    </span>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="rounded-lg bg-slate-100 px-2 py-1 text-xs font-bold text-slate-700">
                        {scheduled}/{goal} assigned
                      </span>
                      {!isPrimaryProcessType(work.process_type) && (
                        <span className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-600">
                          Optional
                        </span>
                      )}
                      {scheduled < goal && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowSavedPreview(false);
                            onScheduleProcess?.(work, goal, quarter, year);
                          }}
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[10px] font-bold text-slate-800 transition hover:bg-slate-100"
                        >
                          Select dates & units
                        </button>
                      )}
                    </div>
                  </div>
                  );
                })}
              {stats.activeProcesses === 0 && (
                <p className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-sm text-slate-600">
                  No process targets were added.
                </p>
              )}
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
              <div>
                <p className="text-sm font-bold text-slate-800">Total quarterly goal: {stats.totalGoal}</p>
                {!allPrimaryTargetsScheduled && (
                  <p className="mt-1 text-[11px] text-slate-500">
                    Monthly planning unlocks after primary process dates and units are selected. Secondary process dates are optional.
                  </p>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setShowSavedPreview(false)}
                  className="rounded-full border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-100"
                >
                  Done
                </button>
                {allPrimaryTargetsScheduled && (
                  <>
                    <label className="sr-only" htmlFor="saved-monthly-plan-month">Month to plan</label>
                    <select
                      id="saved-monthly-plan-month"
                      value={selectedPlanMonth}
                      onChange={(event) => setMonthlyPlanMonth(Number(event.target.value))}
                      className="min-h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800"
                    >
                      {quarterMonths.map((month) => (
                        <option key={month} value={month}>{MONTHS[month]} {year}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        setShowSavedPreview(false);
                        onStartMonthlyPlan?.(year, selectedPlanMonth, true);
                      }}
                      className="rounded-full bg-slate-800 px-4 py-2 text-xs font-bold text-white transition hover:bg-slate-900"
                    >
                      Start monthly plan
                    </button>
                  </>
                )}
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}