import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, ChevronDown, Eye, EyeOff, RefreshCw } from 'lucide-react';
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
    <div className="min-h-screen bg-dot-light flex items-center justify-center p-4">
      <div className="w-full max-w-[420px] bg-white rounded-[28px] shadow-[0_14px_40px_rgba(0,0,0,0.08)] border border-zinc-200/80 overflow-hidden">
        {/* Top Dark Dot-Matrix Header */}
        <div className="n-dark-surface px-6 pt-6 pb-7 text-white relative">
          <div className="flex items-center justify-end">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onRefreshMeta}
                disabled={loadingMeta}
                title="Sync Team List from Google Sheet"
                className="p-1.5 rounded-full text-zinc-400 hover:text-white hover:bg-zinc-800 transition disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingMeta ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          <h1 className="font-dot text-[28px] sm:text-[31px] font-bold tracking-[0.06em] text-white mt-5 leading-tight">
            IEC-Work Calendar
          </h1>
          <p className="font-mono-tech text-[11px] tracking-[0.16em] text-zinc-400 mt-2 uppercase">
            PLANNING • GOALS • IMPLEMENTATION
          </p>
        </div>

        {/* Bottom White Form */}
        <form onSubmit={handleSubmit} className="p-6 space-y-5 bg-white">
          {/* STATE */}
          <div>
            <label className="block font-mono-tech text-[11px] font-bold tracking-[0.14em] text-zinc-500 uppercase mb-2">
              STATE
            </label>
            <div className="relative">
              <select
                value={selectedState}
                onChange={(e) => setSelectedState(e.target.value)}
                disabled={loadingMeta || states.length === 0}
                className="w-full appearance-none rounded-2xl border border-zinc-300 focus:border-zinc-950 focus:outline-none bg-white px-4 py-3.5 pr-10 text-sm font-medium text-zinc-900 transition"
              >
                {states.length === 0 ? (
                  <option value="">{loadingMeta ? 'Loading states...' : 'No states found'}</option>
                ) : (
                  states.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))
                )}
              </select>
              <ChevronDown className="w-4 h-4 text-zinc-500 pointer-events-none absolute right-4 top-1/2 -translate-y-1/2" />
            </div>
          </div>

          {/* TEAM MEMBER */}
          <div>
            <label className="block font-mono-tech text-[11px] font-bold tracking-[0.14em] text-zinc-500 uppercase mb-2">
              TEAM MEMBER
            </label>
            <div className="relative">
              <select
                value={selectedEmail}
                onChange={(e) => setSelectedEmail(e.target.value)}
                disabled={loadingMeta || stateMembers.length === 0}
                className="w-full appearance-none rounded-2xl border border-zinc-200 focus:border-zinc-950 focus:outline-none bg-zinc-50/60 px-4 py-3.5 pr-10 text-sm font-medium text-zinc-900 transition"
              >
                {stateMembers.length === 0 ? (
                  <option value="">Select state first</option>
                ) : (
                  stateMembers.map((m) => (
                    <option key={m.email} value={m.email}>
                      {m.name}
                    </option>
                  ))
                )}
              </select>
              <ChevronDown className="w-4 h-4 text-zinc-500 pointer-events-none absolute right-4 top-1/2 -translate-y-1/2" />
            </div>
          </div>

          {/* ACCESS PIN */}
          <div>
            <label className="block font-mono-tech text-[11px] font-bold tracking-[0.14em] text-zinc-500 uppercase mb-2">
              ACCESS PIN
            </label>
            <div className="relative">
              <input
                type={showPin ? 'text' : 'password'}
                inputMode="numeric"
                maxLength={6}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                placeholder="• • • •"
                className="w-full rounded-2xl border border-zinc-200 focus:border-zinc-950 focus:outline-none bg-zinc-50/60 px-4 py-3.5 pr-11 text-sm tracking-[0.35em] text-zinc-900 placeholder:text-zinc-400 transition"
                required
              />
              <button
                type="button"
                onClick={() => setShowPin((prev) => !prev)}
                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 p-1"
                aria-label="Toggle PIN visibility"
              >
                {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5">
              {error}
            </div>
          )}

          {/* SIGN IN BUTTON */}
          <button
            type="submit"
            disabled={submitting || loadingMeta || !selectedEmail}
            className="w-full rounded-full bg-[#111111] hover:bg-black text-white py-3.5 px-6 font-mono-tech text-xs font-bold tracking-[0.16em] uppercase inline-flex items-center justify-center gap-2 shadow-md transition disabled:opacity-50"
          >
            <ArrowRight className="w-4 h-4" />
            {submitting ? 'SIGNING IN...' : 'SIGN IN'}
          </button>
        </form>
      </div>
    </div>
  );
}