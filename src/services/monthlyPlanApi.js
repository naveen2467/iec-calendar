import { supabase } from '../lib/supabase';

export async function fetchMonthlyPlanStatus(userEmail, year, monthIndex) {
  const { data, error } = await supabase
    .from('monthly_plan_status')
    .select('status, confirmed_at, updated_at')
    .eq('user_email', userEmail.toLowerCase())
    .eq('year', year)
    .eq('month', monthIndex + 1)
    .maybeSingle();

  if (error) throw error;
  return data;
}

export async function fetchLatestMonthlyPlanDraft(userEmail) {
  const { data, error } = await supabase
    .from('monthly_plan_status')
    .select('year, month, status, updated_at')
    .eq('user_email', userEmail.toLowerCase())
    .eq('status', 'draft')
    .order('updated_at', { ascending: false })
    .limit(1);

  if (error) throw error;
  return data?.[0] || null;
}

export async function saveMonthlyPlanStatus(user, year, monthIndex, status) {
  const { error } = await supabase
    .from('monthly_plan_status')
    .upsert({
      user_email: user.email.toLowerCase(),
      user_name: user.name,
      state: user.state,
      district: user.district || null,
      year,
      month: monthIndex + 1,
      status,
      updated_at: new Date().toISOString(),
      confirmed_at: status === 'confirmed' ? new Date().toISOString() : null
    }, { onConflict: 'user_email,year,month' });

  if (error) throw error;
}
