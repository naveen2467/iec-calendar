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

export async function submitLeaveApplication(payload) {
  const { data, error } = await supabase
    .from('leave_applications')
    .insert({ ...payload, status: 'Pending' })
    .select()
    .single();

  if (error) throw error;
  return data;
}

export async function updateLeaveStatus(leaveId, status, approverEmail) {
  const { data, error } = await supabase
    .from('leave_applications')
    .update({ status })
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