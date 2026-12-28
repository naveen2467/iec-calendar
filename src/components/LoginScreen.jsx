import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, CalendarDays, ChevronDown, Eye, EyeOff, RefreshCw } from 'lucide-react';
import { verifyUserPin } from '../services/quarterlyApi';

export default function LoginScreen({ teamMembers = [], loadingMeta, onRefreshMeta, onLogin }) {
  const [selectedState, setSelectedState] = useState('');
  const [selectedEmail, setSelectedEmail] = useState('');
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const states = useMemo(() => {
    return [...new Set(teamMembers.map((m) => m.state).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b)
    );
  }, [teamMembers]);

  const stateMembers = useMemo(() => {
    if (!selectedState) return [];
    return teamMembers
      .filter((m) => m.state === selectedState)
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [teamMembers, selectedState]);

  // Prefer Uttar Pradesh, otherwise select the first available state.
  useEffect(() => {
    if (!selectedState && states.length > 0) {
      const defaultSt = states.includes('Uttar Pradesh') ? 'Uttar Pradesh' : states[0];
      queueMicrotask(() => setSelectedState(defaultSt));
    }
  }, [states, selectedState]);

  // Select the first team member whenever the state changes.
  useEffect(() => {
    const nextEmail = stateMembers.length > 0
      ? (stateMembers.some((m) => m.email === selectedEmail) ? selectedEmail : stateMembers[0].email)
      : '';
    if (nextEmail !== selectedEmail) {
      queueMicrotask(() => setSelectedEmail(nextEmail));
    }
  }, [stateMembers, selectedEmail]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const member = stateMembers.find((m) => m.email === selectedEmail);
    if (!member) {
      setError('Please select a state and team member.');
      return;
    }
    if (!pin.trim()) {
      setError('Enter an access PIN (default: 1234).');
      return;
    }

    setSubmitting(true);
    try {
      const isValid = await verifyUserPin(member.email, pin);
      if (!isValid) {
        setError('Wrong PIN. Try again.');
        setSubmitting(false);
        return;
      }
      onLogin(member);
    } catch (err) {
      setError(err.message || 'An error occurred during sign in.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden p-4 sm:p-8">
      <div className="pointer-events-none absolute -left-28 -top-28 h-80 w-80 rounded-full bg-teal-200/30 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-40 -right-20 h-96 w-96 rounded-full bg-sky-200/30 blur-3xl" />
      <div className="relative grid w-full max-w-5xl overflow-hidden rounded-[30px] border border-white/80 bg-white shadow-[0_30px_90px_-42px_rgba(20,38,58,0.3)] lg:grid-cols-[1.05fr_0.95fr]">
        <aside className="n-dark-surface relative flex min-h-[250px] flex-col justify-between overflow-hidden p-6 text-white sm:p-9 lg:min-h-[620px] lg:p-11">
          <div className="absolute -right-20 top-24 h-64 w-64 rounded-full border border-white/10" />
          <div className="absolute -right-8 top-36 h-40 w-40 rounded-full border border-white/10" />
          <div className="relative z-10 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/15">
                <CalendarDays className="h-5 w-5 text-teal-200" />
              </span>
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.18em] text-white/80">IEC Workspace</p>
                <p className="mt-0.5 text-[11px] text-white/50">Field work, organized.</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onRefreshMeta}
              disabled={loadingMeta}
              title="Sync Team List from Google Sheet"
              aria-label="Refresh team list"
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-white/70 transition hover:bg-white/12 hover:text-white disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${loadingMeta ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <div className="relative z-10 mt-10 lg:mt-0">
            <p className="app-eyebrow text-teal-200">PLANNING · GOALS · IMPLEMENTATION</p>
            <h1 className="mt-4 max-w-md text-3xl font-bold leading-tight tracking-tight text-white sm:text-4xl">
              IEC-Work Calendar
            </h1>
            <p className="mt-4 max-w-md text-sm leading-6 text-slate-200/75">
              Plan your quarter, organize monthly work, and keep implementation progress in one place.
            </p>
          </div>

          <div className="relative z-10 mt-8 flex flex-wrap gap-2">
            {['Quarterly plans', 'Daily work', 'Team progress'].map((item) => (
              <span key={item} className="rounded-full border border-white/12 bg-white/5 px-3 py-1.5 text-[11px] font-medium text-slate-200/80">
                {item}
              </span>
            ))}
          </div>
        </aside>

        <form onSubmit={handleSubmit} className="flex flex-col justify-center gap-5 p-6 sm:p-9 lg:p-11">
          <div>
            <p className="app-eyebrow">Secure team access</p>
            <h2 className="mt-2 text-2xl font-bold tracking-tight text-[#14263A]">Welcome back</h2>
            <p className="mt-1 text-sm text-slate-500">Choose your state and profile to continue.</p>
          </div>

          <div>
            <label htmlFor="login-state" className="mb-1.5 block text-xs font-semibold text-slate-700">
              State
            </label>
            <div className="relative">
              <select
                id="login-state"
                value={selectedState}
                onChange={(e) => setSelectedState(e.target.value)}
                disabled={loadingMeta || states.length === 0}
                className="n-input appearance-none pr-10 font-medium"
              >
                {states.length === 0 ? (
                  <option value="">{loadingMeta ? 'Loading states...' : 'No states found'}</option>
                ) : (
                  states.map((st) => <option key={st} value={st}>{st}</option>)
                )}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            </div>
          </div>

          <div>
            <label htmlFor="login-member" className="mb-1.5 block text-xs font-semibold text-slate-700">
              Team member
            </label>
            <div className="relative">
              <select
                id="login-member"
                value={selectedEmail}
                onChange={(e) => setSelectedEmail(e.target.value)}
                disabled={loadingMeta || stateMembers.length === 0}
                className="n-input appearance-none bg-slate-50 pr-10 font-medium"
              >
                {stateMembers.length === 0 ? (
                  <option value="">Select state first</option>
                ) : (
                  stateMembers.map((m) => <option key={m.email} value={m.email}>{m.name}</option>)
                )}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            </div>
          </div>

          <div>
            <label htmlFor="login-pin" className="mb-1.5 block text-xs font-semibold text-slate-700">
              Access PIN
            </label>
            <div className="relative">
              <input
                id="login-pin"
                type={showPin ? 'text' : 'password'}
                inputMode="numeric"
                maxLength={6}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                placeholder="Enter your PIN"
                className="n-input pr-12 tracking-[0.25em] placeholder:tracking-normal"
                required
              />
              <button
                type="button"
                onClick={() => setShowPin((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                aria-label="Toggle PIN visibility"
              >
                {showPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800" role="alert">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || loadingMeta || !selectedEmail}
            className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#14263A] px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-slate-900/10 transition hover:bg-[#1C344A] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? 'Signing in...' : 'Continue'}
            <ArrowRight className="h-4 w-4" />
          </button>
          <p className="text-center text-[11px] text-slate-400">
            Your access PIN keeps your account private on this device.
          </p>
        </form>
      </div>
    </div>
  );
}