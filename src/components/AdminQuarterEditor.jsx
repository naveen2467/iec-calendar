import { useEffect, useMemo, useState } from 'react';
import { Pencil, Save } from 'lucide-react';
import { QUARTER_RANGES, fetchQuarterlyGoals, saveQuarterlyGoals } from '../services/quarterlyApi';
import { fetchUserLogsInRange } from '../services/logsApi';
import DayEntryModal from './DayEntryModal';

const QUARTERS = ['Q1', 'Q2', 'Q3', 'Q4'];

export default function AdminQuarterEditor({
  year,
  members = [],
  selectedMember = '',
  workMaster = [],
  locations = []
}) {
  const [memberEmail, setMemberEmail] = useState(selectedMember);
  const [quarter, setQuarter] = useState('Q1');
  const [goalCounts, setGoalCounts] = useState({});
  const [logs, setLogs] = useState([]);
  const [selectedDate, setSelectedDate] = useState('');
  const [loading, setLoading] = useState(false);
  const [savingGoals, setSavingGoals] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const selectedUser = useMemo(
    () => members.find((member) => member.email.toLowerCase() === memberEmail.toLowerCase()),
    [members, memberEmail]
  );
  const editableProcesses = useMemo(
    () => workMaster.filter((work) => work.process_id !== 'LEAVE'),
    [workMaster]
  );
  const selectedDayLogs = useMemo(
    () => logs.filter((log) => log.log_date === selectedDate),
    [logs, selectedDate]
  );

  useEffect(() => {
    if (!selectedUser) {
      return undefined;
    }

    let active = true;
    const range = QUARTER_RANGES[quarter];
    const startDate = `${year}-${range.start}`;
    const endDate = `${year}-${range.end}`;
    queueMicrotask(() => {
      if (!active) return;
      setLoading(true);
      setError('');
      setNotice('');
    });

    Promise.all([
      fetchQuarterlyGoals(selectedUser.email, year, quarter),
      fetchUserLogsInRange(selectedUser.email, startDate, endDate)
    ])
      .then(([goals, quarterLogs]) => {
        if (!active) return;
        setGoalCounts(Object.fromEntries(
          goals.map((goal) => [goal.process_id, String(Number(goal.target_count) || 0)])
        ));
        setLogs(quarterLogs);
      })
      .catch((err) => {
        if (active) setError(err.message || 'Unable to load this team member’s quarter data.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [selectedUser, year, quarter]);

  const saveGoals = async () => {
    setSavingGoals(true);
    setError('');
    setNotice('');
    try {
      await saveQuarterlyGoals(selectedUser, year, quarter, editableProcesses.map((work) => ({
        process_id: work.process_id,
        process_name: work.process_name,
        process_type: work.process_type,
        target_count: Math.max(0, Number(goalCounts[work.process_id]) || 0)
      })));
      setNotice(`${quarter} ${year} targets saved for ${selectedUser.name}.`);
    } catch (err) {
      setError(err.message || 'Unable to save quarterly targets.');
    } finally {
      setSavingGoals(false);
    }
  };

  const updateLog = async (savedLog) => {
    if (savedLog) {
      setLogs((current) => {
        const next = current.filter((log) =>
          log.log_date !== savedLog.log_date || Number(log.slot) !== Number(savedLog.slot)
        );
        next.push(savedLog);
        return next.sort((a, b) =>
          a.log_date.localeCompare(b.log_date) || Number(a.slot) - Number(b.slot)
        );
      });
      return;
    }

    const range = QUARTER_RANGES[quarter];
    const refreshedLogs = await fetchUserLogsInRange(
      selectedUser.email,
      `${year}-${range.start}`,
      `${year}-${range.end}`
    );
    setLogs(refreshedLogs);
  };

  return (
    <section className="space-y-4 rounded-2xl border border-amber-200 bg-white p-4 sm:p-5" aria-labelledby="admin-quarter-editor-title">
      <div>
        <h3 id="admin-quarter-editor-title" className="text-sm font-bold text-slate-900">
          Admin Quarter Editor
        </h3>
        <p className="mt-1 text-xs text-slate-600">
          Correct a team member’s quarterly targets and daily plan or implementation records.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="text-[11px] font-medium text-slate-600">
          Team Member
          <select
            value={memberEmail}
            onChange={(event) => setMemberEmail(event.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
          >
            <option value="">-- Select Team Member --</option>
            {members.map((member) => (
              <option key={member.email} value={member.email}>
                {member.name} {member.district ? `(${member.district})` : ''}
              </option>
            ))}
          </select>
        </label>

        <label className="text-[11px] font-medium text-slate-600">
          Quarter
          <select
            value={quarter}
            onChange={(event) => setQuarter(event.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
          >
            {QUARTERS.map((item) => (
              <option key={item} value={item}>{item} {year}</option>
            ))}
          </select>
        </label>
      </div>

      {!selectedUser ? (
        <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3 py-4 text-center text-xs text-slate-600">
          Select a team member to review or correct their quarterly data.
        </p>
      ) : loading ? (
        <p className="py-4 text-center text-xs text-slate-500" role="status">
          Loading {selectedUser.name}’s {quarter} data...
        </p>
      ) : (
        <>
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-3 py-2.5">
              <h4 className="text-xs font-bold text-slate-800">Quarterly Targets</h4>
              <button
                type="button"
                onClick={saveGoals}
                disabled={savingGoals}
                className="inline-flex items-center gap-1.5 rounded-full bg-slate-900 px-3 py-1.5 text-[10px] font-bold text-white hover:bg-slate-700 disabled:opacity-50"
              >
                <Save className="h-3 w-3" />
                {savingGoals ? 'SAVING...' : 'SAVE TARGETS'}
              </button>
            </div>
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-600">
                  <th className="px-3 py-2 font-semibold">Process</th>
                  <th className="w-28 px-3 py-2 text-right font-semibold">Target</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {editableProcesses.map((work) => (
                  <tr key={work.process_id}>
                    <td className="px-3 py-2 text-slate-800">{work.process_name}</td>
                    <td className="px-3 py-2">
                      <input
                        type="number"
                        min="0"
                        value={goalCounts[work.process_id] ?? '0'}
                        onChange={(event) => {
                          setGoalCounts((current) => ({
                            ...current,
                            [work.process_id]: event.target.value
                          }));
                          setNotice('');
                        }}
                        aria-label={`${work.process_name} target`}
                        className="w-full rounded-lg border border-slate-300 px-2 py-1 text-right text-xs text-slate-900"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200">
            <div className="border-b border-slate-200 bg-slate-50 px-3 py-2.5">
              <h4 className="text-xs font-bold text-slate-800">Daily Plan & Implementation Records</h4>
            </div>
            {logs.length === 0 ? (
              <p className="px-3 py-4 text-center text-xs text-slate-500">
                No daily records found for this quarter.
              </p>
            ) : (
              <div className="max-h-72 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-white text-slate-600">
                    <tr className="border-b border-slate-200">
                      <th className="px-3 py-2 font-semibold">Date / Slot</th>
                      <th className="px-3 py-2 font-semibold">Planned</th>
                      <th className="px-3 py-2 font-semibold">Implemented</th>
                      <th className="px-3 py-2 text-right font-semibold">Edit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {logs.map((log) => (
                      <tr key={`${log.log_date}-${log.slot}`}>
                        <td className="whitespace-nowrap px-3 py-2 text-slate-700">
                          {log.log_date} · P{log.slot}
                        </td>
                        <td className="px-3 py-2 text-blue-800">
                          {log.plan_process_name || '—'}
                        </td>
                        <td className="px-3 py-2 text-emerald-800">
                          {log.actual_process_name || '—'}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <button
                            type="button"
                            onClick={() => setSelectedDate(log.log_date)}
                            aria-label={`Edit ${log.log_date} slot ${log.slot}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2 py-1 font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Pencil className="h-3 w-3" />
                            Edit
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {error && (
        <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800" role="status">
          {notice}
        </p>
      )}

      {selectedDate && selectedUser && (
        <DayEntryModal
          key={`${selectedUser.email}-${selectedDate}`}
          dateStr={selectedDate}
          existingLogs={selectedDayLogs}
          workMaster={workMaster}
          locations={locations}
          user={selectedUser}
          allowEditingPlannedRecord
          onClose={() => setSelectedDate('')}
          onSaved={updateLog}
        />
      )}
    </section>
  );
}
