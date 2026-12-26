import crypto from 'crypto';
import { supabase } from '../config/supabase.js';
import { queryAllBatched } from '../services/supabaseService.js';
import { sanitizePostgrestFilter } from '../utils/postgrestSanitizer.js';

/**
 * Helper: Generates a system-level human-readable member code (e.g. MEM-A1B2-C3D4).
 */
const generateMemberCode = () => {
  const p1 = crypto.randomBytes(2).toString('hex').toUpperCase();
  const p2 = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `MEM-${p1}-${p2}`;
};

/**
 * Helper: Resolves authenticated talent registration and verifies "Vendor / Agency" role.
 */
export const getAuthenticatedVendor = async (req) => {
  const email = req.talentEmail;
  if (!email) {
    return { error: 'Unauthenticated talent user', status: 401 };
  }

  if (!supabase) {
    return { error: 'Database connection unavailable', status: 500 };
  }

  const { data: vendor, error } = await supabase
    .from('talent_registrations')
    .select('id, full_name, email, primary_role, registration_code, status, team_invite_token, team_invite_active')
    .ilike('email', email)
    .maybeSingle();

  if (error) {
    console.error('[Vendor Verification Error]:', error.message);
    return { error: 'Database query error during vendor verification', status: 500 };
  }

  if (!vendor) {
    return { error: 'No talent profile found for authenticated session', status: 404 };
  }

  if (vendor.primary_role === 'Individual Participant') {
    return {
      error: 'Access restricted: Team management is not available for Individual Participant profiles.',
      status: 403,
      isAllowed: false,
    };
  }

  return { vendor, isAllowed: true };
};

/**
 * GET /api/talent-hub/team/status
 * Retrieves vendor team overview status, invite token, and statistics.
 */
export const getVendorTeamStatus = async (req, res) => {
  try {
    const authResult = await getAuthenticatedVendor(req);
    if (authResult.error) {
      return res.status(authResult.status).json({
        success: false,
        message: authResult.error,
        isAllowed: false,
      });
    }

    const { vendor } = authResult;

    // Fetch team member statistics
    const { data: members, error: countErr } = await supabase
      .from('talent_team_members')
      .select('id, status, created_at')
      .eq('vendor_registration_id', vendor.id)
      .is('deleted_at', null);

    if (countErr) {
      console.error('[Vendor Team Stats Error]:', countErr.message);
    }

    const memberList = members || [];
    const totalMembers = memberList.length;
    const activeMembers = memberList.filter((m) => m.status === 'active').length;

    // Recently added in last 30 days
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const recentlyAdded = memberList.filter((m) => m.created_at >= thirtyDaysAgo).length;

    // If vendor doesn't have an invite token yet, generate one automatically
    let inviteToken = vendor.team_invite_token;
    if (!inviteToken) {
      inviteToken = crypto.randomBytes(12).toString('hex');
      await supabase
        .from('talent_registrations')
        .update({
          team_invite_token: inviteToken,
          team_invite_active: true,
          updated_at: new Date().toISOString(),
        })
        .eq('id', vendor.id);
    }

    return res.json({
      success: true,
      isVendor: true,
      vendor: {
        id: vendor.id,
        fullName: vendor.full_name,
        registrationCode: vendor.registration_code,
        primaryRole: vendor.primary_role,
      },
      stats: {
        totalMembers,
        activeMembers,
        recentlyAdded,
      },
      invite: {
        token: inviteToken,
        isActive: vendor.team_invite_active !== false,
      },
    });
  } catch (err) {
    console.error('[getVendorTeamStatus Error]:', err);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
};

/**
 * GET /api/talent-hub/team/members
 * Retrieves paginated, searchable list of team members belonging to the authenticated Vendor.
 */
export const getVendorTeamMembers = async (req, res) => {
  try {
    const authResult = await getAuthenticatedVendor(req);
    if (authResult.error) {
      return res.status(authResult.status).json({ success: false, message: authResult.error });
    }

    const { vendor } = authResult;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(5, parseInt(req.query.limit, 10) || 20));
    const searchQuery = (req.query.q || '').trim();
    const statusFilter = (req.query.status || 'all').trim().toLowerCase();

    const from = (page - 1) * limit;
    const to = from + limit - 1;

    let query = supabase
      .from('talent_team_members')
      .select('*', { count: 'exact' })
      .eq('vendor_registration_id', vendor.id)
      .is('deleted_at', null);

    if (statusFilter && statusFilter !== 'all') {
      query = query.eq('status', statusFilter);
    }

    if (searchQuery) {
      const cleanSearch = sanitizePostgrestFilter(searchQuery);
      if (cleanSearch) {
        query = query.or(
          `full_name.ilike.%${cleanSearch}%,email.ilike.%${cleanSearch}%,phone.ilike.%${cleanSearch}%,member_code.ilike.%${cleanSearch}%,city_district.ilike.%${cleanSearch}%,state.ilike.%${cleanSearch}%`
        );
      }
    }

    query = query.order('created_at', { ascending: false }).range(from, to);

    const { data: members, count, error } = await query;

    if (error) {
      console.error('[getVendorTeamMembers Query Error]:', error.message);
      return res.status(500).json({ success: false, message: 'Failed to retrieve team members' });
    }

    const totalCount = count || 0;
    const totalPages = Math.ceil(totalCount / limit) || 1;

    return res.json({
      success: true,
      members: members || [],
      pagination: {
        page,
        limit,
        totalCount,
        totalPages,
        hasMore: page < totalPages,
      },
    });
  } catch (err) {
    console.error('[getVendorTeamMembers Error]:', err);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
};

/**
 * POST /api/talent-hub/team/members
 * Creates a team member manually under the authenticated Vendor.
 */
export const addVendorTeamMemberManual = async (req, res) => {
  try {
    const authResult = await getAuthenticatedVendor(req);
    if (authResult.error) {
      return res.status(authResult.status).json({ success: false, message: authResult.error });
    }

    const { vendor } = authResult;
    const {
      full_name,
      email,
      phone,
      country_code,
      gender,
      state,
      city_district,
      languages,
      preferred_contact,
      availability,
      skills_notes,
    } = req.body;

    if (!full_name || !full_name.trim()) {
      return res.status(400).json({ success: false, message: 'Full Name is required.' });
    }

    // Global duplicate email check across all active team members
    const normalizedEmail = (email || '').trim().toLowerCase();
    if (normalizedEmail) {
      const { data: existing } = await supabase
        .from('talent_team_members')
        .select('id, full_name')
        .ilike('email', normalizedEmail)
        .is('deleted_at', null)
        .maybeSingle();

      if (existing) {
        return res.status(409).json({
          success: false,
          message: 'This email is already registered as a team member. A person can only belong to one team.',
        });
      }
    }

    const memberPayload = {
      vendor_registration_id: vendor.id,
      member_code: generateMemberCode(),
      full_name: full_name.trim(),
      email: normalizedEmail || null,
      phone: (phone || '').trim() || null,
      country_code: (country_code || '+91').trim(),
      gender: gender || 'Not Specified',
      state: (state || '').trim() || null,
      city_district: (city_district || '').trim() || null,
      languages: Array.isArray(languages) ? languages : typeof languages === 'string' && languages.trim() ? [languages.trim()] : [],
      preferred_contact: preferred_contact || 'WhatsApp',
      availability: availability || 'Immediately',
      skills_notes: (skills_notes || '').trim() || null,
      status: 'active',
      source: 'manual',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const { data: newMember, error } = await supabase
      .from('talent_team_members')
      .insert(memberPayload)
      .select()
      .single();

    if (error) {
      console.error('[addVendorTeamMemberManual Error]:', error.message);
      if (error.code === '23505' || error.message?.includes('uq_talent_team_members') || error.message?.includes('duplicate key')) {
        return res.status(409).json({
          success: false,
          message: 'This email is already registered as a team member. A person can only belong to one team.',
        });
      }
      return res.status(500).json({ success: false, message: 'Failed to create team member record' });
    }

    return res.json({
      success: true,
      message: 'Team member added successfully!',
      member: newMember,
    });
  } catch (err) {
    console.error('[addVendorTeamMemberManual Catch Error]:', err);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
};

/**
 * PUT /api/talent-hub/team/members/:id
 * Updates an existing team member belonging to the authenticated Vendor.
 */
export const updateVendorTeamMember = async (req, res) => {
  try {
    const authResult = await getAuthenticatedVendor(req);
    if (authResult.error) {
      return res.status(authResult.status).json({ success: false, message: authResult.error });
    }

    const { vendor } = authResult;
    const { id } = req.params;

    if (!id) {
      return res.status(400).json({ success: false, message: 'Member ID parameter is required' });
    }

    // Verify ownership
    const { data: existing, error: findErr } = await supabase
      .from('talent_team_members')
      .select('id, vendor_registration_id')
      .eq('id', id)
      .is('deleted_at', null)
      .maybeSingle();

    if (findErr || !existing) {
      return res.status(404).json({ success: false, message: 'Team member record not found' });
    }

    if (existing.vendor_registration_id !== vendor.id) {
      return res.status(403).json({ success: false, message: 'Unauthorized to modify this team member' });
    }

    const {
      full_name,
      email,
      phone,
      country_code,
      gender,
      state,
      city_district,
      languages,
      preferred_contact,
      availability,
      skills_notes,
      status,
    } = req.body;

    // Global duplicate email check if email is changed
    const normalizedEmail = email !== undefined ? (email || '').trim().toLowerCase() : undefined;
    if (normalizedEmail) {
      const { data: existing } = await supabase
        .from('talent_team_members')
        .select('id')
        .ilike('email', normalizedEmail)
        .neq('id', id)
        .is('deleted_at', null)
        .maybeSingle();

      if (existing) {
        return res.status(409).json({
          success: false,
          message: 'This email is already registered as a team member. A person can only belong to one team.',
        });
      }
    }

    const updatePayload = {
      updated_at: new Date().toISOString(),
    };

    if (full_name !== undefined) updatePayload.full_name = full_name.trim();
    if (email !== undefined) updatePayload.email = normalizedEmail || null;
    if (phone !== undefined) updatePayload.phone = (phone || '').trim() || null;
    if (country_code !== undefined) updatePayload.country_code = country_code.trim();
    if (gender !== undefined) updatePayload.gender = gender;
    if (state !== undefined) updatePayload.state = (state || '').trim() || null;
    if (city_district !== undefined) updatePayload.city_district = (city_district || '').trim() || null;
    if (languages !== undefined) {
      updatePayload.languages = Array.isArray(languages) ? languages : typeof languages === 'string' && languages.trim() ? [languages.trim()] : [];
    }
    if (preferred_contact !== undefined) updatePayload.preferred_contact = preferred_contact;
    if (availability !== undefined) updatePayload.availability = availability;
    if (skills_notes !== undefined) updatePayload.skills_notes = skills_notes;
    if (status !== undefined) updatePayload.status = status;

    const { data: updatedMember, error: updateErr } = await supabase
      .from('talent_team_members')
      .update(updatePayload)
      .eq('id', id)
      .select()
      .single();

    if (updateErr) {
      console.error('[updateVendorTeamMember Error]:', updateErr.message);
      if (updateErr.code === '23505' || updateErr.message?.includes('uq_talent_team_members') || updateErr.message?.includes('duplicate key')) {
        return res.status(409).json({
          success: false,
          message: 'This email is already registered as a team member. A person can only belong to one team.',
        });
      }
      return res.status(500).json({ success: false, message: 'Failed to update team member' });
    }

    return res.json({
      success: true,
      message: 'Team member updated successfully',
      member: updatedMember,
    });
  } catch (err) {
    console.error('[updateVendorTeamMember Catch Error]:', err);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
};

/**
 * DELETE /api/talent-hub/team/members/:id
 * Soft-deletes a team member belonging to the authenticated Vendor.
 */
export const deleteVendorTeamMember = async (req, res) => {
  try {
    const authResult = await getAuthenticatedVendor(req);
    if (authResult.error) {
      return res.status(authResult.status).json({ success: false, message: authResult.error });
    }

    const { vendor } = authResult;
    const { id } = req.params;

    // Verify ownership
    const { data: existing, error: findErr } = await supabase
      .from('talent_team_members')
      .select('id, vendor_registration_id, full_name')
      .eq('id', id)
      .is('deleted_at', null)
      .maybeSingle();

    if (findErr || !existing) {
      return res.status(404).json({ success: false, message: 'Team member not found' });
    }

    if (existing.vendor_registration_id !== vendor.id) {
      return res.status(403).json({ success: false, message: 'Unauthorized to delete this member' });
    }

    // Soft delete
    const { error: delErr } = await supabase
      .from('talent_team_members')
      .update({
        deleted_at: new Date().toISOString(),
        status: 'removed',
      })
      .eq('id', id);

    if (delErr) {
      console.error('[deleteVendorTeamMember Error]:', delErr.message);
      return res.status(500).json({ success: false, message: 'Failed to remove team member' });
    }

    return res.json({
      success: true,
      message: `${existing.full_name} has been removed from your team.`,
    });
  } catch (err) {
    console.error('[deleteVendorTeamMember Catch Error]:', err);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
};

/**
 * POST /api/talent-hub/team/invite-token
 * Generates or regenerates a cryptographically secure team invitation token for the Vendor.
 */
export const generateVendorInviteToken = async (req, res) => {
  try {
    const authResult = await getAuthenticatedVendor(req);
    if (authResult.error) {
      return res.status(authResult.status).json({ success: false, message: authResult.error });
    }

    const { vendor } = authResult;
    const newToken = crypto.randomBytes(16).toString('hex');

    const { error } = await supabase
      .from('talent_registrations')
      .update({
        team_invite_token: newToken,
        team_invite_active: true,
        updated_at: new Date().toISOString(),
      })
      .eq('id', vendor.id);

    if (error) {
      console.error('[generateVendorInviteToken Error]:', error.message);
      return res.status(500).json({ success: false, message: 'Failed to generate invitation link' });
    }

    return res.json({
      success: true,
      message: 'New invitation link generated successfully!',
      token: newToken,
      isActive: true,
    });
  } catch (err) {
    console.error('[generateVendorInviteToken Catch Error]:', err);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
};

/**
 * GET /api/talent-hub/team/export
 * Retrieves complete team member data for the authenticated Vendor for PDF/CSV/XLSX export.
 */
export const getVendorTeamExportData = async (req, res) => {
  try {
    const authResult = await getAuthenticatedVendor(req);
    if (authResult.error) {
      return res.status(authResult.status).json({ success: false, message: authResult.error });
    }

    const { vendor } = authResult;

    const members = await queryAllBatched((from, to) =>
      supabase
        .from('talent_team_members')
        .select('*')
        .eq('vendor_registration_id', vendor.id)
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .range(from, to)
    );

    return res.json({
      success: true,
      vendor: {
        fullName: vendor.full_name,
        registrationCode: vendor.registration_code,
        primaryRole: vendor.primary_role,
      },
      members: members || [],
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error('[getVendorTeamExportData Error]:', err);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
};

// ══════════════════════════════════════════════════════════════════════
// ── PUBLIC SHARE-LINK ENDPOINTS (NO AUTH REQUIRED) ──
// ══════════════════════════════════════════════════════════════════════

/**
 * GET /api/public/team-invite/:token
 * Public endpoint to verify invitation token and retrieve minimal vendor display details.
 */
export const getPublicTeamInviteInfo = async (req, res) => {
  try {
    const { token } = req.params;
    if (!token || !token.trim()) {
      return res.status(400).json({ success: false, message: 'Invitation token is missing' });
    }

    if (!supabase) {
      return res.status(500).json({ success: false, message: 'Database unavailable' });
    }

    const { data: vendor, error } = await supabase
      .from('talent_registrations')
      .select('id, full_name, primary_role, registration_code, status, team_invite_active')
      .eq('team_invite_token', token.trim())
      .maybeSingle();

    if (error || !vendor) {
      return res.status(404).json({
        success: false,
        valid: false,
        message: 'This team invitation link is invalid or has expired.',
      });
    }

    if (vendor.team_invite_active === false || vendor.status === 'suspended') {
      return res.status(410).json({
        success: false,
        valid: false,
        message: 'This team invitation link is currently inactive.',
      });
    }

    return res.json({
      success: true,
      valid: true,
      vendor: {
        fullName: vendor.full_name,
        primaryRole: vendor.primary_role,
        registrationCode: vendor.registration_code,
      },
    });
  } catch (err) {
    console.error('[getPublicTeamInviteInfo Error]:', err);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
};

/**
 * POST /api/public/team-invite/:token/submit
 * Public endpoint to submit a team member form via invitation link.
 */
export const submitPublicTeamMember = async (req, res) => {
  try {
    const { token } = req.params;
    if (!token || !token.trim()) {
      return res.status(400).json({ success: false, message: 'Invitation token is required' });
    }

    if (!supabase) {
      return res.status(500).json({ success: false, message: 'Database connection unavailable' });
    }

    // Resolve vendor from token
    const { data: vendor, error: findErr } = await supabase
      .from('talent_registrations')
      .select('id, full_name, team_invite_active, status')
      .eq('team_invite_token', token.trim())
      .maybeSingle();

    if (findErr || !vendor || vendor.team_invite_active === false || vendor.status === 'suspended') {
      return res.status(400).json({
        success: false,
        message: 'This invitation link is invalid or no longer accepting submissions.',
      });
    }

    const {
      full_name,
      email,
      phone,
      country_code,
      gender,
      state,
      city_district,
      languages,
      preferred_contact,
      availability,
      skills_notes,
    } = req.body;

    if (!full_name || !full_name.trim()) {
      return res.status(400).json({ success: false, message: 'Full Name is required.' });
    }

    const normalizedEmail = (email || '').trim().toLowerCase();

    // Prevent duplicate submission globally across all teams
    if (normalizedEmail) {
      const { data: existing } = await supabase
        .from('talent_team_members')
        .select('id, vendor_registration_id')
        .ilike('email', normalizedEmail)
        .is('deleted_at', null)
        .maybeSingle();

      if (existing) {
        if (existing.vendor_registration_id === vendor.id) {
          return res.status(409).json({
            success: false,
            message: 'You have already submitted your details to this team.',
          });
        } else {
          return res.status(409).json({
            success: false,
            message: 'This email is already registered as a team member and cannot be added to another team.',
          });
        }
      }
    }

    const memberPayload = {
      vendor_registration_id: vendor.id,
      member_code: generateMemberCode(),
      full_name: full_name.trim(),
      email: normalizedEmail || null,
      phone: (phone || '').trim() || null,
      country_code: (country_code || '+91').trim(),
      gender: gender || 'Not Specified',
      state: (state || '').trim() || null,
      city_district: (city_district || '').trim() || null,
      languages: Array.isArray(languages) ? languages : typeof languages === 'string' && languages.trim() ? [languages.trim()] : [],
      preferred_contact: preferred_contact || 'WhatsApp',
      availability: availability || 'Immediately',
      skills_notes: (skills_notes || '').trim() || null,
      status: 'active',
      source: 'share_link',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const { error: insertErr } = await supabase
      .from('talent_team_members')
      .insert(memberPayload);

    if (insertErr) {
      console.error('[submitPublicTeamMember Error]:', insertErr.message);
      if (insertErr.code === '23505' || insertErr.message?.includes('uq_talent_team_members') || insertErr.message?.includes('duplicate key')) {
        return res.status(409).json({
          success: false,
          message: 'This email is already registered as a team member and cannot be added to another team.',
        });
      }
      return res.status(500).json({ success: false, message: 'Failed to submit team registration' });
    }

    return res.json({
      success: true,
      message: 'Your details have been successfully added to the team!',
      vendorName: vendor.full_name,
    });
  } catch (err) {
    console.error('[submitPublicTeamMember Catch Error]:', err);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
};

// ══════════════════════════════════════════════════════════════════════
// ── ADMIN TALENT TEAMS ENDPOINTS ──
// ══════════════════════════════════════════════════════════════════════

/**
 * GET /api/admin/talent-teams
 * Admin endpoint: Retrieves paginated Vendor / Agency talent registrations sorted by member count DESC.
 */
export const getAdminTalentTeamsOverview = async (req, res) => {
  try {
    if (!supabase) {
      return res.status(500).json({ success: false, message: 'Database connection unavailable' });
    }

    const {
      page = 1,
      pageSize = 25,
      limit = 25,
      search = '',
      q = '',
      sort = 'member_count',
      order = 'desc',
    } = req.query;

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const requestedSize = parseInt(pageSize || limit, 10);
    const validSizes = [10, 25, 50];
    const limitNum = validSizes.includes(requestedSize) ? requestedSize : 25;
    const rawSearch = (search || q || '').trim();
    const cleanSearch = sanitizePostgrestFilter(rawSearch);
    const sortField = (sort || 'member_count').trim().toLowerCase();
    const sortOrder = (order || 'desc').trim().toLowerCase() === 'asc' ? 'asc' : 'desc';

    // 1. First attempt: Database-side stored function for 100% database-side aggregation
    try {
      const { data: rpcData, error: rpcErr } = await supabase.rpc('get_admin_talent_teams_paginated', {
        p_page: pageNum,
        p_page_size: limitNum,
        p_search: cleanSearch,
        p_sort_field: sortField,
        p_sort_order: sortOrder,
      });

      if (!rpcErr && Array.isArray(rpcData)) {
        const totalMatching = rpcData.length > 0 ? Number(rpcData[0].total_count || 0) : 0;
        const vendors = rpcData.map((r) => ({
          id: r.id,
          full_name: r.full_name,
          email: r.email,
          phone: r.phone,
          state: r.state,
          city_district: r.city_district,
          registration_code: r.registration_code,
          primary_role: r.primary_role,
          status: r.status,
          created_at: r.created_at,
          totalMembers: Number(r.total_members || 0),
          activeMembers: Number(r.active_members || 0),
        }));

        // Retrieve system-wide stats efficiently via HEAD count
        const [{ count: totalVendors }, { count: totalTeamMembers }] = await Promise.all([
          supabase.from('talent_registrations').select('*', { count: 'exact', head: true }).neq('primary_role', 'Individual Participant'),
          supabase.from('talent_team_members').select('*', { count: 'exact', head: true }).is('deleted_at', null),
        ]);

        const totalPages = Math.ceil(totalMatching / limitNum) || 1;

        return res.json({
          success: true,
          data: vendors,
          vendors,
          total: totalMatching,
          totalVendors: totalVendors || 0,
          totalTeamMembers: totalTeamMembers || 0,
          page: pageNum,
          pageSize: limitNum,
          totalPages,
        });
      }
    } catch (rpcCatchErr) {
      // Fall through to PostgREST query path
    }

    // 2. Fallback query path with minimal egress and efficient vendor member counts
    let vendorQuery = supabase
      .from('talent_registrations')
      .select('id, full_name, email, phone, state, city_district, registration_code, primary_role, status, created_at', { count: 'exact' })
      .neq('primary_role', 'Individual Participant');

    if (cleanSearch) {
      vendorQuery = vendorQuery.or(
        `full_name.ilike.%${cleanSearch}%,email.ilike.%${cleanSearch}%,phone.ilike.%${cleanSearch}%,registration_code.ilike.%${cleanSearch}%,city_district.ilike.%${cleanSearch}%,state.ilike.%${cleanSearch}%`
      );
    }

    const { data: vendors, count: matchingVendorCount, error: vendorErr } = await vendorQuery;

    if (vendorErr) {
      console.error('[getAdminTalentTeamsOverview Error]:', vendorErr.message);
      return res.status(500).json({ success: false, message: 'Failed to query vendor registrations' });
    }

    const vendorList = vendors || [];
    const totalMatching = matchingVendorCount !== null && matchingVendorCount !== undefined ? matchingVendorCount : vendorList.length;

    // Fetch system-wide summary counts via 0-byte payload HEAD queries
    const [{ count: totalVendorsCount }, { count: totalTeamMembersCount }] = await Promise.all([
      supabase.from('talent_registrations').select('*', { count: 'exact', head: true }).neq('primary_role', 'Individual Participant'),
      supabase.from('talent_team_members').select('*', { count: 'exact', head: true }).is('deleted_at', null),
    ]);

    if (vendorList.length === 0) {
      return res.json({
        success: true,
        data: [],
        vendors: [],
        total: 0,
        totalVendors: totalVendorsCount || 0,
        totalTeamMembers: totalTeamMembersCount || 0,
        page: pageNum,
        pageSize: limitNum,
        totalPages: 1,
      });
    }

    // Query exact team member counts per vendor using head:true (0 row bytes, no 1,000-row cap)
    const countMap = new Map();
    await Promise.all(
      vendorList.map(async (v) => {
        const [totalRes, activeRes] = await Promise.all([
          supabase
            .from('talent_team_members')
            .select('id', { count: 'exact', head: true })
            .eq('vendor_registration_id', v.id)
            .is('deleted_at', null),
          supabase
            .from('talent_team_members')
            .select('id', { count: 'exact', head: true })
            .eq('vendor_registration_id', v.id)
            .eq('status', 'active')
            .is('deleted_at', null),
        ]);
        countMap.set(v.id, {
          total: totalRes?.count ?? 0,
          active: activeRes?.count ?? 0,
        });
      })
    );

    const enrichedVendors = vendorList.map((v) => {
      const counts = countMap.get(v.id) || { total: 0, active: 0 };
      return {
        ...v,
        totalMembers: counts.total,
        activeMembers: counts.active,
      };
    });

    // Default sorting: team member count DESC, then full_name ASC, created_at DESC (deterministic stable sort)
    enrichedVendors.sort((a, b) => {
      if (sortField === 'member_count') {
        if (sortOrder === 'asc') {
          if (a.totalMembers !== b.totalMembers) return a.totalMembers - b.totalMembers;
        } else {
          if (b.totalMembers !== a.totalMembers) return b.totalMembers - a.totalMembers;
        }
      }
      const nameCompare = (a.full_name || '').localeCompare(b.full_name || '');
      if (nameCompare !== 0) return nameCompare;
      return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
    });

    const from = (pageNum - 1) * limitNum;
    const paginatedVendors = enrichedVendors.slice(from, from + limitNum);
    const totalPages = Math.ceil(totalMatching / limitNum) || 1;

    return res.json({
      success: true,
      data: paginatedVendors,
      vendors: paginatedVendors,
      total: totalMatching,
      totalVendors: totalVendorsCount || 0,
      totalTeamMembers: totalTeamMembersCount || 0,
      page: pageNum,
      pageSize: limitNum,
      totalPages,
    });
  } catch (err) {
    console.error('[getAdminTalentTeamsOverview Catch Error]:', err);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
};

/**
 * GET /api/admin/talent-teams/:vendorId/members
 * Admin endpoint: Retrieves paginated team members for a specific Vendor.
 */
export const getAdminVendorTeamMembers = async (req, res) => {
  try {
    const { vendorId } = req.params;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(5, parseInt(req.query.limit, 10) || 20));
    const searchQuery = (req.query.q || '').trim();

    const from = (page - 1) * limit;
    const to = from + limit - 1;

    let query = supabase
      .from('talent_team_members')
      .select('*', { count: 'exact' })
      .eq('vendor_registration_id', vendorId)
      .is('deleted_at', null);

    if (searchQuery) {
      const cleanSearch = sanitizePostgrestFilter(searchQuery);
      if (cleanSearch) {
        query = query.or(
          `full_name.ilike.%${cleanSearch}%,email.ilike.%${cleanSearch}%,phone.ilike.%${cleanSearch}%,member_code.ilike.%${cleanSearch}%`
        );
      }
    }

    query = query.order('created_at', { ascending: false }).range(from, to);

    const { data: members, count, error } = await query;

    if (error) {
      return res.status(500).json({ success: false, message: 'Failed to retrieve vendor team members' });
    }

    return res.json({
      success: true,
      members: members || [],
      pagination: {
        page,
        limit,
        totalCount: count || 0,
        totalPages: Math.ceil((count || 0) / limit) || 1,
      },
    });
  } catch (err) {
    console.error('[getAdminVendorTeamMembers Error]:', err);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
};

/**
 * GET /api/admin/talent-teams/export
 * Admin endpoint: Exports all team members across all vendors for master reporting.
 */
export const getAdminAllTeamMembersExport = async (req, res) => {
  try {
    const { vendorId } = req.query;

    const vendors = await queryAllBatched((from, to) => {
      let vendorQuery = supabase
        .from('talent_registrations')
        .select('id, full_name, email, registration_code, primary_role')
        .neq('primary_role', 'Individual Participant')
        .range(from, to);

      if (vendorId) {
        vendorQuery = vendorQuery.eq('id', vendorId);
      }
      return vendorQuery;
    });

    const vendorMap = {};
    (vendors || []).forEach((v) => {
      vendorMap[v.id] = v;
    });

    const members = await queryAllBatched((from, to) => {
      let memberQuery = supabase
        .from('talent_team_members')
        .select('*')
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .range(from, to);

      if (vendorId) {
        memberQuery = memberQuery.eq('vendor_registration_id', vendorId);
      }
      return memberQuery;
    });

    const enrichedMembers = (members || []).map((m) => {
      const v = vendorMap[m.vendor_registration_id] || {};
      return {
        ...m,
        vendorName: v.full_name || 'Vendor',
        vendorCode: v.registration_code || '-',
        vendorEmail: v.email || '-',
      };
    });

    return res.json({
      success: true,
      members: enrichedMembers,
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error('[getAdminAllTeamMembersExport Error]:', err);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
};
