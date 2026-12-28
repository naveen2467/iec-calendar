import { useCallback, useEffect, useRef, useState } from 'react';
import {
  LayoutGrid,
  Target,
  Calendar,
  BarChart3,
  Briefcase,
  Users,
  RefreshCw,
  LogOut,
  KeyRound,
  Bell
} from 'lucide-react';
import { fetchMetaData, fetchLocations, clearMasterCache } from './services/masterApi';
import { fetchMonthlyLogs, fetchProcessPlanDates } from './services/logsApi';
import { fetchUserLeaves } from './services/leavesApi';
import { QUARTER_RANGES, updateUserPin } from './services/quarterlyApi';
import LoginScreen from './components/LoginScreen';
import WidgetsBoard from './components/WidgetsBoard';
import QuarterGoalGraph from './components/QuarterGoalGraph';
import QuarterlyPlanning from './components/QuarterlyPlanning';
import CalendarView from './components/CalendarView';
import DayEntryModal from './components/DayEntryModal';
import ConsolidationView from './components/ConsolidationView';
import LeaveModule from './components/LeaveModule';
import TeamDashboard from './components/TeamDashboard';
import { disablePushNotifications, enablePushNotifications } from './services/pushNotifications';

const SESSION_KEY = 'iec_wc_session_v1';
const QUARTERS = ['Q1', 'Q2', 'Q3', 'Q4'];
const INITIAL_DATE = new Date();
const INITIAL_MONTH = INITIAL_DATE.getMonth();
const DEFAULT_PLAN_YEAR = 2027;

function toLocalDateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function getDailyEditableDateRange() {
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  return { start: toLocalDateKey(yesterday), end: toLocalDateKey(today) };
}

export default function App() {
  const [meta, setMeta] = useState({ team_members: [], work_master: [], holidays: [] });
  const [locations, setLocations] = useState([]);
  const [loadingMeta, setLoadingMeta] = useState(true);
  const [logs, setLogs] = useState([]);
  const [myLeaves, setMyLeaves] = useState([]);
  const [year, setYear] = useState(DEFAULT_PLAN_YEAR);
  const planningYear = DEFAULT_PLAN_YEAR;
  const [monthIndex, setMonthIndex] = useState(0);
  const [selectedDay, setSelectedDay] = useState(null);
  const [activeTab, setActiveTab] = useState('widgets');
  const [graphRefreshKey, setGraphRefreshKey] = useState(0);
  const [quarterPlanSaving, setQuarterPlanSaving] = useState(false);
  const [graphQuarter, setGraphQuarter] = useState(
    QUARTERS[Math.floor(INITIAL_MONTH / 3)]
  );
  const [quarterPlanSelection, setQuarterPlanSelection] = useState(null);
  const quarterPlanRequestRef = useRef(0);

  const handleQuarterChange = (quarter) => {
    setGraphQuarter(quarter);
    quarterPlanRequestRef.current += 1;
    setQuarterPlanSelection(null);
  };

  const activateTab = (tab) => {
    if (tab === 'calendar' && !quarterPlanSelection) {
      const today = new Date();
      setYear(today.getFullYear());
      setMonthIndex(today.getMonth());
    }
    setActiveTab(tab);
  };

  const [showPinModal, setShowPinModal] = useState(false);
  const [newPin, setNewPin] = useState('');
  const [pinMsg, setPinMsg] = useState('');
  const [dailyReminderEnabled, setDailyReminderEnabled] = useState(
    () => localStorage.getItem('iec_push_reminders_v1') === 'enabled'
  );
  const [reminderError, setReminderError] = useState('');
  const [installPrompt, setInstallPrompt] = useState(null);
  const [isPwaInstalled, setIsPwaInstalled] = useState(
    () => window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true
  );
  const [installError, setInstallError] = useState('');

  const [user, setUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
    } catch {
      return null;
    }
  });

  const isLeadOrAdmin = user?.role === 'admin' || user?.role === 'state_lead';
  const dailyEditableDateRange = getDailyEditableDateRange();

  useEffect(() => {
    const handleInstallPrompt = (event) => {
      event.preventDefault();
      setInstallPrompt(event);
    };
    const handleAppInstalled = () => {
      setIsPwaInstalled(true);
      setInstallPrompt(null);
    };
    window.addEventListener('beforeinstallprompt', handleInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  useEffect(() => {
    let active = true;
    if (!('serviceWorker' in navigator)) return undefined;
    navigator.serviceWorker.getRegistration()
      .then((registration) => registration?.pushManager.getSubscription())
      .then((subscription) => {
        if (!active) return;
        const enabled = Boolean(subscription);
        setDailyReminderEnabled(enabled);
        if (enabled) localStorage.setItem('iec_push_reminders_v1', 'enabled');
        else localStorage.removeItem('iec_push_reminders_v1');
      })
      .catch((error) => {
        console.error('Unable to check push notification subscription:', error);
      });
    return () => {
      active = false;
    };
  }, []);

  const loadMaster = async (forceRefresh = false) => {
    setLoadingMeta(true);
    try {
      const data = await fetchMetaData({ forceRefresh });
      setMeta(data);
    } catch (err) {
      console.error('Master load failed:', err);
    } finally {
      setLoadingMeta(false);
    }
  };

  const loadLogs = useCallback(async () => {
    if (!user?.email) return;
    try {
      const data = await fetchMonthlyLogs(user.email, year, monthIndex);
      setLogs(data);
    } catch (err) {
      console.error('Failed to fetch logs:', err);
    }
  }, [user, year, monthIndex]);

  const loadMyLeaves = useCallback(async () => {
    if (!user?.email) return;
    try {
      const data = await fetchUserLeaves(user.email);
      setMyLeaves(data);
    } catch (err) {
      console.error('Failed to fetch leaves:', err);
    }
  }, [user]);

  const startQuarterProcessPlan = async (process, target, quarter, planYear) => {
    const requestId = quarterPlanRequestRef.current + 1;
    quarterPlanRequestRef.current = requestId;
    const range = QUARTER_RANGES[quarter];
    const startDate = `${planYear}-${range.start}`;
    const endDate = `${planYear}-${range.end}`;

    setSelectedDay(null);
    setYear(planYear);
    setMonthIndex(Number(range.start.slice(0, 2)) - 1);
    setQuarterPlanSelection({
      process,
      target,
      quarter,
      year: planYear,
      dates: [],
      loading: true,
      error: ''
    });
    setActiveTab('calendar');

    try {
      const monthIndex = Number(range.start.slice(0, 2)) - 1;
      const [dates, monthLogs] = await Promise.all([
        fetchProcessPlanDates(user.email, process.process_id, startDate, endDate),
        fetchMonthlyLogs(user.email, planYear, monthIndex)
      ]);
      if (quarterPlanRequestRef.current === requestId) {
        setLogs(monthLogs);
        setGraphRefreshKey((key) => key + 1);
        setQuarterPlanSelection(dates.length >= target ? null : (current) => current && ({
          ...current,
          dates,
          loading: false
        }));
      }
    } catch (err) {
      if (quarterPlanRequestRef.current === requestId) {
        setQuarterPlanSelection((current) => current && ({
          ...current,
          loading: false,
          error: err.message || 'Unable to load calendar data safely.'
        }));
      }
    }
  };

  const handleDailyPlanSaved = async (savedLog) => {
    await loadLogs();
    setGraphRefreshKey((key) => key + 1);
    const currentMonthPrefix = `${year}-${String(monthIndex + 1).padStart(2, '0')}-`;
    if (savedLog?.log_date?.startsWith(currentMonthPrefix)) {
      setLogs((currentLogs) => {
        const updatedLogs = currentLogs.filter((log) =>
          log.log_date !== savedLog.log_date || Number(log.slot) !== Number(savedLog.slot)
        );
        updatedLogs.push(savedLog);
        return updatedLogs.sort((a, b) =>
          a.log_date.localeCompare(b.log_date) || Number(a.slot) - Number(b.slot)
        );
      });
    }

    if (!quarterPlanSelection) return;
    const selection = quarterPlanSelection;

    const range = QUARTER_RANGES[selection.quarter];
    try {
      const dates = await fetchProcessPlanDates(
        user.email,
        selection.process.process_id,
        `${selection.year}-${range.start}`,
        `${selection.year}-${range.end}`
      );
      setQuarterPlanSelection((current) => {
        if (!current ||
          current.process.process_id !== selection.process.process_id ||
          current.quarter !== selection.quarter ||
          current.year !== selection.year) {
          return current;
        }
        return dates.length >= current.target ? null : {
          ...current,
          dates,
          error: ''
        };
      });
    } catch (err) {
      setQuarterPlanSelection((current) => {
        if (!current ||
          current.process.process_id !== selection.process.process_id ||
          current.quarter !== selection.quarter ||
          current.year !== selection.year) {
          return current;
        }
        return {
          ...current,
          error: err.message || 'Unable to refresh scheduled process dates.'
        };
      });
    }
  };

  useEffect(() => {
    loadMaster(false);
  }, []);

  useEffect(() => {
    if (!user) return;
    const stateArg = user.role === 'admin' ? '' : user.state;
    fetchLocations(stateArg).then(setLocations).catch(console.error);
  }, [user]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  useEffect(() => {
    loadMyLeaves();
  }, [loadMyLeaves]);

  const handleLogin = (member) => {
    setUser(member);
    setActiveTab('widgets');
    localStorage.setItem(SESSION_KEY, JSON.stringify(member));
  };

  const handleDailyReminderToggle = async () => {
    setReminderError('');
    try {
      if (!dailyReminderEnabled) {
        await enablePushNotifications();
        setDailyReminderEnabled(true);
        localStorage.setItem('iec_push_reminders_v1', 'enabled');
      } else {
        await disablePushNotifications();
        setDailyReminderEnabled(false);
        localStorage.removeItem('iec_push_reminders_v1');
      }
    } catch (error) {
      setReminderError(error.message || 'Unable to update push notification settings.');
    }
  };

  const handleInstallApp = async () => {
    if (!installPrompt) return;
    setInstallError('');
    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice.outcome === 'accepted') setIsPwaInstalled(true);
      setInstallPrompt(null);
    } catch (error) {
      setInstallError(error.message || 'Unable to install the app.');
    }
  };

  const handleLogout = () => {
    quarterPlanRequestRef.current += 1;
    setQuarterPlanSelection(null);
    setUser(null);
    setLogs([]);
    setMyLeaves([]);
    setActiveTab('widgets');
    localStorage.removeItem(SESSION_KEY);
  };

  const handleForceSync = async () => {
    clearMasterCache();
    await loadMaster(true);
    if (user) {
      const stateArg = user.role === 'admin' ? '' : user.state;
      const locs = await fetchLocations(stateArg, { forceRefresh: true });
      setLocations(locs);
      setGraphRefreshKey((k) => k + 1);
    }
  };

  const handlePinSave = async (e) => {
    e.preventDefault();
    if (newPin.length < 4) return setPinMsg('PIN must be 4–6 digits.');
    try {
      await updateUserPin(user.email, newPin);
      setPinMsg('PIN updated!');
      setNewPin('');
      setTimeout(() => {
        setShowPinModal(false);
        setPinMsg('');
      }, 900);
    } catch (err) {
      setPinMsg(err.message || 'PIN update failed.');
    }
  };

  if (!user) {
    return (
      <LoginScreen
        teamMembers={meta.team_members}
        loadingMeta={loadingMeta}
        onRefreshMeta={() => loadMaster(true)}
        onLogin={handleLogin}
      />
    );
  }

  const navTabs = [
    { id: 'widgets', label: 'Home', icon: LayoutGrid },
    { id: 'quarterly', label: 'Quarterly Plan', icon: Target },
    { id: 'calendar', label: 'Monthly Plan', icon: Calendar },
    { id: 'leaves', label: 'Leaves', icon: Briefcase },
    { id: 'consolidation', label: 'Reports', icon: BarChart3 },
    ...(isLeadOrAdmin ? [{ id: 'team', label: 'Team', icon: Users }] : [])
  ];

  return (
    <div className="min-h-screen pb-[calc(92px+env(safe-area-inset-bottom))] md:pb-10">
      <header className="sticky top-0 z-30 border-b border-slate-200/90 bg-white/90 shadow-[0_4px_18px_rgba(20,38,58,0.04)] backdrop-blur-xl">
        <div className="mx-auto flex h-[68px] max-w-[1480px] items-center justify-between gap-3 px-3 sm:px-5 lg:px-8">
          {/* Brand */}
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-[15px] bg-gradient-to-br from-[#14263A] to-[#0F766E] text-white shadow-md shadow-slate-900/10">
              <span className="h-3.5 w-3.5 rounded-full border-2 border-white/90" />
              <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[#F28A76] ring-2 ring-[#173549]" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-[15px] font-bold leading-none tracking-tight text-[#14263A] sm:text-lg">
                IEC-Work Calendar
              </h1>
              <p className="mt-1 truncate text-[10px] font-medium uppercase tracking-[0.08em] text-slate-500 sm:text-[11px]">
                {user.name} <span className="text-slate-300">/</span> {user.state}
                {user.role === 'admin' && <span className="ml-1.5 text-teal-700">Admin</span>}
              </p>
            </div>
          </div>

          <nav aria-label="Main navigation" className="hidden items-center gap-1 rounded-2xl border border-slate-200 bg-slate-50/80 p-1.5 md:flex">
            {navTabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => activateTab(t.id)}
                aria-current={activeTab === t.id ? 'page' : undefined}
                className={`rounded-xl px-3 py-2 text-[11px] font-semibold transition ${
                  activeTab === t.id
                    ? 'bg-[#14263A] text-white shadow-sm'
                    : 'text-slate-600 hover:bg-white hover:text-[#14263A]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </nav>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={handleDailyReminderToggle}
              title={dailyReminderEnabled ? 'Disable 8 AM / 8 PM push reminders' : 'Enable 8 AM / 8 PM push reminders'}
              aria-label={dailyReminderEnabled ? 'Disable daily push reminders' : 'Enable daily push reminders'}
              className={`flex h-9 w-9 items-center justify-center rounded-xl border transition ${
                dailyReminderEnabled
                ? 'border-amber-200 bg-amber-50 text-amber-700'
                : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-[#14263A]'
              }`}
            >
              <Bell className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setShowPinModal(true);
                setPinMsg('');
              }}
              className="flex h-9 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50"
            >
              <KeyRound className="h-3.5 w-3.5 text-teal-700" />
              <span className="hidden sm:inline">PIN</span>
            </button>
            <button
              type="button"
              onClick={handleForceSync}
              title="Sync Sheet Master"
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:border-slate-300 hover:bg-slate-50"
            >
              <RefreshCw className={`w-4 h-4 ${loadingMeta ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="flex h-9 items-center justify-center gap-1.5 rounded-xl border border-rose-100 bg-rose-50 px-2.5 text-[11px] font-semibold text-rose-700 transition hover:border-rose-200 hover:bg-rose-100"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Exit</span>
            </button>
          </div>
          {reminderError && (
            <p className="absolute right-4 top-16 z-40 max-w-xs rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 shadow-lg" role="alert">
              {reminderError}
            </p>
          )}
        </div>
      </header>

      {/* MAIN CONTENT */}
      <main className="mx-auto max-w-[1480px] px-3 py-5 sm:px-5 sm:py-7 lg:px-8">
        {activeTab === 'quarterly' && (
          <div className="mb-5 flex justify-start">
            <div
              role="group"
              aria-label="Select quarter"
              className="inline-flex items-center gap-1 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-[0_4px_14px_rgba(20,38,58,0.05)]"
            >
              {QUARTERS.map((quarter) => (
                <button
                  key={quarter}
                  type="button"
                  disabled={quarterPlanSaving}
                  aria-pressed={graphQuarter === quarter}
                  onClick={() => handleQuarterChange(quarter)}
                  className={`min-w-12 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                    graphQuarter === quarter
                      ? 'bg-[#0F766E] text-white shadow-sm shadow-teal-900/15'
                      : 'text-slate-600 hover:bg-teal-50 hover:text-teal-800'
                  } disabled:cursor-not-allowed disabled:opacity-50`}
                >
                  {quarter}
                </button>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'widgets' && (
          <WidgetsBoard
            user={user}
            year={year}
            monthIndex={monthIndex}
            logs={logs}
            holidays={meta.holidays}
            myLeaves={myLeaves}
            canInstall={Boolean(installPrompt)}
            isInstalled={isPwaInstalled}
            installError={installError}
            onInstall={handleInstallApp}
            onSwitchTab={activateTab}
            onChangeMonth={(nextYear, nextMonth) => {
              setYear(nextYear);
              setMonthIndex(nextMonth);
            }}
            onOpenDate={(dateStr) => {
              const hol = meta.holidays.find((h) => h.holiday_date === dateStr)?.holiday_name;
              setActiveTab('calendar');
              setSelectedDay({ dateStr, holidayName: hol });
            }}
          />
        )}

        {/* SIDE-BY-SIDE PLANNER: LEFT QUARTER GOALS | RIGHT QUARTERLY PLANNING */}
        {activeTab === 'quarterly' && (
          <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
            <div className="min-w-0 lg:col-span-5">
              <QuarterGoalGraph
                user={user}
                year={planningYear}
                monthIndex={monthIndex}
                quarter={graphQuarter}
                refreshKey={graphRefreshKey}
              />
            </div>
            <div className="min-w-0 lg:col-span-7">
              <QuarterlyPlanning
                user={user}
                isAdmin={user.role === 'admin'}
                year={planningYear}
                quarter={graphQuarter}
                workMaster={meta.work_master}
                locations={locations}
                onSavingChange={setQuarterPlanSaving}
                onGoalsSaved={(quarter) => {
                  setGraphQuarter(quarter);
                  setGraphRefreshKey((key) => key + 1);
                }}
                onScheduleProcess={startQuarterProcessPlan}
                onProceedToCalendar={() => {
                  setGraphRefreshKey((k) => k + 1);
                  activateTab('calendar');
                }}
              />
            </div>
          </div>
        )}

        {activeTab === 'calendar' && (
          <>
            {!quarterPlanSelection && (
              <p className="mb-4 flex items-center gap-2 rounded-2xl border border-sky-100 bg-sky-50/80 px-4 py-3 text-xs font-medium text-sky-900">
                Daily entries can only be added or edited for today and yesterday.
              </p>
            )}
            {quarterPlanSelection && (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-teal-100 bg-gradient-to-r from-teal-50 to-white px-4 py-4 shadow-sm">
                <div>
                  <p className="text-sm font-bold text-emerald-950">
                    Scheduling {quarterPlanSelection.process.process_name}
                    {' '}({quarterPlanSelection.process.process_id})
                  </p>
                  <p className="mt-0.5 text-xs text-emerald-900">
                    {quarterPlanSelection.dates.length >= quarterPlanSelection.target
                      ? 'All target dates are planned. Click a planned date to update its unit or remarks.'
                      : `Click dates in ${quarterPlanSelection.quarter} ${quarterPlanSelection.year}, then select a unit and add remarks.`}
                    {' '}{quarterPlanSelection.dates.length} / {quarterPlanSelection.target} dates planned.
                  </p>
                  {quarterPlanSelection.error && (
                    <p className="mt-1 text-xs font-medium text-red-700" role="alert">
                      {quarterPlanSelection.error}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {quarterPlanSelection.loading && (
                    <span className="text-xs text-emerald-900" role="status">Loading dates...</span>
                  )}
                  {quarterPlanSelection.error && (
                    <button
                      type="button"
                      onClick={() => startQuarterProcessPlan(
                        quarterPlanSelection.process,
                        quarterPlanSelection.target,
                        quarterPlanSelection.quarter,
                        quarterPlanSelection.year
                      )}
                      className="rounded-full border border-red-300 bg-white px-3 py-1.5 text-xs font-bold text-red-800 hover:bg-red-50"
                    >
                      Retry
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      quarterPlanRequestRef.current += 1;
                      setQuarterPlanSelection(null);
                    }}
                    className="rounded-full border border-emerald-300 bg-white px-3 py-1.5 text-xs font-bold text-emerald-950 hover:bg-emerald-100"
                  >
                    Exit scheduling
                  </button>
                </div>
              </div>
            )}
            <CalendarView
              year={year}
              monthIndex={monthIndex}
              onChangeMonth={(y, m) => {
                setYear(y);
                setMonthIndex(m);
              }}
              logs={logs}
              holidays={meta.holidays}
              leaves={myLeaves}
              editableDateRange={!quarterPlanSelection ? dailyEditableDateRange : null}
              selectableRange={quarterPlanSelection ? {
                start: `${quarterPlanSelection.year}-${QUARTER_RANGES[quarterPlanSelection.quarter].start}`,
                end: `${quarterPlanSelection.year}-${QUARTER_RANGES[quarterPlanSelection.quarter].end}`
              } : null}
              onSelectDate={(dateStr, holidayName) => {
                if (!quarterPlanSelection &&
                  (dateStr < dailyEditableDateRange.start || dateStr > dailyEditableDateRange.end)) {
                  return;
                }
                if (quarterPlanSelection) {
                  if (quarterPlanSelection.loading) {
                    setQuarterPlanSelection((current) => ({
                      ...current,
                      error: 'Please wait while scheduled dates are loading.'
                    }));
                    return;
                  }
                  if (quarterPlanSelection.error) return;
                  const inQuarter = dateStr >=
                    `${quarterPlanSelection.year}-${QUARTER_RANGES[quarterPlanSelection.quarter].start}` &&
                    dateStr <=
                    `${quarterPlanSelection.year}-${QUARTER_RANGES[quarterPlanSelection.quarter].end}`;
                  const alreadyPlanned = quarterPlanSelection.dates.includes(dateStr);
                  if (!inQuarter || (!alreadyPlanned &&
                    quarterPlanSelection.dates.length >= quarterPlanSelection.target)) {
                    setQuarterPlanSelection((current) => ({
                      ...current,
                      error: `The ${quarterPlanSelection.target} target dates are already planned. Select an existing process date to update its unit or remarks.`
                    }));
                    return;
                  }
                  setQuarterPlanSelection((current) => ({ ...current, error: '' }));
                }
                setSelectedDay({ dateStr, holidayName });
              }}
            />
          </>
        )}

        {activeTab === 'consolidation' && (
          <ConsolidationView
            user={user}
            year={year}
            monthIndex={monthIndex}
            workMaster={meta.work_master}
          />
        )}

        {activeTab === 'leaves' && (
          <LeaveModule
            user={user}
            myLeaves={myLeaves}
            teamMembers={meta.team_members}
            onLeavesChanged={loadMyLeaves}
          />
        )}

        {activeTab === 'team' && isLeadOrAdmin && (
          <TeamDashboard
            user={user}
            year={year}
            monthIndex={monthIndex}
            quarterYear={planningYear}
            teamMembers={meta.team_members}
            workMaster={meta.work_master}
            locations={locations}
          />
        )}
      </main>

      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-30 grid h-[calc(74px+env(safe-area-inset-bottom))] border-t border-white/10 bg-[#14263A]/95 px-1 pb-[env(safe-area-inset-bottom)] shadow-[0_-10px_30px_rgba(20,38,58,0.14)] backdrop-blur-xl md:hidden"
        style={{ gridTemplateColumns: `repeat(${navTabs.length}, minmax(0, 1fr))` }}
      >
        {navTabs.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => activateTab(t.id)}
              aria-current={active ? 'page' : undefined}
              className={`flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-0.5 text-center text-[9px] font-semibold leading-tight transition ${
                active ? 'text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <span className={`flex h-8 w-10 items-center justify-center rounded-xl transition ${
                active ? 'bg-white/12 text-teal-200' : ''
              }`}>
                <Icon className="h-[18px] w-[18px] shrink-0" />
              </span>
              <span className="max-w-full truncate">{t.label}</span>
            </button>
          );
        })}
      </nav>

      {/* DAILY ENTRY MODAL */}
      {selectedDay && (
        <DayEntryModal
          dateStr={selectedDay.dateStr}
          holidayName={selectedDay.holidayName}
          existingLogs={logs.filter((l) => l.log_date === selectedDay.dateStr)}
          workMaster={meta.work_master}
          locations={locations}
          user={user}
          quarterPlanProcess={quarterPlanSelection?.process}
          onClose={() => setSelectedDay(null)}
          onSaved={handleDailyPlanSaved}
        />
      )}

      {/* CHANGE PIN MODAL */}
      {showPinModal && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handlePinSave}
            className="w-full max-w-sm bg-white rounded-[26px] border border-neutral-300 shadow-2xl p-5 space-y-4 animate-modal-pop"
          >
            <h3 className="font-mono-tech text-xs font-bold tracking-widest uppercase text-[#111111]">
              Change Access PIN
            </h3>
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              value={newPin}
              onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
              placeholder="New 4–6 digit PIN"
              className="n-input font-mono-tech tracking-widest"
              required
            />
            {pinMsg && <p className="text-xs font-medium text-[#D71921]">{pinMsg}</p>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowPinModal(false)}
                className="px-4 py-2 rounded-full border border-neutral-300 font-mono-tech text-xs font-bold uppercase text-neutral-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-full bg-[#111111] hover:bg-[#D71921] text-white font-mono-tech text-xs font-bold uppercase transition"
              >
                Update
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}