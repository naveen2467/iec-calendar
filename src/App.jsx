import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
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
import {
  fetchQuarterReachLogs,
  fetchQuarterlyGoals,
  QUARTER_RANGES,
  updateUserPin
} from './services/quarterlyApi';
import {
  fetchLatestMonthlyPlanDraft,
  fetchMonthlyPlanStatus,
  saveMonthlyPlanStatus
} from './services/monthlyPlanApi';
import {
  getExcludedMonthlyPlanDates,
  getRequiredMonthlyPlanDates
} from './lib/monthlyPlanDates';
import { isPrimaryProcessType } from './lib/processRules';
import LoginScreen from './components/LoginScreen';
import { disablePushNotifications, enablePushNotifications } from './services/pushNotifications';

const WidgetsBoard = lazy(() => import('./components/WidgetsBoard'));
const QuarterGoalGraph = lazy(() => import('./components/QuarterGoalGraph'));
const QuarterlyPlanning = lazy(() => import('./components/QuarterlyPlanning'));
const DayEntryModal = lazy(() => import('./components/DayEntryModal'));
const CalendarView = lazy(() => import('./components/CalendarView'));
const ConsolidationView = lazy(() => import('./components/ConsolidationView'));
const LeaveModule = lazy(() => import('./components/LeaveModule'));
const TeamDashboard = lazy(() => import('./components/TeamDashboard'));

const SESSION_KEY = 'iec_wc_session_v1';
const QUARTERS = ['Q1', 'Q2', 'Q3', 'Q4'];
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];
const INITIAL_DATE = new Date();
const INITIAL_MONTH = INITIAL_DATE.getMonth();
const DEFAULT_PLAN_YEAR = 2027;

function toLocalDateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function getDailyEditableDateRange() {
  const today = new Date();
  const weekStart = new Date(today);
  weekStart.setDate(weekStart.getDate() - 6);
  return { start: toLocalDateKey(weekStart), end: toLocalDateKey(today) };
}

export default function App() {
  const [meta, setMeta] = useState({ team_members: [], work_master: [], holidays: [] });
  const [locations, setLocations] = useState([]);
  const [loadingMeta, setLoadingMeta] = useState(true);
  const [logs, setLogs] = useState([]);
  const [myLeaves, setMyLeaves] = useState([]);
  const [year, setYear] = useState(DEFAULT_PLAN_YEAR);
  const [planningYear, setPlanningYear] = useState(DEFAULT_PLAN_YEAR);
  const [monthIndex, setMonthIndex] = useState(0);
  const [selectedDay, setSelectedDay] = useState(null);
  const [readOnlyDateView, setReadOnlyDateView] = useState(false);
  const [activeTab, setActiveTab] = useState('widgets');
  const [graphRefreshKey, setGraphRefreshKey] = useState(0);
  const [quarterPlanSaving, setQuarterPlanSaving] = useState(false);
  const [graphQuarter, setGraphQuarter] = useState(
    QUARTERS[Math.floor(INITIAL_MONTH / 3)]
  );
  const [quarterPlanSelection, setQuarterPlanSelection] = useState(null);
  const [planningGateNotice, setPlanningGateNotice] = useState('');
  const [monthlyPlanWorkflow, setMonthlyPlanWorkflow] = useState(null);
  const [showMonthlyPlanReview, setShowMonthlyPlanReview] = useState(false);
  const [openingMonthlyPlan, setOpeningMonthlyPlan] = useState(false);
  const [monthlyPlanResumeError, setMonthlyPlanResumeError] = useState('');
  const quarterPlanRequestRef = useRef(0);
  const monthlyPlanStatusCacheRef = useRef(new Map());
  const monthlyPlanStatusRequestsRef = useRef(new Map());

  const handleQuarterChange = (quarter) => {
    setGraphQuarter(quarter);
    quarterPlanRequestRef.current += 1;
    setQuarterPlanSelection(null);
    setMonthlyPlanWorkflow(null);
    setShowMonthlyPlanReview(false);
  };

  const activateTab = (tab) => {
    if (tab !== 'calendar' && monthlyPlanWorkflow) {
      setMonthlyPlanWorkflow(null);
      setShowMonthlyPlanReview(false);
    }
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

  const ensureQuarterPlanReady = async (planYear, planMonthIndex) => {
    const quarter = QUARTERS[Math.floor(planMonthIndex / 3)];
    setPlanningGateNotice('Checking quarterly plan dates and units...');

    try {
      const [goals, logs] = await Promise.all([
        fetchQuarterlyGoals(user.email, planYear, quarter),
        fetchQuarterReachLogs(user.email, planYear, quarter)
      ]);
      const activeGoals = goals.filter((goal) => Number(goal.target_count) > 0);
      if (activeGoals.length === 0) {
        setPlanningGateNotice(
          `Save the ${quarter} ${planYear} quarterly plan and schedule its primary processes before adding daily or monthly plans or implementation.`
        );
        setPlanningYear(planYear);
        setYear(planYear);
        setGraphQuarter(quarter);
        activateTab('quarterly');
        return false;
      }

      const goalTypes = new Map(activeGoals.map((goal) => [
        goal.process_id,
        meta.work_master.find((work) => work.process_id === goal.process_id)?.process_type ??
          goal.process_type
      ]));
      const plannedDatesByProcess = new Map();
      logs.forEach((log) => {
        if (!log.plan_process_id || !log.log_date) return;
        const hasUnit = /^Unit:\\s*.+?—\\s*\\S+/m.test(log.plan_details || '') ||
          Boolean(log.plan_block || log.plan_cluster || log.plan_gp || log.plan_school_name);
        if (isPrimaryProcessType(goalTypes.get(log.plan_process_id)) && !hasUnit) return;
        if (!plannedDatesByProcess.has(log.plan_process_id)) {
          plannedDatesByProcess.set(log.plan_process_id, new Set());
        }
        plannedDatesByProcess.get(log.plan_process_id).add(log.log_date);
      });

      const incompleteGoal = activeGoals.find((goal) =>
        isPrimaryProcessType(goalTypes.get(goal.process_id)) &&
        (plannedDatesByProcess.get(goal.process_id)?.size || 0) <
          Number(goal.target_count)
      );
      if (incompleteGoal) {
        setPlanningGateNotice(
          `Complete the ${quarter} ${planYear} primary process schedule first: assign distinct dates and reach units to all ${Number(incompleteGoal.target_count)} target entries for ${incompleteGoal.process_name}.`
        );
        setPlanningYear(planYear);
        setYear(planYear);
        setGraphQuarter(quarter);
        activateTab('quarterly');
        return false;
      }

      setPlanningGateNotice('');
      return true;
    } catch (error) {
      setPlanningGateNotice(
        `Could not verify the quarterly plan. Please try again. ${error.message || ''}`.trim()
      );
      setPlanningYear(planYear);
      setYear(planYear);
      setGraphQuarter(quarter);
      activateTab('quarterly');
      return false;
    }
  };

  const openDailyWorkDate = async (dateStr, holidayName) => {
    if (dateStr < dailyEditableDateRange.start || dateStr > dailyEditableDateRange.end) return;
    const [dateYear, dateMonth] = dateStr.split('-').map(Number);
    if (!await ensureQuarterPlanReady(dateYear, dateMonth - 1)) return;
    setReadOnlyDateView(false);
    setYear(dateYear);
    setMonthIndex(dateMonth - 1);
    setActiveTab('calendar');
    setSelectedDay({ dateStr, holidayName });
  };

  const openCalendarDate = async (dateStr, holidayName) => {
    const [dateYear, dateMonth] = dateStr.split('-').map(Number);
    try {
      const monthLogs = await fetchMonthlyLogs(user.email, dateYear, dateMonth - 1);
      setLogs(monthLogs);
      const hasPlan = monthLogs.some((log) =>
        log.log_date === dateStr && log.plan_process_id
      );
      if (!hasPlan) {
        await openDailyWorkDate(dateStr, holidayName);
        return;
      }

      setMonthlyPlanWorkflow(null);
      setQuarterPlanSelection(null);
      setReadOnlyDateView(true);
      setMonthlyPlanResumeError('');
      setYear(dateYear);
      setMonthIndex(dateMonth - 1);
      setActiveTab('calendar');
      setSelectedDay({ dateStr, holidayName });
    } catch (error) {
      setMonthlyPlanResumeError(error.message || 'Unable to load the plan for this date.');
      setYear(dateYear);
      setMonthIndex(dateMonth - 1);
      setActiveTab('calendar');
    }
  };

  const startQuarterProcessPlan = async (process, target, quarter, planYear) => {
    const requestId = quarterPlanRequestRef.current + 1;
    quarterPlanRequestRef.current = requestId;
    const range = QUARTER_RANGES[quarter];
    const quarterStartMonth = Number(range.start.slice(0, 2)) - 1;
    const quarterEndMonth = Number(range.end.slice(0, 2)) - 1;
    const currentMonth = new Date().getMonth();
    const initialMonth = currentMonth >= quarterStartMonth && currentMonth <= quarterEndMonth
      ? currentMonth
      : quarterStartMonth;
    const startDate = `${planYear}-${range.start}`;
    const endDate = `${planYear}-${range.end}`;

    setSelectedDay(null);
    setPlanningYear(planYear);
    setYear(planYear);
    setMonthIndex(initialMonth);
    setQuarterPlanSelection({
      process,
      target,
      quarter,
      year: planYear,
      dates: [],
      loading: true,
      error: '',
      primaryTargetsScheduled: false,
      monthlyPlanMonth: initialMonth
    });
    setActiveTab('calendar');

    try {
      const [dates, monthLogs] = await Promise.all([
        fetchProcessPlanDates(
          user.email,
          process.process_id,
          startDate,
          endDate,
          isPrimaryProcessType(process.process_type)
        ),
        fetchMonthlyLogs(user.email, planYear, initialMonth)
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

  const startMonthlyPlanning = async (planYear, planMonthIndex, prerequisiteChecked = false) => {
    if (!prerequisiteChecked &&
      !await ensureQuarterPlanReady(planYear, planMonthIndex)) return;
    quarterPlanRequestRef.current += 1;
    setQuarterPlanSelection(null);
    setSelectedDay(null);
    setReadOnlyDateView(false);
    setPlanningYear(planYear);
    setYear(planYear);
    setMonthIndex(planMonthIndex);
    setActiveTab('calendar');
    setShowMonthlyPlanReview(false);
    setMonthlyPlanWorkflow({
      year: planYear,
      monthIndex: planMonthIndex,
      status: 'draft',
      loading: true,
      error: ''
    });

    try {
      const [monthLogs, status] = await Promise.all([
        fetchMonthlyLogs(user.email, planYear, planMonthIndex),
        getCachedMonthlyPlanStatus(planYear, planMonthIndex)
      ]);
      setLogs(monthLogs);
      setMonthlyPlanWorkflow({
        year: planYear,
        monthIndex: planMonthIndex,
        status: status?.status || 'draft',
        loading: false,
        error: ''
      });
    } catch (err) {
      setMonthlyPlanWorkflow((current) => current && ({
        ...current,
        loading: false,
        error: err.message || 'Unable to load this monthly plan.'
      }));
    }
  };

  const getCachedMonthlyPlanStatus = async (planYear, planMonthIndex) => {
    const key = `${user.email.toLowerCase()}|${planYear}|${planMonthIndex + 1}`;
    if (monthlyPlanStatusCacheRef.current.has(key)) {
      return monthlyPlanStatusCacheRef.current.get(key);
    }
    const pending = monthlyPlanStatusRequestsRef.current.get(key);
    if (pending) return pending;

    const request = fetchMonthlyPlanStatus(user.email, planYear, planMonthIndex)
      .then((status) => {
        monthlyPlanStatusCacheRef.current.set(key, status);
        return status;
      })
      .finally(() => monthlyPlanStatusRequestsRef.current.delete(key));
    monthlyPlanStatusRequestsRef.current.set(key, request);
    return request;
  };

  const cacheMonthlyPlanStatus = (planYear, planMonthIndex, status) => {
    const key = `${user.email.toLowerCase()}|${planYear}|${planMonthIndex + 1}`;
    monthlyPlanStatusCacheRef.current.set(key, status);
  };

  const refreshMonthlyPlanLogs = async () => {
    if (!monthlyPlanWorkflow || !user?.email) return [];
    const monthLogs = await fetchMonthlyLogs(
      user.email,
      monthlyPlanWorkflow.year,
      monthlyPlanWorkflow.monthIndex
    );
    setLogs(monthLogs);
    return monthLogs;
  };

  const handlePreviewMonthlyPlan = async () => {
    if (!monthlyPlanWorkflow) return;
    setMonthlyPlanWorkflow((current) => current && ({ ...current, loading: true, error: '' }));
    try {
      const monthLogs = await refreshMonthlyPlanLogs();
      const requiredDates = getRequiredMonthlyPlanDates(
        monthlyPlanWorkflow.year,
        monthlyPlanWorkflow.monthIndex,
        meta.holidays
      );
      const plannedDates = new Set(monthLogs
        .filter((log) => log.plan_process_id)
        .map((log) => log.log_date));
      const missingDate = requiredDates.find((date) => !plannedDates.has(date));
      if (missingDate) {
        setMonthlyPlanWorkflow((current) => current && ({
          ...current,
          loading: false,
          error: `Add a planned process for every working day. Missing: ${missingDate}.`
        }));
        return;
      }
      setMonthlyPlanWorkflow((current) => current && ({ ...current, loading: false }));
      setShowMonthlyPlanReview(true);
    } catch (err) {
      setMonthlyPlanWorkflow((current) => current && ({
        ...current,
        loading: false,
        error: err.message || 'Unable to preview the monthly plan.'
      }));
    }
  };

  const handleConfirmMonthlyPlan = async () => {
    if (!monthlyPlanWorkflow || !user) return;
    setMonthlyPlanWorkflow((current) => current && ({ ...current, loading: true, error: '' }));
    try {
      const monthLogs = await refreshMonthlyPlanLogs();
      const requiredDates = getRequiredMonthlyPlanDates(
        monthlyPlanWorkflow.year,
        monthlyPlanWorkflow.monthIndex,
        meta.holidays
      );
      const plannedDates = new Set(monthLogs
        .filter((log) => log.plan_process_id)
        .map((log) => log.log_date));
      const missingDate = requiredDates.find((date) => !plannedDates.has(date));
      if (missingDate) {
        setShowMonthlyPlanReview(false);
        setMonthlyPlanWorkflow((current) => current && ({
          ...current,
          loading: false,
          error: `Add a planned process for every working day. Missing: ${missingDate}.`
        }));
        return;
      }
      await saveMonthlyPlanStatus(
        user,
        monthlyPlanWorkflow.year,
        monthlyPlanWorkflow.monthIndex,
        'confirmed'
      );
      cacheMonthlyPlanStatus(
        monthlyPlanWorkflow.year,
        monthlyPlanWorkflow.monthIndex,
        { status: 'confirmed' }
      );
      setMonthlyPlanWorkflow((current) => current && ({
        ...current,
        status: 'confirmed',
        loading: false,
        error: ''
      }));
      setShowMonthlyPlanReview(false);
    } catch (err) {
      setMonthlyPlanWorkflow((current) => current && ({
        ...current,
        loading: false,
        error: err.message || 'Unable to confirm the monthly plan.'
      }));
    }
  };

  const handleReopenMonthlyPlan = async () => {
    if (!monthlyPlanWorkflow || !user?.email || user.role !== 'admin') return;
    setMonthlyPlanWorkflow((current) => current && ({ ...current, loading: true, error: '' }));
    try {
      await saveMonthlyPlanStatus(
        user,
        monthlyPlanWorkflow.year,
        monthlyPlanWorkflow.monthIndex,
        'draft'
      );
      cacheMonthlyPlanStatus(
        monthlyPlanWorkflow.year,
        monthlyPlanWorkflow.monthIndex,
        { status: 'draft' }
      );
      setMonthlyPlanWorkflow((current) => current && ({
        ...current,
        status: 'draft',
        loading: false,
        error: ''
      }));
    } catch (err) {
      setMonthlyPlanWorkflow((current) => current && ({
        ...current,
        loading: false,
        error: err.message || 'Unable to reopen the monthly plan.'
      }));
    }
  };

  const handleDailyPlanSaved = async (savedLog) => {
    const scheduleRequestId = quarterPlanRequestRef.current;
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
        `${selection.year}-${range.end}`,
        isPrimaryProcessType(selection.process.process_type)
      );
      if (quarterPlanRequestRef.current !== scheduleRequestId) return;
      setQuarterPlanSelection((current) => {
        if (!current ||
          current.process.process_id !== selection.process.process_id ||
          current.quarter !== selection.quarter ||
          current.year !== selection.year) {
          return current;
        }
          return {
            ...current,
            dates,
            error: ''
          };
      });

        if (dates.length < selection.target) return;

        const goals = await fetchQuarterlyGoals(
          user.email,
          selection.year,
          selection.quarter
        );
        const activeGoals = goals.filter((goal) => Number(goal.target_count) > 0);
        const primaryGoals = activeGoals.filter((goal) => {
          const goalProcess = meta.work_master.find(
            (work) => work.process_id === goal.process_id
          );
          return isPrimaryProcessType(goalProcess?.process_type ?? goal.process_type);
        });
        const assignments = await Promise.all(primaryGoals.map(async (goal) => {
          const goalProcess = meta.work_master.find(
            (work) => work.process_id === goal.process_id
          );
          return {
            goal,
            dates: await fetchProcessPlanDates(
              user.email,
              goal.process_id,
              `${selection.year}-${range.start}`,
              `${selection.year}-${range.end}`,
              isPrimaryProcessType(goalProcess?.process_type ?? goal.process_type)
            )
          };
        }));
        if (quarterPlanRequestRef.current !== scheduleRequestId) return;
        const nextAssignment = assignments.find(({ goal, dates: plannedDates }) =>
          plannedDates.length < Number(goal.target_count)
        );
        if (nextAssignment) {
          const nextProcess = meta.work_master.find(
            (work) => work.process_id === nextAssignment.goal.process_id
          );
          if (!nextProcess) {
            throw new Error(`Process ${nextAssignment.goal.process_id} is missing from the work list.`);
          }
          await startQuarterProcessPlan(
            nextProcess,
            Number(nextAssignment.goal.target_count),
            selection.quarter,
            selection.year
          );
          return;
        }

        setQuarterPlanSelection((current) => {
          if (!current ||
            current.process.process_id !== selection.process.process_id ||
            current.quarter !== selection.quarter ||
            current.year !== selection.year) {
            return current;
          }
          return { ...current, dates, primaryTargetsScheduled: true, error: '' };
        });
    } catch (err) {
      if (quarterPlanRequestRef.current !== scheduleRequestId) return;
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

  const handleOpenMonthlyPlan = async () => {
    setOpeningMonthlyPlan(true);
    setMonthlyPlanResumeError('');
    try {
      if (monthlyPlanWorkflow) {
        setPlanningGateNotice('');
        setReadOnlyDateView(false);
        setActiveTab('calendar');
        return;
      }

      const draft = await fetchLatestMonthlyPlanDraft(user.email);
      const targetYear = draft?.year ?? planningYear;
      const targetMonth = draft ? draft.month - 1 : monthIndex;

      const savedStatus = draft ||
        await getCachedMonthlyPlanStatus(targetYear, targetMonth);
      if (savedStatus) {
        setPlanningGateNotice('');
        await startMonthlyPlanning(targetYear, targetMonth, true);
        return;
      }

      if (!await ensureQuarterPlanReady(targetYear, targetMonth)) return;

      if (draft) {
        await startMonthlyPlanning(draft.year, draft.month - 1, true);
      } else {
        activateTab('calendar');
      }
    } catch (err) {
      setMonthlyPlanResumeError(err.message || 'Unable to open the monthly plan.');
      activateTab('calendar');
    } finally {
      setOpeningMonthlyPlan(false);
    }
  };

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
    setMonthlyPlanWorkflow(null);
    setShowMonthlyPlanReview(false);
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
  const requiredMonthlyPlanDates = monthlyPlanWorkflow
    ? getRequiredMonthlyPlanDates(
      monthlyPlanWorkflow.year,
      monthlyPlanWorkflow.monthIndex,
      meta.holidays
    )
    : [];
  const excludedMonthlyPlanDates = monthlyPlanWorkflow
    ? getExcludedMonthlyPlanDates(
      monthlyPlanWorkflow.year,
      monthlyPlanWorkflow.monthIndex,
      meta.holidays
    )
    : [];
  const plannedMonthlyPlanDates = new Set(logs
    .filter((log) => log.plan_process_id)
    .map((log) => log.log_date));
  const plannedWorkDayCount = requiredMonthlyPlanDates.filter(
    (date) => plannedMonthlyPlanDates.has(date)
  ).length;
  const monthlyPlanComplete = requiredMonthlyPlanDates.length > 0 &&
    plannedWorkDayCount === requiredMonthlyPlanDates.length;
  const monthlyPlanProcessRows = monthlyPlanWorkflow
    ? logs.reduce((rows, log) => {
      const monthPrefix = `${monthlyPlanWorkflow.year}-${String(monthlyPlanWorkflow.monthIndex + 1).padStart(2, '0')}-`;
      if (!log.plan_process_id || !log.log_date.startsWith(monthPrefix)) return rows;
      const processKey = log.plan_process_id || log.plan_process_name;
      let row = rows.find((item) => item.key === processKey);
      if (!row) {
        row = {
          key: processKey,
          name: log.plan_process_name || log.plan_process_id,
          dates: []
        };
        rows.push(row);
      }
      if (!row.dates.includes(log.log_date)) row.dates.push(log.log_date);
      return rows;
    }, []).map((row) => ({ ...row, dates: row.dates.sort() }))
      .sort((a, b) => a.name.localeCompare(b.name))
    : [];

  return (
    <div className="min-h-screen pb-[calc(92px+env(safe-area-inset-bottom))] md:pb-10">
      <header className="sticky top-0 z-30 border-b border-slate-200/90 bg-white/90 shadow-[0_4px_18px_rgba(20,38,58,0.04)] backdrop-blur-xl">
        <div className="mx-auto flex h-[68px] max-w-[1480px] items-center justify-between gap-3 px-3 sm:px-5 lg:px-8">
          {/* Brand */}
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/iec-icon-192.png"
              alt=""
              className="h-10 w-10 shrink-0 rounded-[15px] border border-slate-200 object-cover"
            />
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
                onClick={() => t.id === 'calendar'
                  ? handleOpenMonthlyPlan()
                  : activateTab(t.id)}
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
        {planningGateNotice && (
          <div
            className="mb-4 flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950"
            role="alert"
          >
            <p>{planningGateNotice}</p>
            <button
              type="button"
              onClick={() => setPlanningGateNotice('')}
              className="shrink-0 rounded-lg px-2 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
            >
              Dismiss
            </button>
          </div>
        )}
        <Suspense
          fallback={(
            <div className="app-panel flex min-h-64 items-center justify-center p-8 text-sm font-medium text-slate-500" role="status">
              Loading workspace…
            </div>
          )}
        >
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
            onOpenDate={async (dateStr) => {
              const hol = meta.holidays.find((h) => h.holiday_date === dateStr)?.holiday_name;
              await openCalendarDate(dateStr, hol);
            }}
            onLogDailyWork={async (dateStr) => {
              await openDailyWorkDate(dateStr);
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
                onStartMonthlyPlan={startMonthlyPlanning}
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
            {openingMonthlyPlan && (
              <p className="mb-4 rounded-xl border border-teal-100 bg-teal-50 px-4 py-3 text-xs font-medium text-teal-900" role="status">
                Checking for a saved monthly draft...
              </p>
            )}
            {monthlyPlanResumeError && (
              <p className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800" role="alert">
                {monthlyPlanResumeError}
              </p>
            )}
            {!quarterPlanSelection && !monthlyPlanWorkflow && (
              <p className="mb-4 flex items-center gap-2 rounded-2xl border border-sky-100 bg-sky-50/80 px-4 py-3 text-xs font-medium text-sky-900">
                Implementation can be added or edited for today and the previous 6 days.
              </p>
            )}
            {quarterPlanSelection && (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-teal-100 bg-gradient-to-r from-teal-50 to-white px-4 py-4 shadow-sm">
                <div>
                  <p className="text-sm font-bold text-emerald-950">
                    {quarterPlanSelection.primaryTargetsScheduled
                      ? `${quarterPlanSelection.quarter} ${quarterPlanSelection.year} primary process dates and units are complete`
                      : `Scheduling ${quarterPlanSelection.process.process_name} (${quarterPlanSelection.process.process_id})`}
                  </p>
                  <p className="mt-0.5 text-xs text-emerald-900">
                    {quarterPlanSelection.primaryTargetsScheduled
                      ? 'Continue by creating the monthly plan. Secondary process dates are optional.'
                      : `Choose ${quarterPlanSelection.target} distinct dates in the quarter and select a unit for each.`}
                    {!quarterPlanSelection.primaryTargetsScheduled &&
                      ` ${quarterPlanSelection.dates.length} / ${quarterPlanSelection.target} complete.`}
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
                  {quarterPlanSelection.primaryTargetsScheduled && (
                    <>
                      <label className="sr-only" htmlFor="quarter-month-to-plan">Month to plan</label>
                      <select
                        id="quarter-month-to-plan"
                        value={quarterPlanSelection.monthlyPlanMonth}
                        onChange={(event) => setQuarterPlanSelection((current) => current && ({
                          ...current,
                          monthlyPlanMonth: Number(event.target.value)
                        }))}
                        className="min-h-9 rounded-xl border border-teal-200 bg-white px-3 text-xs font-semibold text-slate-800"
                      >
                        {Array.from({
                          length: Number(QUARTER_RANGES[quarterPlanSelection.quarter].end.slice(0, 2)) -
                            Number(QUARTER_RANGES[quarterPlanSelection.quarter].start.slice(0, 2)) + 1
                        }, (_, index) => {
                          const month = Number(QUARTER_RANGES[quarterPlanSelection.quarter].start.slice(0, 2)) - 1 + index;
                          return <option key={month} value={month}>{MONTHS[month]} {quarterPlanSelection.year}</option>;
                        })}
                      </select>
                      <button
                        type="button"
                        onClick={() => startMonthlyPlanning(
                          quarterPlanSelection.year,
                          quarterPlanSelection.monthlyPlanMonth,
                          true
                        )}
                        className="rounded-xl bg-teal-800 px-3 py-2 text-xs font-bold text-white transition hover:bg-teal-900"
                      >
                        Start monthly plan
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      quarterPlanRequestRef.current += 1;
                      setQuarterPlanSelection(null);
                    }}
                    className="rounded-full border border-emerald-300 bg-white px-3 py-1.5 text-xs font-bold text-emerald-950 hover:bg-emerald-100"
                  >
                    {quarterPlanSelection.primaryTargetsScheduled ? 'Done' : 'Exit scheduling'}
                  </button>
                </div>
              </div>
            )}
            {monthlyPlanWorkflow && (
              <section className="mb-4 rounded-2xl border border-teal-100 bg-gradient-to-r from-teal-50 to-white p-4 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-teal-950">
                      Monthly plan · {MONTHS[monthlyPlanWorkflow.monthIndex]} {monthlyPlanWorkflow.year}
                    </p>
                    <p className="mt-1 text-xs text-teal-900">
                      Plan every working day: {plannedWorkDayCount}/{requiredMonthlyPlanDates.length} dates complete.
                      Sundays are optional; holidays remain excluded.
                    </p>
                    {monthlyPlanWorkflow.status === 'confirmed' && (
                      <p className="mt-1 text-xs font-semibold text-emerald-800" role="status">
                        This monthly plan is confirmed and locked.
                      </p>
                    )}
                    {monthlyPlanWorkflow.error && (
                      <p className="mt-1 text-xs font-semibold text-red-700" role="alert">
                        {monthlyPlanWorkflow.error}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {monthlyPlanWorkflow.status === 'draft' ? (
                      <button
                        type="button"
                        onClick={handlePreviewMonthlyPlan}
                        disabled={monthlyPlanWorkflow.loading || !monthlyPlanComplete}
                        className="min-h-9 rounded-xl bg-teal-800 px-3 py-2 text-xs font-bold text-white transition hover:bg-teal-900 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        Preview & confirm
                      </button>
                    ) : user.role === 'admin' ? (
                      <button
                        type="button"
                        onClick={handleReopenMonthlyPlan}
                        disabled={monthlyPlanWorkflow.loading}
                        className="min-h-9 rounded-xl border border-amber-300 bg-white px-3 py-2 text-xs font-bold text-amber-900 transition hover:bg-amber-50 disabled:opacity-50"
                      >
                        Reopen for edits
                      </button>
                    ) : null}
                    {monthlyPlanWorkflow.loading && (
                      <span className="text-xs text-teal-900" role="status">Saving...</span>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setMonthlyPlanWorkflow(null);
                        setShowMonthlyPlanReview(false);
                        activateTab('calendar');
                      }}
                      className="min-h-9 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
                    >
                      Exit monthly plan
                    </button>
                  </div>
                </div>
                {monthlyPlanWorkflow.status === 'draft' && !monthlyPlanComplete && (
                  <p className="mt-2 text-[11px] text-teal-900">
                    Tap a working date to add its planned process. Draft entries are saved automatically and can be resumed later.
                  </p>
                )}
              </section>
            )}
            <CalendarView
              year={year}
              monthIndex={monthIndex}
              onChangeMonth={(y, m) => {
                if (monthlyPlanWorkflow && (y !== monthlyPlanWorkflow.year || m !== monthlyPlanWorkflow.monthIndex)) {
                  return;
                }
                setYear(y);
                setMonthIndex(m);
              }}
              logs={logs}
              holidays={meta.holidays}
              leaves={myLeaves}
              editableDateRange={monthlyPlanWorkflow?.status === 'confirmed'
                ? null
                : !quarterPlanSelection && !monthlyPlanWorkflow
                  ? dailyEditableDateRange
                  : null}
              readOnly={Boolean(quarterPlanSelection?.primaryTargetsScheduled)}
              reviewPlannedDates={!monthlyPlanWorkflow && !quarterPlanSelection}
              monthNavigationDisabled={Boolean(monthlyPlanWorkflow)}
              excludedDates={monthlyPlanWorkflow?.status === 'draft'
                ? excludedMonthlyPlanDates
                : []}
              selectableRange={monthlyPlanWorkflow ? {
                start: `${monthlyPlanWorkflow.year}-${String(monthlyPlanWorkflow.monthIndex + 1).padStart(2, '0')}-01`,
                end: `${monthlyPlanWorkflow.year}-${String(monthlyPlanWorkflow.monthIndex + 1).padStart(2, '0')}-${String(new Date(monthlyPlanWorkflow.year, monthlyPlanWorkflow.monthIndex + 1, 0).getDate()).padStart(2, '0')}`
              } : quarterPlanSelection ? {
                start: `${quarterPlanSelection.year}-${QUARTER_RANGES[quarterPlanSelection.quarter].start}`,
                end: `${quarterPlanSelection.year}-${QUARTER_RANGES[quarterPlanSelection.quarter].end}`
              } : null}
              onSelectDate={async (dateStr, holidayName) => {
                const hasSavedPlan = logs.some((log) =>
                  log.log_date === dateStr && log.plan_process_id
                );
                if (monthlyPlanWorkflow) {
                  if (monthlyPlanWorkflow.loading) return;
                  setReadOnlyDateView(false);
                } else if (!quarterPlanSelection &&
                  (dateStr < dailyEditableDateRange.start || dateStr > dailyEditableDateRange.end) &&
                  !hasSavedPlan) {
                  return;
                }
                if (quarterPlanSelection) {
                  if (quarterPlanSelection.primaryTargetsScheduled) return;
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
                if (!quarterPlanSelection && !monthlyPlanWorkflow) {
                  const [dateYear, dateMonth] = dateStr.split('-').map(Number);
                  if (!await ensureQuarterPlanReady(dateYear, dateMonth - 1)) return;
                }
                if (!monthlyPlanWorkflow && !quarterPlanSelection) {
                  try {
                    const [dateYear, dateMonth] = dateStr.split('-').map(Number);
                    const status = await getCachedMonthlyPlanStatus(dateYear, dateMonth - 1);
                    if (status) {
                      setMonthlyPlanWorkflow({
                        year: dateYear,
                        monthIndex: dateMonth - 1,
                        status: status.status,
                        loading: false,
                        error: ''
                      });
                      setReadOnlyDateView(false);
                    } else {
                      setReadOnlyDateView(hasSavedPlan &&
                        (dateStr < dailyEditableDateRange.start ||
                          dateStr > dailyEditableDateRange.end));
                    }
                  } catch (err) {
                    setMonthlyPlanResumeError(
                      err.message || 'Unable to check whether this month’s plan is locked.'
                    );
                    return;
                  }
                }
                if (monthlyPlanWorkflow || quarterPlanSelection) {
                  setReadOnlyDateView(false);
                }
                setYear(Number(dateStr.slice(0, 4)));
                setMonthIndex(Number(dateStr.slice(5, 7)) - 1);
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
        </Suspense>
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
              onClick={() => t.id === 'calendar'
                ? handleOpenMonthlyPlan()
                : activateTab(t.id)}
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
        <Suspense
          fallback={(
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/30 p-4 text-sm font-medium text-slate-700" role="status">
              Opening daily entry…
            </div>
          )}
        >
        <DayEntryModal
          dateStr={selectedDay.dateStr}
          holidayName={selectedDay.holidayName}
          existingLogs={logs.filter((l) => l.log_date === selectedDay.dateStr)}
          workMaster={meta.work_master}
          locations={locations}
          user={user}
          quarterPlanProcess={!quarterPlanSelection?.primaryTargetsScheduled
            ? quarterPlanSelection?.process
            : null}
          allowEditingPlannedRecord={Boolean(
            monthlyPlanWorkflow && monthlyPlanWorkflow.status === 'draft'
          )}
          isMonthlyPlanMode={Boolean(monthlyPlanWorkflow)}
          monthlyPlanLocked={monthlyPlanWorkflow?.status === 'confirmed'}
          readOnly={readOnlyDateView}
          isImplementationEditable={
            selectedDay.dateStr >= dailyEditableDateRange.start &&
            selectedDay.dateStr <= dailyEditableDateRange.end
          }
          onClose={() => {
            setSelectedDay(null);
            setReadOnlyDateView(false);
          }}
          onSaved={handleDailyPlanSaved}
        />
        </Suspense>
      )}

      {showMonthlyPlanReview && monthlyPlanWorkflow && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-[#14263A]/55 p-3 backdrop-blur-sm sm:p-5">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="monthly-plan-review-title"
            className="max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-slate-200 bg-white p-4 shadow-2xl sm:p-6"
          >
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-teal-50 text-teal-700">
                <Calendar className="h-5 w-5" />
              </span>
              <div>
                <h2 id="monthly-plan-review-title" className="text-lg font-bold text-slate-900">
                  Review {MONTHS[monthlyPlanWorkflow.monthIndex]} {monthlyPlanWorkflow.year} plan
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  {plannedWorkDayCount} working days planned. Sunday plans are optional; holidays remain excluded.
                </p>
              </div>
            </div>
            <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[30rem] border-collapse text-left">
                <thead className="bg-slate-50">
                  <tr>
                    <th scope="col" className="px-3 py-2.5 text-xs font-bold text-slate-700">Process</th>
                    <th scope="col" className="px-3 py-2.5 text-xs font-bold text-slate-700">Selected date(s)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {monthlyPlanProcessRows.map((row) => (
                    <tr key={row.key} className="align-top">
                      <th scope="row" className="px-3 py-3 text-xs font-semibold text-slate-800">
                        {row.name}
                      </th>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap gap-1.5">
                          {row.dates.map((date) => (
                            <span
                              key={date}
                              className="rounded-lg border border-teal-100 bg-teal-50 px-2 py-1 text-[11px] font-medium text-teal-900"
                            >
                              {date}
                            </span>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
              <p className="max-w-sm text-[11px] text-slate-600">
                Confirming locks this month’s plan. An admin can reopen it for corrections.
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowMonthlyPlanReview(false)}
                  disabled={monthlyPlanWorkflow.loading}
                  className="min-h-10 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                >
                  Back to plan
                </button>
                <button
                  type="button"
                  onClick={handleConfirmMonthlyPlan}
                  disabled={monthlyPlanWorkflow.loading}
                  className="min-h-10 rounded-xl bg-teal-800 px-4 py-2 text-xs font-bold text-white transition hover:bg-teal-900 disabled:opacity-50"
                >
                  {monthlyPlanWorkflow.loading ? 'Confirming...' : 'Confirm & lock plan'}
                </button>
              </div>
            </div>
          </section>
        </div>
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