import { useEffect, useMemo, useState } from 'react';
import {
  Save, ArrowRight, Minus, Plus, CheckCircle2, Target
} from 'lucide-react';
import {
  fetchQuarterReachLogs,
  fetchQuarterlyGoals,
  fetchQuarterLogSummary,
  saveQuarterlyGoals
} from '../services/quarterlyApi';
import { buildCoeReachSummary } from '../lib/coeReach';
import { getProcessCardTheme } from './processCardThemes';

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
  onScheduleProcess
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
  const [savedNotice, setSavedNotice] = useState('');
  const [error, setError] = useState('');

  const primaryWorks = useMemo(
    () => workMaster.filter((w) => w.process_type === 'Pri'),
    [workMaster]
  );
  const secondaryWorks = useMemo(
    () => workMaster.filter((w) => w.process_type !== 'Pri' && w.process_id !== 'LEAVE'),
    [workMaster]
  );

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
      setSavedNotice('');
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
  const canSchedulePlan = isAdmin && planLocked && !editingSavedPlan;

  const setCount = (processId, val) => {
    if (!canEditTargets) return;
    const num = Math.max(0, parseInt(val, 10) || 0);
    setTargets((prev) => ({ ...prev, [processId]: num }));
    setSavedNotice('');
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
    setSavedNotice('');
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
      setSavedNotice(`${quarter} ${year} plan saved. Admins can edit targets; other users can view only.`);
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
    const pct = goal > 0 ? Math.min(100, Math.round((actual / goal) * 100)) : 0;
    const Card = canSchedulePlan ? 'button' : 'div';
    const theme = getProcessCardTheme(w.process_id);

    return (
      <Card
        type={canSchedulePlan ? 'button' : undefined}
        key={w.process_id}
        onClick={canSchedulePlan ? () => onScheduleProcess?.(w, goal, quarter, year) : undefined}
        aria-label={canSchedulePlan ? `Select ${goal} dates for ${w.process_name}` : undefined}
        title={canSchedulePlan ? `Select ${goal} dates for ${w.process_name}` : undefined}
        className={canSchedulePlan
          ? `h-full min-h-[132px] w-full cursor-pointer rounded-2xl border p-3 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 ${theme.card}`
          : `w-full rounded-2xl border p-3.5 text-left transition ${
            goal > 0 ? 'border-slate-200 bg-white shadow-sm' : 'border-slate-100 bg-slate-50/70'
          }`}
      >
        {!canEditTargets ? (
          <div className="flex h-full min-w-0 flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className={`rounded-lg px-2 py-1 font-mono-tech text-sm font-bold ${theme.goal}`}>
                {goal}
              </span>
            </div>
            <div className="min-h-8 text-xs font-semibold leading-4 text-zinc-900 line-clamp-2">
              {w.process_name}
            </div>
            <div className="mt-auto">
              <div className="mb-1.5 flex items-center justify-between gap-1 text-[10px] font-medium text-zinc-700">
                <span>Plan <b className="text-blue-800">{planned}</b></span>
                <span>Done <b className="text-emerald-800">{actual}</b></span>
                <span>{pct}%</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-white/80">
                <div className={`h-full rounded-full ${theme.progress}`} style={{ width: `${pct}%` }} />
              </div>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <span className="truncate text-xs font-semibold text-zinc-900">{w.process_name}</span>
              <div className="mt-1 flex flex-wrap items-center gap-x-2.5 text-[10px] text-zinc-600">
                <span>Plan <b className="text-blue-700">{planned}</b></span>
                <span>Done <b className="text-emerald-700">{actual}</b></span>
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
                className="w-16 rounded-xl border border-slate-200 bg-slate-50 py-2 text-center text-sm font-bold text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none"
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
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-teal-50 text-teal-700">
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
        <section className="rounded-2xl border border-sky-200 bg-gradient-to-br from-sky-50 to-white p-4 sm:p-5" aria-labelledby="quarter-plan-confirm-title">
          <h3 id="quarter-plan-confirm-title" className="text-sm font-bold text-blue-950">
            Review quarterly plan before saving
          </h3>
          <p className="mt-1 text-xs text-blue-900">
            Saving locks targets for regular users. An admin can reopen the plan to edit it later.
          </p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {workMaster
              .filter((work) => Number(targets[work.process_id] || 0) > 0)
              .map((work) => (
                <div
                  key={work.process_id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-blue-200 bg-white px-3 py-2 text-xs"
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
              <p className="text-xs text-blue-900">No process targets have been entered.</p>
            )}
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs font-bold text-blue-950">Total quarterly goal: {stats.totalGoal}</p>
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
              ? workMaster.filter((work) => Number(targets[work.process_id] || 0) > 0)
              : primaryWorks
            ).map(renderProcessRow)}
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
        {savedNotice && planLocked && (
          <div className="inline-flex items-center gap-1.5 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2" role="status" aria-live="polite">
            <CheckCircle2 className="w-4 h-4" />
            {savedNotice}
          </div>
        )}

        {/* Sticky Footer Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          {canSchedulePlan && (
            <button
              type="button"
              onClick={() => {
                setEditingSavedPlan(true);
                setSavedNotice('');
                setError('');
              }}
              disabled={saving || loading}
              className="inline-flex items-center gap-2 rounded-full border border-slate-300 bg-white px-4 py-2.5 font-mono-tech text-xs font-bold uppercase tracking-[0.1em] text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              Edit Quarterly Plan
            </button>
          )}
          {canEditTargets && !showSaveConfirmation && (
            <button
              type="button"
              onClick={() => {
                setError('');
                setSavedNotice('');
                setShowSaveConfirmation(true);
              }}
              disabled={saving || loading}
              className="inline-flex items-center gap-2 rounded-full bg-[#111111] hover:bg-black text-white px-5 py-2.5 font-mono-tech text-xs font-bold tracking-[0.12em] uppercase disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'SAVING...' : planLocked ? 'UPDATE QUARTERLY PLAN' : 'SAVE QUARTERLY PLAN'}
            </button>
          )}

          <button
            type="button"
            onClick={onProceedToCalendar}
            className="inline-flex items-center gap-1.5 rounded-full border border-zinc-300 bg-white hover:bg-zinc-50 text-zinc-900 px-4 py-2.5 font-mono-tech text-xs font-bold tracking-[0.1em] uppercase"
          >
            GO TO CALENDAR
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {planLocked && !loading && (
        <section
          className="rounded-3xl border border-emerald-200 bg-white p-4 shadow-sm sm:p-5"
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
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold text-emerald-800">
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
                <div className="rounded-2xl border border-sky-200 bg-sky-50 p-3">
                  <h4 className="text-xs font-bold text-sky-950">GP Reach</h4>
                  <div className="mt-2 space-y-2.5">
                    <div>
                      <div className="flex items-center justify-between text-[11px] text-sky-900">
                        <span>Planned</span>
                        <b>{coeReach.gpPlannedPercent}% · {coeReach.gpPlanned}/{coeReach.gpTotal}</b>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white">
                        <div
                          className="h-full rounded-full bg-blue-500"
                          style={{ width: `${coeReach.gpPlannedPercent}%` }}
                        />
                      </div>
                    </div>
                    <div>
                      <div className="flex items-center justify-between text-[11px] text-sky-900">
                        <span>Actual</span>
                        <b>{coeReach.gpPercent}% · {coeReach.gpReached}/{coeReach.gpTotal}</b>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white">
                        <div
                          className="h-full rounded-full bg-emerald-500"
                          style={{ width: `${coeReach.gpPercent}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </div>
                <div className="rounded-2xl border border-violet-200 bg-violet-50 p-3">
                  <h4 className="text-xs font-bold text-violet-950">School Reach</h4>
                  <div className="mt-2 space-y-2.5">
                    <div>
                      <div className="flex items-center justify-between text-[11px] text-violet-900">
                        <span>Planned</span>
                        <b>{coeReach.schoolPlannedPercent}% · {coeReach.schoolPlanned}/{coeReach.schoolTotal}</b>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white">
                        <div
                          className="h-full rounded-full bg-blue-500"
                          style={{ width: `${coeReach.schoolPlannedPercent}%` }}
                        />
                      </div>
                    </div>
                    <div>
                      <div className="flex items-center justify-between text-[11px] text-violet-900">
                        <span>Actual</span>
                        <b>{coeReach.schoolPercent}% · {coeReach.schoolReached}/{coeReach.schoolTotal}</b>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white">
                        <div
                          className="h-full rounded-full bg-emerald-500"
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
                      <li className="rounded-lg bg-emerald-50 px-2.5 py-1.5 text-emerald-800">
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
                      <li className="rounded-lg bg-emerald-50 px-2.5 py-1.5 text-emerald-800">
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
              <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-600" />
              <div>
                <h2 id="saved-quarter-plan-title" className="text-lg font-bold text-slate-900">
                  Quarterly Plan Saved
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  {quarter} {year} is saved and locked. Review your targets below.
                </p>
              </div>
            </div>

            <div className="mt-4 space-y-2">
              {workMaster
                .filter((work) => work.process_id !== 'LEAVE' && Number(targets[work.process_id] || 0) > 0)
                .map((work) => (
                  <div
                    key={work.process_id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm"
                  >
                    <span className="min-w-0 truncate font-medium text-slate-800">
                      {work.process_name}
                    </span>
                    <span className="shrink-0 rounded-lg bg-emerald-100 px-2 py-1 font-bold text-emerald-800">
                      {targets[work.process_id]}
                    </span>
                  </div>
                ))}
              {stats.activeProcesses === 0 && (
                <p className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-sm text-slate-600">
                  No process targets were added.
                </p>
              )}
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
              <p className="text-sm font-bold text-slate-800">Total quarterly goal: {stats.totalGoal}</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowSavedPreview(false)}
                  className="rounded-full border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-100"
                >
                  Done
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowSavedPreview(false);
                    onProceedToCalendar?.();
                  }}
                  className="rounded-full bg-emerald-700 px-4 py-2 text-xs font-bold text-white transition hover:bg-emerald-800"
                >
                  Open Calendar
                </button>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}