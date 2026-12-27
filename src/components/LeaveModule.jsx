import { useEffect, useMemo, useState, useCallback } from 'react';
import { PlusCircle, CheckCircle2, XCircle, Clock, Trash2 } from 'lucide-react';
import {
  submitLeaveApplication,
  fetchTeamLeaves,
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
      .filter((member) => member.email && member.name)
      .sort((a, b) => a.name.localeCompare(b.name)),
    [teamMembers]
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
  const [approvalError, setApprovalError] = useState('');
  const [statusFilter, setStatusFilter] = useState('Pending');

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

  const filteredTeamLeaves =
    statusFilter === 'All'
      ? teamLeaves
      : teamLeaves.filter((l) => l.status === statusFilter);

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
                  {member.name}{member.district ? ` (${member.district})` : ''}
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

      {/* Leave requests assigned to the selected responsible person */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Leave Requests Assigned to You
            </h3>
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
                      {l.user_name}{' '}
                      <span className="text-xs font-normal text-slate-500">
                        ({l.state}{l.district ? ` - ${l.district}` : ''})
                      </span>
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