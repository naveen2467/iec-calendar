import { supabase } from '../lib/supabase';

const DEFAULT_PIN = '1234';

export const QUARTER_RANGES = {
  Q1: { label: 'Q1 (Jan – Mar)', start: '01-01', end: '03-31' },
  Q2: { label: 'Q2 (Apr – Jun)', start: '04-01', end: '06-30' },
  Q3: { label: 'Q3 (Jul – Sep)', start: '07-01', end: '09-30' },
  Q4: { label: 'Q4 (Oct – Dec)', start: '10-01', end: '12-31' }
};

const quarterlyGoalRequests = new Map();
const quarterReachLogRequests = new Map();

function shareInFlightRequest(requests, key, createRequest) {
  const existingRequest = requests.get(key);
  if (existingRequest) return existingRequest;

  const request = createRequest();
  requests.set(key, request);
  request.then(
    () => requests.delete(key),
    () => requests.delete(key)
  );
  return request;
}

// Verify the PIN, using the default PIN '1234' when no custom PIN exists.
export async function verifyUserPin(userEmail, enteredPin) {
  const email = userEmail.trim().toLowerCase();
  const cleanPin = String(enteredPin || '').trim();

  const { data, error } = await supabase
    .from('user_pins')
    .select('pin')
    .eq('user_email', email)
    .maybeSingle();

  if (error) throw error;

  const expectedPin = data?.pin || DEFAULT_PIN;
  return cleanPin === expectedPin;
}

// Update the PIN after successful login.
export async function updateUserPin(userEmail, newPin) {
  const email = userEmail.trim().toLowerCase();
  const { error } = await supabase
    .from('user_pins')
    .upsert(
      { user_email: email, pin: String(newPin).trim(), updated_at: new Date().toISOString() },
      { onConflict: 'user_email' }
    );
  if (error) throw error;
}

// Fetch saved goals for a specific quarter.
export async function fetchQuarterlyGoals(userEmail, year, quarter) {
  const email = userEmail.toLowerCase();
  const key = `${email}|${year}|${quarter}`;
  return shareInFlightRequest(quarterlyGoalRequests, key, async () => {
    const { data, error } = await supabase
      .from('quarterly_goals')
      .select('*')
      .eq('user_email', email)
      .eq('year', year)
      .eq('quarter', quarter);

    if (error) throw error;
    return data || [];
  });
}

// Fetch planned and actual daily log counts for quarter comparison.
export async function fetchQuarterLogSummary(userEmail, year, quarter) {
  const data = await fetchQuarterReachLogs(userEmail, year, quarter);
  const summary = {};
  data.forEach((row) => {
    if (row.plan_process_id) {
      if (!summary[row.plan_process_id]) summary[row.plan_process_id] = { planned: 0, actual: 0 };
      summary[row.plan_process_id].planned += 1;
    }
    if (row.actual_process_id) {
      if (!summary[row.actual_process_id]) summary[row.actual_process_id] = { planned: 0, actual: 0 };
      summary[row.actual_process_id].actual += 1;
    }
  });
  return summary;
}

export async function fetchQuarterReachLogs(userEmail, year, quarter) {
  const q = QUARTER_RANGES[quarter];
  const email = userEmail.toLowerCase();
  const key = `${email}|${year}|${quarter}`;
  return shareInFlightRequest(quarterReachLogRequests, key, async () => {
    const { data, error } = await supabase
      .from('daily_logs')
      .select('log_date, slot, plan_process_id, plan_block, plan_cluster, plan_gp, plan_school_name, plan_udise, plan_details, actual_process_id, actual_block, actual_cluster, actual_gp, actual_school_name, actual_udise')
      .eq('user_email', email)
      .gte('log_date', `${year}-${q.start}`)
      .lte('log_date', `${year}-${q.end}`);

    if (error) throw error;
    return data || [];
  });
}

// Save or update quarterly goals.
export async function saveQuarterlyGoals(user, year, quarter, items) {
  const rows = items.map((item) => ({
    user_email: user.email.toLowerCase(),
    user_name: user.name,
    state: user.state,
    district: user.district || null,
    year,
    quarter,
    process_id: item.process_id,
    process_name: item.process_name,
    process_type: item.process_type,
    target_count: Math.max(0, Number(item.target_count) || 0),
    updated_at: new Date().toISOString()
  }));

  if (rows.length === 0) return;

  const { error } = await supabase
    .from('quarterly_goals')
    .upsert(rows, { onConflict: 'user_email,year,quarter,process_id' });

  if (error) throw error;
}