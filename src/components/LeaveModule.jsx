import { useEffect, useMemo, useState, useCallback } from 'react';
import { PlusCircle, CheckCircle2, XCircle, Clock, Trash2, Download } from 'lucide-react';
import {
  submitLeaveApplication,
  fetchTeamLeaves,
  fetchAllLeaves,
  updateLeaveStatus,
  deleteLeaveApplication
} from '../services/leavesApi';

const LEAVE_TYPES = [
  'Casual Leave (CL)',
  'Sick Leave (SL)',
  'Earned Leave (EL)',
  'Compensatory Off',
  'Emergency / Other'
];

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

function exportLeaveCsv(filename, rows) {
  const headers = [
    'Name', 'Email', 'State', 'District', 'Leave Type', 'Start Date', 'End Date', 'Reason',
    'Contact Person', 'Contact Phone', 'Responsible Person', 'Status'
  ];
  const escapeCsv = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
  const csv = [
    headers.map(escapeCsv).join(','),
    ...rows.map((row) => row.map(escapeCsv).join(','))
  ].join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function matchesMonth(dateValue, month) {
  if (month === 'all') return true;
  if (!dateValue) return false;
  return Number(String(dateValue).slice(5, 7)) === month;
}

function StatusBadge({ status }) {
  if (status === 'Approved') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-100 text-emerald-800">
        <CheckCircle2 className="w-3 h-3" /> Approved
      </span>
    );
  }
  if (status === 'Rejected') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-red-100 text-red-700">
        <XCircle className="w-3 h-3" /> Rejected
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-100 text-amber-800">
      <Clock className="w-3 h-3" /> Pending
    </span>
  );
}

export default function LeaveModule({
  user,
  myLeaves = [],
  teamMembers = [],
  onLeavesChanged
}) {
  const approverOptions = useMemo(
    () => teamMembers
      .filter((member) =>
        member.email &&
        member.name &&
        member.email.toLowerCase() !== user.email?.toLowerCase()
      )
      .sort((a, b) => a.name.localeCompare(b.name)),
    [teamMembers, user.email]
  );
  const [form, setForm] = useState({
    leave_type: LEAVE_TYPES[0],
    start_date: '',
    end_date: '',
    contact_person_name: '',
    contact_phone: '',
    approver_email: '',
    reason: ''
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [teamLeaves, setTeamLeaves] = useState([]);
  const [allTeamLeaves, setAllTeamLeaves] = useState([]);
  const [loadingAllTeamLeaves, setLoadingAllTeamLeaves] = useState(false);
  const [allTeamLeavesError, setAllTeamLeavesError] = useState('');
  const [approvalError, setApprovalError] = useState('');
  const [statusFilter, setStatusFilter] = useState('Pending');
  const [teamLeaveMonth, setTeamLeaveMonth] = useState('all');
  const [completeLeaveMonth, setCompleteLeaveMonth] = useState('all');
  const [completeLeaveYear, setCompleteLeaveYear] = useState('all');
  const [completeLeaveState, setCompleteLeaveState] = useState('all');

  const loadTeamLeaves = useCallback(async () => {
    try {
      const data = await fetchTeamLeaves(user.email);
      setTeamLeaves(data);
    } catch (err) {
      setApprovalError(err.message || 'Unable to load leave requests assigned to you.');
    }
  }, [user.email]);

  useEffect(() => {
    queueMicrotask(loadTeamLeaves);
  }, [loadTeamLeaves]);

  useEffect(() => {
    if (user.role !== 'admin') return;
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      setLoadingAllTeamLeaves(true);
      setAllTeamLeavesError('');
    });
    fetchAllLeaves()
      .then((leaves) => {
        if (active) setAllTeamLeaves(leaves);
      })
      .catch((err) => {
        if (active) setAllTeamLeavesError(err.message || 'Unable to load team leave applications.');
      })
      .finally(() => {
        if (active) setLoadingAllTeamLeaves(false);
      });
    return () => {
      active = false;
    };
  }, [user.role]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!form.start_date || !form.end_date) {
      setError('Select both the start date and end date.');
      return;
    }
    if (form.end_date < form.start_date) {
      setError('The end date cannot be before the start date.');
      return;
    }
    if (!form.contact_person_name.trim()) {
      setError('Enter the contact person’s name.');
      return;
    }
    const phoneDigits = form.contact_phone.replace(/\D/g, '');
    if (phoneDigits.length < 7 || phoneDigits.length > 15) {
      setError('Enter a valid contact phone number.');
      return;
    }
    const responsiblePerson = approverOptions.find(
      (member) => member.email.toLowerCase() === form.approver_email.toLowerCase()
    );
    if (!responsiblePerson) {
      setError('Select the person responsible for your duties during leave.');
      return;
    }
    if (responsiblePerson.email.toLowerCase() === user.email.toLowerCase()) {
      setError('You cannot select yourself as the responsible person.');
      return;
    }

    setSubmitting(true);
    try {
      await submitLeaveApplication({
        user_email: user.email.toLowerCase(),
        user_name: user.name,
        state: user.state,
        district: user.district || null,
        leave_type: form.leave_type,
        start_date: form.start_date,
        end_date: form.end_date,
        contact_person_name: form.contact_person_name.trim(),
        contact_phone: form.contact_phone.trim(),
        contact_info: `${form.contact_person_name.trim()} · ${form.contact_phone.trim()}`,
        approver_email: responsiblePerson.email.toLowerCase(),
        approver_name: responsiblePerson.name,
        reason: form.reason.trim() || null
      });
      setForm({
        leave_type: LEAVE_TYPES[0],
        start_date: '',
        end_date: '',
        contact_person_name: '',
        contact_phone: '',
        approver_email: '',
        reason: ''
      });
      await onLeavesChanged();
      await loadTeamLeaves();
    } catch (err) {
      setError(err.message || 'Unable to submit the leave request.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async (id) => {
    await deleteLeaveApplication(id);
    await onLeavesChanged();
    await loadTeamLeaves();
  };

  const handleAction = async (id, status) => {
    setApprovalError('');
    try {
      await updateLeaveStatus(id, status, user.email);
      await loadTeamLeaves();
      await onLeavesChanged();
    } catch (err) {
      setApprovalError(err.message || 'Unable to update this leave request.');
    }
  };

  const filteredTeamLeaves = teamLeaves.filter((leave) =>
    (statusFilter === 'All' || leave.status === statusFilter) &&
    matchesMonth(leave.start_date, teamLeaveMonth)
  );

  const teamStates = useMemo(
    () => [...new Set(allTeamLeaves.map((leave) => leave.state).filter(Boolean))].sort(),
    [allTeamLeaves]
  );

  const teamLeaveYears = useMemo(
    () => [...new Set(allTeamLeaves
      .map((leave) => Number(String(leave.start_date || '').slice(0, 4)))
      .filter(Number.isFinite))]
      .sort((a, b) => b - a),
    [allTeamLeaves]
  );

  const filteredCompleteTeamLeaves = allTeamLeaves.filter((leave) =>
    (completeLeaveState === 'all' || leave.state === completeLeaveState) &&
    (completeLeaveYear === 'all' || Number(String(leave.start_date || '').slice(0, 4)) === completeLeaveYear) &&
    matchesMonth(leave.start_date, completeLeaveMonth)
  );

  const downloadTeamLeaves = () => {
    const monthName = completeLeaveMonth === 'all' ? 'AllMonths' : MONTHS[completeLeaveMonth - 1];
    const stateName = completeLeaveState === 'all' ? 'AllStates' : completeLeaveState;
    const yearName = completeLeaveYear === 'all' ? 'AllYears' : completeLeaveYear;
    exportLeaveCsv(
      `Team_Leaves_${stateName}_${yearName}_${monthName}.csv`,
      filteredCompleteTeamLeaves.map((leave) => [
        leave.user_name,
        leave.user_email,
        leave.state,
        leave.district,
        leave.leave_type,
        leave.start_date,
        leave.end_date,
        leave.reason,
        leave.contact_person_name,
        leave.contact_phone,
        leave.approver_name || leave.approver_email,
        leave.status
      ])
    );
  };

  return (
    <div className="space-y-5">
      {/* Apply Leave Form */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5">
        <h2 className="text-base font-semibold text-slate-900 mb-3 flex items-center gap-2">
          <PlusCircle className="w-4 h-4 text-slate-700" />
          Apply for Leave
        </h2>

        <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Leave Type</label>
            <select
              value={form.leave_type}
              onChange={(e) => setForm({ ...form, leave_type: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              {LEAVE_TYPES.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2">
            <h3 className="text-xs font-semibold text-slate-800">
              Contact Information During Leave
            </h3>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Enter the contact person’s name and phone number.
            </p>
          </div>

          <div>
            <label htmlFor="leave-contact-person" className="block text-xs font-medium text-slate-700 mb-1">
              Contact Person Name
            </label>
            <input
              id="leave-contact-person"
              type="text"
              value={form.contact_person_name}
              onChange={(e) => setForm({ ...form, contact_person_name: e.target.value })}
              placeholder="Name of your leave contact"
              required
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="leave-contact-phone" className="block text-xs font-medium text-slate-700 mb-1">
              Contact Phone Number
            </label>
            <input
              id="leave-contact-phone"
              type="tel"
              inputMode="tel"
              value={form.contact_phone}
              onChange={(e) => setForm({ ...form, contact_phone: e.target.value })}
              placeholder="Enter phone number"
              required
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="leave-approver" className="block text-xs font-medium text-slate-700 mb-1">
              Who Will Be Responsible for Your Duties?
            </label>
            <select
              id="leave-approver"
              value={form.approver_email}
              onChange={(e) => setForm({ ...form, approver_email: e.target.value })}
              required
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="">-- Select Responsible Person --</option>
              {approverOptions.map((member) => (
                <option key={member.email} value={member.email}>
                  {member.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Start Date</label>
            <input
              type="date"
              value={form.start_date}
              onChange={(e) => setForm({ ...form, start_date: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">End Date</label>
            <input
              type="date"
              value={form.end_date}
              onChange={(e) => setForm({ ...form, end_date: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              required
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Reason for Leave</label>
            <textarea
              rows={2}
              value={form.reason}
              onChange={(e) => setForm({ ...form, reason: e.target.value })}
              placeholder="Brief reason..."
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              required
            />
          </div>

          {error && (
            <div className="sm:col-span-2 text-xs text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
              {error}
            </div>
          )}

          <div className="sm:col-span-2 flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50"
            >
              {submitting ? 'Submitting...' : 'Submit Leave Request'}
            </button>
          </div>
        </form>
      </div>

      {/* My Leave History */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5">
        <h3 className="text-sm font-semibold text-slate-900 mb-3">My Leave Applications</h3>
        {myLeaves.length === 0 ? (
          <p className="text-xs text-slate-400">No leave applications submitted yet.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {myLeaves.map((l) => (
              <div key={l.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="text-sm font-medium text-slate-900">
                    {l.leave_type} • <span className="text-slate-600">{l.start_date} to {l.end_date}</span>
                  </div>
                  <div className="text-xs text-slate-500">{l.reason || '-'}</div>
                  <div className="text-xs text-slate-500">
                    Contact: {l.contact_person_name || l.contact_info || '-'}
                    {l.contact_phone ? ` · ${l.contact_phone}` : ''}
                  </div>
                  <div className="text-xs text-slate-500">
                    Responsible person: {l.approver_name || l.approver_email || '-'}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={l.status} />
                  {l.status === 'Pending' && (
                    <button
                      type="button"
                      onClick={() => handleCancel(l.id)}
                      className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg"
                      title="Cancel Pending Leave"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

              </div>
            ))}
          </div>
        )}
      </div>

      {user.role === 'admin' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Complete Team Leave List</h3>
              <p className="mt-0.5 text-xs text-slate-500">Admin-only: filter the full team list by state and month</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={completeLeaveState}
                onChange={(event) => setCompleteLeaveState(event.target.value)}
                className="rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                aria-label="Filter team leaves by state"
              >
                <option value="all">All States</option>
                {teamStates.map((state) => (
                  <option key={state} value={state}>{state}</option>
                ))}
              </select>
              <select
                value={completeLeaveYear}
                onChange={(event) => setCompleteLeaveYear(event.target.value === 'all' ? 'all' : Number(event.target.value))}
                className="rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                aria-label="Filter team leaves by year"
              >
                <option value="all">All Years</option>
                {teamLeaveYears.map((year) => (
                  <option key={year} value={year}>{year}</option>
                ))}
              </select>
              <select
                value={completeLeaveMonth}
                onChange={(event) => setCompleteLeaveMonth(event.target.value === 'all' ? 'all' : Number(event.target.value))}
                className="rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                aria-label="Filter team leaves by month"
              >
                <option value="all">All Months</option>
                {MONTHS.map((month, index) => (
                  <option key={month} value={index + 1}>{month}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={downloadTeamLeaves}
                disabled={loadingAllTeamLeaves || filteredCompleteTeamLeaves.length === 0}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" /> Download Team List
              </button>
            </div>
          </div>
          {allTeamLeavesError ? (
            <p className="text-xs text-red-700" role="alert">{allTeamLeavesError}</p>
          ) : loadingAllTeamLeaves ? (
            <p className="text-xs text-slate-500" role="status">Loading complete leave list...</p>
          ) : filteredCompleteTeamLeaves.length === 0 ? (
            <p className="text-xs text-slate-400">No team leave applications match this filter.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredCompleteTeamLeaves.map((leave) => (
                <div key={leave.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div>
                    <div className="text-sm font-semibold text-slate-900">{leave.user_name}</div>
                    <div className="text-xs text-slate-600">
                      {leave.state}{leave.district ? ` · ${leave.district}` : ''}
                    </div>
                    <div className="text-xs text-slate-700">
                      {leave.leave_type} · {leave.start_date} to {leave.end_date}
                    </div>
                    <div className="text-xs text-slate-500">
                      Responsible: {leave.approver_name || leave.approver_email || '-'}
                    </div>
                  </div>
                  <StatusBadge status={leave.status} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Leave requests assigned to the selected responsible person */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Leave Requests Assigned to You
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={teamLeaveMonth}
                onChange={(event) => setTeamLeaveMonth(event.target.value === 'all' ? 'all' : Number(event.target.value))}
                className="rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                aria-label="Filter assigned leaves by month"
              >
                <option value="all">All Months</option>
                {MONTHS.map((month, index) => (
                  <option key={month} value={index + 1}>{month}</option>
                ))}
              </select>
              <div className="flex gap-1 bg-slate-100 p-1 rounded-xl">
                {['Pending', 'Approved', 'Rejected', 'All'].map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium ${
                      statusFilter === st ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {approvalError && (
            <p className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800" role="alert">
              {approvalError}
            </p>
          )}

          {filteredTeamLeaves.length === 0 ? (
            <p className="text-xs text-slate-400">No leave requests match this filter.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredTeamLeaves.map((l) => (
                <div key={l.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="text-sm font-semibold text-slate-900">
                      {l.user_name}
                    </div>
                    <div className="text-xs text-slate-700">
                      {l.leave_type} • {l.start_date} to {l.end_date}
                    </div>
                    <div className="text-xs text-slate-500">
                      Reason: {l.reason || '-'}
                    </div>
                    <div className="text-xs text-slate-500">
                      Contact: {l.contact_person_name || l.contact_info || '-'}
                      {l.contact_phone ? ` · ${l.contact_phone}` : ''}
                    </div>
                    <div className="text-xs text-slate-500">
                      Responsible person: {l.approver_name || l.approver_email || '-'}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <StatusBadge status={l.status} />
                    {l.status !== 'Approved' && (
                      <button
                        type="button"
                        onClick={() => handleAction(l.id, 'Approved')}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                      >
                        Approve
                      </button>
                    )}
                    {l.status !== 'Rejected' && (
                      <button
                        type="button"
                        onClick={() => handleAction(l.id, 'Rejected')}
                        className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-xs font-medium hover:bg-red-700"
                      >
                        Reject
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
      </div>
    </div>
  );
}