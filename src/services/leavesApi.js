import { supabase } from '../lib/supabase';

export async function fetchUserLeaves(userEmail) {
  const { data, error } = await supabase
    .from('leave_applications')
    .select('*')
    .eq('user_email', userEmail.toLowerCase())
    .order('start_date', { ascending: false });

  if (error) throw error;
  return data || [];
}

export async function fetchTeamLeaves(approverEmail) {
  const { data, error } = await supabase
    .from('leave_applications')
    .select('*')
    .eq('approver_email', approverEmail.toLowerCase())
    .order('applied_at', { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function fetchAllLeaves() {
  const pageSize = 1000;
  const leaves = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase
      .from('leave_applications')
      .select('*')
      .order('start_date', { ascending: false })
      .range(from, from + pageSize - 1);
    if (error) throw error;
    leaves.push(...(data || []));
    if (!data || data.length < pageSize) return leaves;
  }
}

export async function submitLeaveApplication(payload) {
  const { data, error } = await supabase
    .from('leave_applications')
    .insert({ ...payload, status: 'Pending' })
    .select()
    .single();

  if (error) {
    if (/approver_email|responsibil|column .* does not exist/i.test(error.message || '')) {
      throw new Error(
        'Leave responsibility fields are not available yet. Apply the leave database migration, then submit again.'
      );
    }
    throw error;
  }
  return data;
}

export async function updateLeaveStatus(leaveId, status, approverEmail) {
  const { data, error } = await supabase
    .from('leave_applications')
    .update({
      status,
      approved_by_email: approverEmail.toLowerCase(),
      approved_at: new Date().toISOString()
    })
    .eq('id', leaveId)
    .eq('approver_email', approverEmail.toLowerCase())
    .select()
    .single();

  if (error) throw error;
  return data;
}

export async function deleteLeaveApplication(leaveId) {
  const { error } = await supabase
    .from('leave_applications')
    .delete()
    .eq('id', leaveId);

  if (error) throw error;
}