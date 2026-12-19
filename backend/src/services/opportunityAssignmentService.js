import { supabase } from '../config/supabase.js';

export const ADMIN_FULL_ACCESS_ROLES = ['admin', 'super_admin', 'administrator', 'superadmin', 'root'];

export const PORTAL_STAFF_ROLES = [
  'hr',
  'team_member',
  'team',
  'manager',
  'project_manager',
  'marketing_lead',
  'tech_lead',
  'ai_specialist',
  'qa_lead',
  'lead',
  'core',
  'user',
];

export const isAdminRole = (role) => {
  return ADMIN_FULL_ACCESS_ROLES.includes(String(role || '').toLowerCase().trim());
};

const isUuid = (val) => {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(val || '').trim());
};

export const isMissingAssignmentsTableError = (err) => {
  if (!err) return false;
  const code = String(err.code || '').toUpperCase();
  const msg = String(err.message || err.details || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('could not find the table') ||
    msg.includes('does not exist') ||
    msg.includes('relation "public.opportunity_assignments"') ||
    msg.includes('relation "opportunity_assignments"')
  );
};

// Per-user in-memory assignment cache (60s TTL for ultra-low Supabase egress)
const userAssignmentCache = new Map();
const CACHE_TTL_MS = 60 * 1000;

export const invalidateOpportunityAssignmentCache = (userAccountId = null) => {
  if (!userAccountId) {
    userAssignmentCache.clear();
    return;
  }
  userAssignmentCache.delete(String(userAccountId));
};

/**
 * Resolves the authoritative user_accounts.id UUID from decoded JWT req.user.
 */
export const resolveUserAccountId = async (user) => {
  if (!user || !supabase) return null;

  if (user.id && isUuid(user.id) && !String(user.id).startsWith('admin_')) {
    return String(user.id);
  }

  if (user.team_member_id && isUuid(user.team_member_id)) {
    try {
      const { data, error } = await supabase
        .from('user_accounts')
        .select('id')
        .eq('team_member_id', user.team_member_id)
        .maybeSingle();
      if (!error && data?.id) return String(data.id);
    } catch (_) {}
  }

  if (user.email) {
    try {
      const { data, error } = await supabase
        .from('user_accounts')
        .select('id')
        .ilike('email', String(user.email).trim().toLowerCase())
        .maybeSingle();
      if (!error && data?.id) return String(data.id);
    } catch (_) {}
  }

  return null;
};

/**
 * Returns array of assigned opportunity IDs for the logged-in Team/HR/Portal user.
 * Admins do not call this filter; non-admins with 0 assignments get [].
 */
export const getAssignedOpportunityIdsForUser = async (user) => {
  if (!user) return [];
  if (isAdminRole(user.role)) return null; // null signifies unrestricted admin access

  const userAccountId = await resolveUserAccountId(user);
  if (!userAccountId || !supabase) return [];

  const cached = userAssignmentCache.get(userAccountId);
  const now = Date.now();
  if (cached && now - cached.ts < CACHE_TTL_MS) {
    return cached.ids;
  }

  try {
    const { data, error } = await supabase
      .from('opportunity_assignments')
      .select('opportunity_id')
      .eq('user_account_id', userAccountId);

    if (error) {
      if (isMissingAssignmentsTableError(error)) {
        return [];
      }
      console.warn('[opportunityAssignmentService] getAssignedOpportunityIdsForUser error:', error.message);
      return [];
    }

    const ids = (data || []).map((row) => String(row.opportunity_id)).filter(Boolean);
    userAssignmentCache.set(userAccountId, { ids, ts: now });
    return ids;
  } catch (err) {
    console.warn('[opportunityAssignmentService] exception:', err.message);
    return [];
  }
};

/**
 * Checks whether the current user has permission to manage a specific opportunity.
 */
export const isUserAssignedToOpportunity = async (user, opportunityId) => {
  if (!user || !opportunityId) return false;
  if (isAdminRole(user.role)) return true;

  const assignedIds = await getAssignedOpportunityIdsForUser(user);
  if (!Array.isArray(assignedIds) || assignedIds.length === 0) return false;

  const target = String(opportunityId).trim();
  const targetClean = target.replace(/^op_/, '');
  return assignedIds.some((id) => id === target || id.replace(/^op_/, '') === targetClean);
};

/**
 * Batch lookup of assigned user_account_ids per opportunity ID (single query for Admin cards).
 * Returns Map<opportunityId, string[]>
 */
export const getAssignmentsMapForOpportunities = async (opportunityIds = []) => {
  const map = new Map();
  const cleanIds = Array.isArray(opportunityIds) ? opportunityIds.filter(Boolean) : [];
  if (cleanIds.length === 0 || !supabase) return map;

  try {
    const { data, error } = await supabase
      .from('opportunity_assignments')
      .select('opportunity_id, user_account_id')
      .in('opportunity_id', cleanIds);

    if (error) {
      if (!isMissingAssignmentsTableError(error)) {
        console.warn('[opportunityAssignmentService] batch map error:', error.message);
      }
      return map;
    }

    for (const row of data || []) {
      const oppId = String(row.opportunity_id);
      const list = map.get(oppId) || [];
      list.push(String(row.user_account_id));
      map.set(oppId, list);
    }
    return map;
  } catch (err) {
    console.warn('[opportunityAssignmentService] batch map exception:', err.message);
    return map;
  }
};

/**
 * Returns full assignee records for a single opportunity.
 */
export const getAssignmentsForOpportunity = async (opportunityId) => {
  if (!opportunityId || !supabase) return [];

  const { data, error } = await supabase
    .from('opportunity_assignments')
    .select('id, opportunity_id, user_account_id, assigned_by, created_at')
    .eq('opportunity_id', opportunityId);

  if (error) {
    if (isMissingAssignmentsTableError(error)) {
      return [];
    }
    throw new Error(error.message);
  }

  return data || [];
};

/**
 * Replaces assignments for an opportunity (many-to-many).
 */
export const setAssignmentsForOpportunity = async (opportunityId, userAccountIds = [], assignedBy = 'admin@zenemoo.in') => {
  if (!opportunityId) throw new Error('Opportunity ID is required');
  if (!supabase) throw new Error('Supabase client is not configured');

  const uniqueUserIds = Array.from(
    new Set(
      (Array.isArray(userAccountIds) ? userAccountIds : [])
        .map((id) => String(id || '').trim())
        .filter((id) => isUuid(id))
    )
  );

  // First read existing assignments to detect missing table and compute minimal diff
  const { data: existingRows, error: fetchErr } = await supabase
    .from('opportunity_assignments')
    .select('id, user_account_id')
    .eq('opportunity_id', opportunityId);

  if (fetchErr) {
    if (isMissingAssignmentsTableError(fetchErr)) {
      throw new Error(
        'Database table public.opportunity_assignments is not created yet. Please run backend/src/database/opportunity_assignments_schema.sql in Supabase SQL Editor first.'
      );
    }
    throw new Error(fetchErr.message);
  }

  const existingIds = new Set((existingRows || []).map((r) => String(r.user_account_id)));
  const desiredIds = new Set(uniqueUserIds);

  const toRemove = [...existingIds].filter((id) => !desiredIds.has(id));
  const toAdd = uniqueUserIds.filter((id) => !existingIds.has(id));

  if (toRemove.length > 0) {
    const { error: delErr } = await supabase
      .from('opportunity_assignments')
      .delete()
      .eq('opportunity_id', opportunityId)
      .in('user_account_id', toRemove);
    if (delErr) throw new Error(delErr.message);
  }

  if (toAdd.length > 0) {
    const nowIso = new Date().toISOString();
    const insertRows = toAdd.map((uid) => ({
      opportunity_id: opportunityId,
      user_account_id: uid,
      assigned_by: String(assignedBy || 'admin@zenemoo.in'),
      created_at: nowIso,
      updated_at: nowIso,
    }));

    const { error: insErr } = await supabase
      .from('opportunity_assignments')
      .insert(insertRows);
    if (insErr) throw new Error(insErr.message);
  }

  // Clear assignment cache for affected users (and clear all to stay consistent)
  invalidateOpportunityAssignmentCache();

  return uniqueUserIds;
};
