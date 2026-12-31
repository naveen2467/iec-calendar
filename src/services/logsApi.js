import { supabase } from '../lib/supabase';

const monthlyLogRequests = new Map();

function shareInFlightRequest(key, createRequest) {
  const existingRequest = monthlyLogRequests.get(key);
  if (existingRequest) return existingRequest;

  const request = createRequest();
  monthlyLogRequests.set(key, request);
  request.then(
    () => monthlyLogRequests.delete(key),
    () => monthlyLogRequests.delete(key)
  );
  return request;
}

function getDateRange(year, monthIndex) {
  if (monthIndex === 'all' || monthIndex === null || monthIndex === undefined) {
    return { start: `${year}-01-01`, end: `${year}-12-31` };
  }
  const mm = String(monthIndex + 1).padStart(2, '0');
  const lastDay = new Date(year, monthIndex + 1, 0).getDate();
  return {
    start: `${year}-${mm}-01`,
    end: `${year}-${mm}-${String(lastDay).padStart(2, '0')}`
  };
}

// Personal logs (monthly ya full year jab monthIndex === 'all')
export async function fetchMonthlyLogs(userEmail, year, monthIndex) {
  const { start, end } = getDateRange(year, monthIndex);
  const email = userEmail.toLowerCase();
  const key = `${email}|${start}|${end}`;
  return shareInFlightRequest(key, async () => {
    const { data, error } = await supabase
      .from('daily_logs')
      .select('*')
      .eq('user_email', email)
      .gte('log_date', start)
      .lte('log_date', end)
      .order('log_date', { ascending: true })
      .order('slot', { ascending: true });

    if (error) throw error;
    return data || [];
  });
}

export async function fetchUserLogsInRange(userEmail, startDate, endDate) {
  const { data, error } = await supabase
    .from('daily_logs')
    .select('*')
    .eq('user_email', userEmail.toLowerCase())
    .gte('log_date', startDate)
    .lte('log_date', endDate)
    .order('log_date', { ascending: true })
    .order('slot', { ascending: true });

  if (error) throw error;
  return data || [];
}

// Fetch team logs for an admin or state lead.
export async function fetchTeamLogs({
  year,
  monthIndex = 'all',
  state = '',
  district = '',
  userEmail = ''
}) {
  const { start, end } = getDateRange(year, monthIndex);

  let query = supabase
    .from('daily_logs')
    .select('*')
    .gte('log_date', start)
    .lte('log_date', end)
    .order('log_date', { ascending: false });

  if (state) query = query.eq('state', state);
  if (district) query = query.eq('district', district);
  if (userEmail) query = query.eq('user_email', userEmail.toLowerCase());

  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

// Save or update slot 1 or slot 2.
export async function saveDailyLog(payload) {
  const { data, error } = await supabase
    .from('daily_logs')
    .upsert(
      { ...payload, updated_at: new Date().toISOString() },
      { onConflict: 'user_email,log_date,slot' }
    )
    .select()
    .single();

  if (error) throw error;
  return data;
}

export async function saveDailyLogs(payloads) {
  if (!payloads.length) return [];
  const { data, error } = await supabase
    .from('daily_logs')
    .upsert(
      payloads.map((payload) => ({
        ...payload,
        updated_at: new Date().toISOString()
      })),
      { onConflict: 'user_email,log_date,slot' }
    )
    .select();

  if (error) throw error;
  return data;
}

export async function fetchProcessPlanDates(userEmail, processId, startDate, endDate, requiresUnit = true) {
  const { data, error } = await supabase
    .from('daily_logs')
    .select('log_date, plan_details, plan_block, plan_cluster, plan_gp, plan_school_name')
    .eq('user_email', userEmail.toLowerCase())
    .eq('plan_process_id', processId)
    .gte('log_date', startDate)
    .lte('log_date', endDate)
    .order('log_date', { ascending: true });

  if (error) throw error;
  return [...new Set((data || [])
    .filter((row) => !requiresUnit ||
      /^Unit:\s*.+?—\s*\S+/m.test(row.plan_details || '') ||
      Boolean(row.plan_block || row.plan_cluster || row.plan_gp || row.plan_school_name)
    )
    .map((row) => row.log_date))];
}

// Delete a slot.
export async function deleteDailyLog(userEmail, logDate, slot) {
  const { error } = await supabase
    .from('daily_logs')
    .delete()
    .eq('user_email', userEmail.toLowerCase())
    .eq('log_date', logDate)
    .eq('slot', slot);

  if (error) throw error;
}