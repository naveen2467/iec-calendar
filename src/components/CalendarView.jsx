import { useMemo } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const UNIT_LEVELS = [
  { name: 'District', color: 'border-[#CBD5DF] bg-[#EEF2F6] text-[#14263A]' },
  { name: 'Block', color: 'border-[#A8D9D2] bg-[#E2F2EF] text-[#0F766E]' },
  { name: 'Cluster', color: 'border-[#B8DCD6] bg-[#EAF5F3] text-[#0F766E]' },
  { name: 'Gram Panchayat', color: 'border-[#C5D2DE] bg-[#E7EDF2] text-[#14263A]' },
  { name: 'School', color: 'border-[#B8DCD6] bg-[#EAF5F3] text-[#0F766E]' },
  { name: 'State', color: 'border-[#A8D9D2] bg-[#E2F2EF] text-[#0F766E]' }
];

function getPlanUnitLevel(log) {
  const details = String(log.plan_details || '');
  const unitMatch = details.match(/^Unit: (.+?) — ([^\r\n]*)(?:\r?\n|$)/);
  return unitMatch?.[1] ||
    (log.plan_school_name ? 'School'
      : log.plan_gp ? 'Gram Panchayat'
        : log.plan_cluster ? 'Cluster'
          : log.plan_block ? 'Block' : '');
}

function getPlanUnitValue(log) {
  const details = String(log.plan_details || '');
  const unitMatch = details.match(/^Unit: (.+?) — ([^\r\n]*)(?:\r?\n|$)/);
  return unitMatch?.[2] ||
    log.plan_school_name ||
    log.plan_gp ||
    log.plan_cluster ||
    log.plan_block ||
    '';
}

function getLogTooltipLines(log) {
  const lines = [];
  const details = String(log.plan_details || '');

  if (log.plan_process_id) {
    lines.push(`Plan ${log.slot}: ${log.plan_process_name || 'Planned'}`);
    const unitLevel = getPlanUnitLevel(log);
    const unitValue = getPlanUnitValue(log);

    if (unitValue) lines.push(`${unitLevel || 'Unit'}: ${unitValue}`);
    if (log.plan_cluster && !(unitLevel === 'Cluster' && unitValue === log.plan_cluster)) {
      lines.push(`Cluster: ${log.plan_cluster}`);
    }

    const workDetailsMatch = details.match(/(?:^|\r?\n)Work Plan Details: ([\s\S]*)$/);
    const workDetails = workDetailsMatch
      ? workDetailsMatch[1].trim()
      : details.startsWith('Unit: ') ? '' : details.trim();
    if (workDetails) lines.push(`Work Plan Details: ${workDetails}`);
  }

  if (log.actual_process_id) {
    lines.push(`Implementation ${log.slot}: ${log.actual_process_name || 'Implemented'}`);
    if (log.actual_details) lines.push(`Implementation Details: ${log.actual_details}`);
  }
  if (log.remarks) lines.push(`Remarks: ${log.remarks}`);

  return lines;
}

function getPlanEventColor(log) {
  const unitLevel = getPlanUnitLevel(log).toLowerCase();
  const unitColor = UNIT_LEVELS.find((unit) => unit.name.toLowerCase() === unitLevel)?.color;
  return `border ${unitColor || 'border-[#DCE4E9] bg-[#F4F7FA] text-[#526274]'}`;
}

export default function CalendarView({
  year,
  monthIndex,
  onChangeMonth,
  logs = [],
  holidays = [],
  leaves = [],
  selectableRange = null,
  editableDateRange = null,
  excludedDates = [],
  readOnly = false,
  reviewPlannedDates = false,
  monthNavigationDisabled = false,
  onSelectDate
}) {
  const excludedDateSet = useMemo(() => new Set(excludedDates), [excludedDates]);
  const holidayMap = useMemo(() => {
    const map = {};
    holidays.forEach((h) => {
      map[h.holiday_date] = h.holiday_name;
    });
    return map;
  }, [holidays]);

  const approvedLeaveSet = useMemo(() => {
    const set = new Set();
    leaves
      .filter((l) => l.status === 'Approved' && l.start_date && l.end_date)
      .forEach((l) => {
        const cur = new Date(`${l.start_date}T00:00:00Z`);
        const end = new Date(`${l.end_date}T00:00:00Z`);
        while (cur <= end) {
          set.add(cur.toISOString().slice(0, 10));
          cur.setUTCDate(cur.getUTCDate() + 1);
        }
      });
    return set;
  }, [leaves]);

  const logsByDate = useMemo(() => {
    const map = {};
    logs.forEach((l) => {
      if (!map[l.log_date]) map[l.log_date] = [];
      map[l.log_date].push(l);
    });
    Object.values(map).forEach((dayLogs) =>
      dayLogs.sort((a, b) => Number(a.slot) - Number(b.slot))
    );
    return map;
  }, [logs]);

  const stats = useMemo(() => {
    let planned = 0;
    let actual = 0;
    let points = 0;
    logs.forEach((l) => {
      if (l.plan_process_id) planned += 1;
      if (l.actual_process_id) {
        actual += 1;
        points += Number(l.actual_points || 0);
      }
    });
    return { planned, actual, points: Number(points.toFixed(1)) };
  }, [logs]);

  const firstDayOfWeek = new Date(year, monthIndex, 1).getDay();
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const now = new Date();
  const todayDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  const cells = [];
  for (let i = 0; i < firstDayOfWeek; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);

  const prevMonth = () => {
    if (monthIndex === 0) onChangeMonth(year - 1, 11);
    else onChangeMonth(year, monthIndex - 1);
  };

  const nextMonth = () => {
    if (monthIndex === 11) onChangeMonth(year + 1, 0);
    else onChangeMonth(year, monthIndex + 1);
  };

  return (
    <div className="space-y-3">
      {/* Month Switcher + Summary Strip */}
      <div className="app-panel flex flex-wrap items-center justify-between gap-3 p-3 sm:p-4">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={prevMonth}
            disabled={monthNavigationDisabled}
            aria-label="Previous month"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <h2 className="min-w-[148px] text-center text-sm font-bold tracking-tight text-slate-900 sm:text-base">
            {MONTHS[monthIndex]} {year}
          </h2>
          <button
            type="button"
            onClick={nextMonth}
            disabled={monthNavigationDisabled}
            aria-label="Next month"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] sm:gap-2 sm:text-xs">
          <span className="rounded-xl border border-sky-100 bg-sky-50 px-2.5 py-1.5 font-semibold text-sky-800">
            Plan: {stats.planned}
          </span>
          <span className="rounded-xl border border-teal-100 bg-teal-50 px-2.5 py-1.5 font-semibold text-teal-800">
            Implementation: {stats.actual}
          </span>
          <span className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-semibold text-slate-700">
            Points: {stats.points}
          </span>
        </div>
      </div>

      {/* Calendar Grid */}
      <div className="app-panel overflow-hidden">
        <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50/90">
          {DAYS.map((day, idx) => (
            <div
              key={day}
              className={`border-r border-slate-200 py-2.5 text-center text-[10px] font-bold uppercase tracking-wide sm:text-[11px] ${
                idx === 0 ? 'bg-[#E8F4F2] text-[#0F766E]' : 'text-slate-500'
              }`}
            >
              {day}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7">
          {cells.map((day, idx) => {
            const cellBorder = 'border-r border-b border-slate-200';
            if (!day) {
              return (
                <div
                  key={`empty-${idx}`}
                  className={`min-h-[78px] bg-slate-50/50 sm:min-h-[108px] ${cellBorder}`}
                />
              );
            }

            const dateStr = `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
            const holiday = holidayMap[dateStr];
            const isOnLeave = approvedLeaveSet.has(dateStr);
            const dayLogs = logsByDate[dateStr] || [];
            const outsideSelectableRange = selectableRange &&
              (dateStr < selectableRange.start || dateStr > selectableRange.end);
            const outsideEditableRange = editableDateRange &&
              (dateStr < editableDateRange.start || dateStr > editableDateRange.end);
            const isExcludedDate = excludedDateSet.has(dateStr);
            const hasSavedPlan = dayLogs.some((log) => log.plan_process_id);
            const isDateDisabled = Boolean(
              readOnly ||
              outsideSelectableRange ||
              (outsideEditableRange && !(reviewPlannedDates && hasSavedPlan)) ||
              isExcludedDate
            );
            const isToday = dateStr === todayDate;
            const isSunday = idx % 7 === 0;
            const weekBackground = Math.floor(idx / 7) % 2 === 0
              ? 'bg-white hover:bg-teal-50/45'
              : 'bg-[#F7FAFC] hover:bg-teal-50/45';
            const dayNumberColor = isToday
              ? 'bg-[#14263A] text-white'
              : outsideSelectableRange || outsideEditableRange
                ? 'text-slate-400'
              : holiday
                ? 'text-amber-700'
                : isOnLeave
                  ? 'text-violet-700'
                  : isSunday
                    ? 'bg-[#DCEFEB] text-[#0F766E]'
                  : 'text-slate-700';
            const tooltipLines = [dateStr];
            if (holiday) tooltipLines.push(`Holiday: ${holiday}`);
            if (isOnLeave) tooltipLines.push('On Leave');
            dayLogs.forEach((log) => tooltipLines.push(...getLogTooltipLines(log)));

            return (
              <button
                key={dateStr}
                type="button"
                disabled={isDateDisabled}
                onClick={() => onSelectDate(dateStr, holiday)}
                title={tooltipLines.join('\n')}
                className={`min-h-[78px] ${cellBorder} flex flex-col gap-1 p-1.5 text-left transition-colors focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 sm:min-h-[108px] sm:p-2 ${
                  isSunday ? 'bg-[#EAF5F3] hover:bg-[#DDEFEA]' : weekBackground
                } ${
                  isDateDisabled
                    ? 'cursor-not-allowed bg-slate-50/60 opacity-60'
                    : ''
                }`}
              >
                <div className="flex items-center justify-between w-full">
                  <span
                    className={`flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-[11px] font-bold sm:text-xs ${dayNumberColor}`}
                  >
                    {day}
                  </span>
                </div>

                {holiday && (
                  <div className="w-full truncate rounded-md border border-amber-100 bg-amber-50 px-1 py-0.5 text-[9px] font-medium leading-tight text-amber-800 sm:text-[10px]">
                    {holiday}
                  </div>
                )}

                {isOnLeave && (
                  <div className="w-full truncate rounded-md border border-violet-100 bg-violet-50 px-1 py-0.5 text-[9px] font-medium leading-tight text-violet-800 sm:text-[10px]">
                    On Leave
                  </div>
                )}

                {dayLogs.filter((log) => log.plan_process_id).map((log) => (
                  <div
                    key={`plan-${Number(log.slot)}`}
                    className={`w-full whitespace-normal break-words rounded-md px-1 py-0.5 text-[8px] font-medium leading-tight sm:text-[10px] ${
                      getPlanEventColor(log)
                    }`}
                    title={[
                      `Plan ${Number(log.slot)}: ${log.plan_process_name || 'Planned'}`,
                      getPlanUnitLevel(log) && getPlanUnitValue(log)
                        ? `${getPlanUnitLevel(log)}: ${getPlanUnitValue(log)}`
                        : ''
                    ].filter(Boolean).join('\n')}
                  >
                    <span className="font-bold">P{Number(log.slot)}:</span>{' '}
                    {log.plan_process_name || 'Planned'}
                  </div>
                ))}
                {dayLogs.filter((log) => log.actual_process_id).map((log) => (
                  <div
                    key={`actual-${Number(log.slot)}`}
                    className="w-full whitespace-normal break-words rounded-md border border-teal-200 bg-teal-700 px-1 py-0.5 text-[8px] font-medium leading-tight text-white sm:text-[10px]"
                    title={`Implementation ${Number(log.slot)}: ${log.actual_process_name || 'Implemented'}`}
                  >
                    <span className="font-bold">A{Number(log.slot)}:</span>{' '}
                    {log.actual_process_name || 'Implemented'}
                  </div>
                ))}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}