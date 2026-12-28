const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;

function getAuthEndpoint() {
  if (!supabaseUrl) {
    throw new Error('Supabase configuration is missing.');
  }
  return `${supabaseUrl.replace(/\/$/, '')}/functions/v1/google-calendar-auth`;
}

export function getGoogleCalendarAuthUrl(email, action = 'connect') {
  const url = new URL(getAuthEndpoint());
  url.searchParams.set('action', action);
  url.searchParams.set('email', email.trim().toLowerCase());
  return url.toString();
}
