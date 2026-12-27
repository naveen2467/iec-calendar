import { useMemo } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function getLogTooltipLines(log) {
  const lines = [];
  const details = String(log.plan_details || '');

  if (log.plan_process_id) {
    lines.push(`P${log.slot}: ${log.plan_process_name || 'Planned'}`);

    const unitMatch = details.match(/^Unit: (.+?) — ([^\r\n]*)(?:\r?\n|$)/);
    const unitLevel = unitMatch?.[1] ||
      (log.plan_school_name ? 'School'
        : log.plan_gp ? 'Gram Panchayat'
          : log.plan_cluster ? 'Cluster'
            : log.plan_block ? 'Block' : '');
    const unitValue = unitMatch?.[2] ||
      log.plan_school_name ||
      log.plan_gp ||
      log.plan_cluster ||
      log.plan_block ||
      '';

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
    lines.push(`A${log.slot}: ${log.actual_process_name || 'Implemented'}`);
  }

  return lines;
}

function isPrimaryProcess(processType, slot) {
  return processType
    ? processType === 'Pri'
    : Number(slot) === 1;
}

function getPlanEventColor(processType, slot) {
  return isPrimaryProcess(processType, slot)
    ? 'border border-sky-500 bg-sky-600 text-white'
    : 'border border-violet-200 bg-violet-300 text-violet-950';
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
  onSelectDate
}) {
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
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#4A4A4A] bg-[#303030] p-4 text-slate-100">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={prevMonth}
            className="rounded-lg border border-[#555555] p-2 text-slate-200 transition hover:bg-[#414141]"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <h2 className="min-w-[140px] text-center text-base font-semibold tracking-wide text-slate-100">
            {MONTHS[monthIndex]} {year}
          </h2>
          <button
            type="button"
            onClick={nextMonth}
            className="rounded-lg border border-[#555555] p-2 text-slate-200 transition hover:bg-[#414141]"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className="rounded-lg border border-sky-700/60 bg-sky-900/50 px-2.5 py-1 font-medium text-sky-200">
            Planned: {stats.planned}
          </span>
          <span className="rounded-lg border border-teal-700/60 bg-teal-900/50 px-2.5 py-1 font-medium text-teal-200">
            Actual: {stats.actual}
          </span>
          <span className="rounded-lg border border-[#555555] bg-[#3A3A3A] px-2.5 py-1 font-medium text-slate-200">
            Points: {stats.points}
          </span>
        </div>
      </div>

      {/* Calendar Grid */}
      <div className="overflow-hidden rounded-2xl border border-[#4A4A4A] bg-[#303030]">
        <div className="grid grid-cols-7 border-b border-[#4A4A4A] bg-[#303030]">
          {DAYS.map((day, idx) => (
            <div
              key={day}
              className={`border-r border-[#4A4A4A] py-2 text-center text-[11px] font-semibold tracking-wide ${
                idx === 0 ? 'text-slate-400' : 'text-slate-300'
              }`}
            >
              {day}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7">
          {cells.map((day, idx) => {
            const cellBorder = (idx + 1) % 7 === 0
              ? 'border-b border-[#4A4A4A]'
              : 'border-r border-b border-[#4A4A4A]';
            if (!day) {
              return (
                <div
                  key={`empty-${idx}`}
                  className={`min-h-[96px] bg-[#303030] ${cellBorder}`}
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
            const dayNumberColor = outsideSelectableRange || outsideEditableRange
              ? 'text-slate-500'
              : holiday
                ? 'text-amber-200'
                : isOnLeave
                  ? 'text-violet-200'
                  : 'text-slate-100';
            const tooltipLines = [dateStr];
            if (holiday) tooltipLines.push(`Holiday: ${holiday}`);
            if (isOnLeave) tooltipLines.push('On Leave');
            dayLogs.forEach((log) => tooltipLines.push(...getLogTooltipLines(log)));

            return (
              <button
                key={dateStr}
                type="button"
                disabled={Boolean(outsideSelectableRange || outsideEditableRange)}
                onClick={() => onSelectDate(dateStr, holiday)}
                title={tooltipLines.join('\n')}
                className={`min-h-[96px] ${cellBorder} flex flex-col gap-1 bg-[#303030] p-1.5 text-left transition-colors hover:bg-[#3A3A3A] focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                  outsideSelectableRange || outsideEditableRange
                    ? 'cursor-not-allowed opacity-50'
                    : ''
                }`}
              >
                <div className="flex items-center justify-between w-full">
                  <span
                    className={`text-xs font-bold ${dayNumberColor}`}
                  >
                    {day}
                  </span>
                </div>

                {holiday && (
                  <div className="w-full truncate rounded border border-amber-400/30 bg-amber-400/20 px-1 py-0.5 text-[10px] leading-tight text-amber-100">
                    {holiday}
                  </div>
                )}

                {isOnLeave && (
                  <div className="w-full truncate rounded border border-violet-400/30 bg-violet-400/20 px-1 py-0.5 text-[10px] leading-tight text-violet-100">
                    On Leave
                  </div>
                )}

                {dayLogs.filter((log) => log.plan_process_id).map((log) => (
                  <div
                    key={`plan-${Number(log.slot)}`}
                    className={`w-full truncate rounded px-1 py-0.5 text-[10px] leading-tight ${
                      getPlanEventColor(log.plan_process_type, log.slot)
                    }`}
                    title={`P${Number(log.slot)}: ${log.plan_process_name || 'Planned'}`}
                  >
                    P{Number(log.slot)}: {log.plan_process_name || 'Planned'}
                  </div>
                ))}
                {dayLogs.filter((log) => log.actual_process_id).map((log) => (
                  <div
                    key={`actual-${Number(log.slot)}`}
                    className="w-full truncate rounded border border-teal-400 bg-teal-500 px-1 py-0.5 text-[10px] leading-tight text-white"
                    title={`A${Number(log.slot)}: ${log.actual_process_name || 'Implemented'}`}
                  >
                    A{Number(log.slot)}: {log.actual_process_name || 'Implemented'}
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