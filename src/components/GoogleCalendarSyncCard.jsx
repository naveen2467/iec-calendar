import { useEffect, useState } from 'react';
import { CalendarDays, CheckCircle2, Unlink } from 'lucide-react';
import { getGoogleCalendarAuthUrl } from '../services/googleCalendarSync';

function getConnectionStorageKey(email) {
  return `iec_google_calendar_linked_v1:${email.toLowerCase()}`;
}

function getRedirectResult() {
  const result = new URLSearchParams(window.location.search).get('googleCalendar');
  return ['connected', 'disconnected', 'error'].includes(result) ? result : '';
}

export default function GoogleCalendarSyncCard({ user }) {
  const [redirectResult] = useState(getRedirectResult);
  const storageKey = getConnectionStorageKey(user.email);
  const [isConnected] = useState(() => (
    redirectResult === 'connected' ||
    (redirectResult !== 'disconnected' && localStorage.getItem(storageKey) === 'connected')
  ));
  const [notice] = useState(() => {
    if (redirectResult === 'connected') {
      return 'Google Calendar connected. Automatic sync is being set up.';
    }
    if (redirectResult === 'disconnected') {
      return 'Google Calendar disconnected. Existing Google events were kept.';
    }
    if (redirectResult === 'error') {
      return 'Google Calendar setup could not be completed. Check that the Google account email matches your app login.';
    }
    return '';
  });

  useEffect(() => {
    const url = new URL(window.location.href);
    if (redirectResult) {
      if (redirectResult === 'connected') {
        localStorage.setItem(storageKey, 'connected');
      } else if (redirectResult === 'disconnected') {
        localStorage.removeItem(storageKey);
      }
      url.searchParams.delete('googleCalendar');
      window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    }
  }, [redirectResult, storageKey]);

  const startAuthorization = (action) => {
    window.location.assign(getGoogleCalendarAuthUrl(user.email, action));
  };

  return (
    <section className="app-panel overflow-hidden p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <div className="rounded-xl bg-teal-50 p-2 text-teal-800">
          <CalendarDays className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-bold text-slate-900">Google Calendar Sync</h3>
            {isConnected && (
              <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2.5 py-1 text-[10px] font-semibold text-teal-800">
                <CheckCircle2 className="h-3 w-3" /> Connected
              </span>
            )}
          </div>
          {isConnected ? (
            <>
              <p className="mt-1 text-xs text-slate-600">
                Connected to {user.email}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                Plans, implementation and leave dates sync automatically, usually within a minute.
                Leave reason and contact details are not shared. The app is the source of truth;
                Google Calendar edits do not sync back. Reconnect if Google access is revoked.
              </p>
              <button
                type="button"
                onClick={() => startAuthorization('disconnect')}
                className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                <Unlink className="h-3.5 w-3.5" /> Disconnect
              </button>
              <button
                type="button"
                onClick={() => startAuthorization('connect')}
                className="ml-2 mt-3 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                Reconnect
              </button>
            </>
          ) : (
            <>
              <p className="mt-1 text-xs text-slate-600">
                Automatically sync your plans, implementation and leave dates. Use the same Google
                email as your app login.
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                Leave reason and contact details are not shared. Events already copied to Google
                Calendar stay there if removed from this app or disconnected. Google Calendar edits
                do not sync back to the app.
              </p>
              <button
                type="button"
                onClick={() => startAuthorization('connect')}
                className="mt-3 rounded-xl bg-[#14263A] px-3.5 py-2.5 text-xs font-semibold text-white transition hover:bg-[#1C344A]"
              >
                Connect Google Calendar
              </button>
            </>
          )}
        </div>
      </div>
      {notice && (
        <p className={`mt-3 rounded-lg px-3 py-2 text-xs ${
          redirectResult === 'error' ? 'bg-red-50 text-red-800' : 'bg-sky-50 text-sky-900'
        }`} role={redirectResult === 'error' ? 'alert' : 'status'}>
          {notice}
        </p>
      )}
    </section>
  );
}
