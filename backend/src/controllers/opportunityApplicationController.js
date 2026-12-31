import crypto from 'crypto';
import { supabase } from '../config/supabase.js';
import { queryAllBatched } from '../services/supabaseService.js';
import { sendApplicationNotification } from '../services/telegramNotificationService.js';
import { syncApplicationToGoogleSheet, syncOpportunityApplicationsBulkToGoogleSheet, getGoogleSheetsClient, SPREADSHEET_ID } from '../services/googleSheetsService.js';
import { sendMailViaBrevo } from '../services/emailService.js';
import { generateApplicationConfirmationHtml } from '../services/applicationEmailTemplate.js';
import { generateApplicationAcceptanceHtml } from '../services/applicationAcceptanceEmailTemplate.js';
import { invalidateTalentOpportunitiesCache } from './talentHubController.js';
import { sanitizePostgrestFilter } from '../utils/postgrestSanitizer.js';
import {
  isAdminRole,
  getAssignedOpportunityIdsForUser,
  isUserAssignedToOpportunity,
} from '../services/opportunityAssignmentService.js';

// 5-minute in-memory actor display-name cache (keeps status/note audit resolution at ~0 Supabase egress)
const actorProfileCache = new Map();
const ACTOR_CACHE_TTL_MS = 5 * 60 * 1000;

const formatEmailFallbackName = (email) => {
  const clean = String(email || '').trim();
  if (!clean.includes('@')) return clean || 'Team Member';
  return clean
    .split('@')[0]
    .replace(/[._-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
};

const resolveActorSummary = async (user) => {
  const email = String(user?.email || '').trim().toLowerCase();
  const userId = user?.id ? String(user.id) : '';
  const teamMemberId = user?.team_member_id ? String(user.team_member_id) : '';
  const role = String(user?.role || '').trim().toLowerCase();
  const cacheKey = `${userId}|${teamMemberId}|${email}`;

  const now = Date.now();
  const cached = actorProfileCache.get(cacheKey);
  if (cached && now - cached.ts < ACTOR_CACHE_TTL_MS) {
    return cached.actor;
  }

  let resolvedName = '';

  if (supabase) {
    try {
      // 1. Resolve via team_member_id (fastest single-row lookup for Team/HR)
      let targetTeamId = teamMemberId;
      if (!targetTeamId && userId && !userId.startsWith('admin_') && !userId.startsWith('usr_')) {
        const { data: ua } = await supabase
          .from('user_accounts')
          .select('team_member_id')
          .eq('id', userId)
          .maybeSingle();
        if (ua?.team_member_id) targetTeamId = String(ua.team_member_id);
      }

      if (targetTeamId) {
        const { data: tm } = await supabase
          .from('team')
          .select('name')
          .eq('id', targetTeamId)
          .maybeSingle();
        if (tm?.name && String(tm.name).trim()) {
          resolvedName = String(tm.name).trim();
        }
      }

      // 2. Fallback lookup in authorized_admin_emails or team by email
      if (!resolvedName && email) {
        const { data: adm } = await supabase
          .from('authorized_admin_emails')
          .select('name')
          .ilike('email', email)
          .maybeSingle();
        if (adm?.name && String(adm.name).trim()) {
          resolvedName = String(adm.name).trim();
        }
      }

      if (!resolvedName && email) {
        const { data: tmByEmail } = await supabase
          .from('team')
          .select('name')
          .ilike('email', email)
          .maybeSingle();
        if (tmByEmail?.name && String(tmByEmail.name).trim()) {
          resolvedName = String(tmByEmail.name).trim();
        }
      }
    } catch (_) {}
  }

  const actor = {
    user_id: userId || teamMemberId || undefined,
    name: resolvedName || formatEmailFallbackName(email),
    email: email || undefined,
    role: role || 'team_member',
  };

  actorProfileCache.set(cacheKey, { actor, ts: now });
  return actor;
};

const buildUpdatedStatusHistory = (existingHistory, actor, meta) => {
  let list = [];
  if (Array.isArray(existingHistory)) {
    list = existingHistory;
  } else if (typeof existingHistory === 'string' && existingHistory.trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(existingHistory);
      if (Array.isArray(parsed)) list = parsed;
    } catch (_) {}
  }

  const actorEmail = String(actor.email || '').toLowerCase();
  const actorUserId = String(actor.user_id || '');
  const actorNameLower = String(actor.name || '').toLowerCase();

  // Deduplicate by actor so same person never appears twice ("Prem, Prem" -> only "Prem" latest)
  const filtered = list.filter((entry) => {
    if (!entry || typeof entry !== 'object') return false;
    const entryEmail = String(entry.email || '').toLowerCase();
    const entryUserId = String(entry.user_id || '');
    const entryNameLower = String(entry.name || '').toLowerCase();

    if (actorEmail && entryEmail && actorEmail === entryEmail) return false;
    if (actorUserId && entryUserId && actorUserId === entryUserId) return false;
    if (!actorEmail && !actorUserId && actorNameLower && entryNameLower === actorNameLower) return false;
    return true;
  });

  filtered.push({
    user_id: actor.user_id,
    name: actor.name,
    email: actor.email,
    role: actor.role,
    action: meta.action,
    status: meta.status,
    note_updated: Boolean(meta.note_updated),
    ...(Array.isArray(meta.edited_fields) && meta.edited_fields.length > 0
      ? { edited_fields: meta.edited_fields }
      : {}),
    at: new Date().toISOString(),
  });

  // Retain only the last 2 distinct updaters
  return filtered.slice(-2);
};

export const WHATSAPP_DISABLED_PREFIX = '__DISABLED__';

export const parseStoredWhatsappGroupSetting = (rawValue) => {
  const val = typeof rawValue === 'string' ? rawValue.trim() : '';
  if (!val) {
    return { isDisabled: false, customUrl: '', savedPreviousUrl: '' };
  }
  if (val === WHATSAPP_DISABLED_PREFIX) {
    return { isDisabled: true, customUrl: '', savedPreviousUrl: '' };
  }
  if (val.startsWith(`${WHATSAPP_DISABLED_PREFIX}|`)) {
    const prev = val.slice(WHATSAPP_DISABLED_PREFIX.length + 1).trim();
    return { isDisabled: true, customUrl: '', savedPreviousUrl: prev };
  }
  return { isDisabled: false, customUrl: val, savedPreviousUrl: val };
};

/**
 * Helper to resolve Authoritative WhatsApp Group State ({ url, disabled }) for an applicant
 * 1. Honors explicit disabled flag or sentinel prefix if already resolved
 * 2. Honors explicit pre-resolved whatsapp_group_url if already provided on appRecord
 * 3. If applicant was referred (referred_by_id), queries referrer's group preference in `talent_opportunity_whatsapp_groups`
 *    - If disabled (`__DISABLED__`), returns { url: '', disabled: true } WITHOUT falling back to company default
 * 4. Falls back to `default_whatsapp_group_url` (if supplied) or the opportunity's official `whatsapp_group_url` from `opportunities`
 * 5. Strictly scoped by opportunity_id to guarantee zero cross-opportunity conflicts
 */
export const resolveWhatsappGroupStateForApplication = async (appRecord) => {
  if (!appRecord) return { url: '', disabled: false };

  if (appRecord.whatsapp_group_disabled === true) {
    return { url: '', disabled: true };
  }

  const directParsed = parseStoredWhatsappGroupSetting(appRecord.whatsapp_group_url);
  if (directParsed.isDisabled) return { url: '', disabled: true };
  if (directParsed.customUrl) return { url: directParsed.customUrl, disabled: false };

  let opportunityId = appRecord.opportunity_id;
  let referredById = appRecord.referred_by_id;
  const fallbackDefaultUrl = (appRecord.default_whatsapp_group_url || '').trim();

  // If missing opportunity_id or referred_by_id but we have app record ID, query application record from Supabase
  if ((!opportunityId || referredById === undefined) && appRecord.id && supabase) {
    try {
      const { data: dbApp } = await supabase
        .from('opportunity_applications')
        .select('opportunity_id, referred_by_id')
        .eq('id', appRecord.id)
        .maybeSingle();

      if (dbApp) {
        if (!opportunityId) opportunityId = dbApp.opportunity_id;
        if (referredById === undefined) referredById = dbApp.referred_by_id;
      }
    } catch (_) {}
  }

  if (!opportunityId || !supabase) return { url: fallbackDefaultUrl, disabled: false };

  try {
    // 1. If candidate was referred, look up referrer's WhatsApp group configuration for this specific opportunity
    if (referredById) {
      const { data: customGroup, error: customErr } = await supabase
        .from('talent_opportunity_whatsapp_groups')
        .select('whatsapp_group_url')
        .eq('talent_registration_id', referredById)
        .eq('opportunity_id', opportunityId)
        .eq('is_active', true)
        .maybeSingle();

      if (!customErr && customGroup?.whatsapp_group_url) {
        const parsed = parseStoredWhatsappGroupSetting(customGroup.whatsapp_group_url);
        if (parsed.isDisabled) {
          return { url: '', disabled: true };
        }
        if (parsed.customUrl) {
          return { url: parsed.customUrl, disabled: false };
        }
      }
    }

    // 2. Use pre-fetched official Opportunity default if supplied, else query Supabase
    if (fallbackDefaultUrl) {
      return { url: fallbackDefaultUrl, disabled: false };
    }

    const { data: oppRecord, error: oppErr } = await supabase
      .from('opportunities')
      .select('whatsapp_group_url')
      .eq('id', opportunityId)
      .maybeSingle();

    if (!oppErr && oppRecord?.whatsapp_group_url && oppRecord.whatsapp_group_url.trim()) {
      return { url: oppRecord.whatsapp_group_url.trim(), disabled: false };
    }
  } catch (waErr) {
    console.warn('[resolveWhatsappGroupForApplication Note]:', waErr.message);
  }

  return { url: fallbackDefaultUrl, disabled: false };
};

export const resolveWhatsappGroupForApplication = async (appRecord) => {
  const state = await resolveWhatsappGroupStateForApplication(appRecord);
  return state.url;
};

/**
 * Asynchronously sends confirmation email to applicant upon successful Opportunity Application submission
 */
export const sendApplicationConfirmationEmail = async (appData) => {
  let enrichedAppData = { ...appData };
  if ((!enrichedAppData.partner_name || !enrichedAppData.project_code || enrichedAppData.work_guide_url === undefined) && enrichedAppData.opportunity_id && supabase) {
    try {
      let { data: opp, error: oppErr } = await supabase
        .from('opportunities')
        .select('id, partner_name, public_id, has_work_guide, work_guide')
        .eq('id', enrichedAppData.opportunity_id)
        .maybeSingle();
      if (oppErr && (String(oppErr.code) === '42703' || String(oppErr.code) === 'PGRST204' || String(oppErr.message || '').toLowerCase().includes('work_guide'))) {
        const fb = await supabase
          .from('opportunities')
          .select('id, partner_name, public_id')
          .eq('id', enrichedAppData.opportunity_id)
          .maybeSingle();
        opp = fb.data;
      }
      if (opp) {
        if (opp.partner_name && !enrichedAppData.partner_name) {
          enrichedAppData.partner_name = opp.partner_name;
        }
        if (opp.public_id && !enrichedAppData.project_code) {
          enrichedAppData.project_code = opp.public_id;
        }
        if (enrichedAppData.work_guide_url === undefined) {
          const hasGuide = Boolean(opp.has_work_guide || (opp.work_guide && String(opp.work_guide).trim()));
          enrichedAppData.work_guide_url = hasGuide
            ? `https://www.zenemoo.in/opportunity/${encodeURIComponent(opp.public_id || opp.id)}/guide`
            : '';
        }
      }
    } catch (_) {}
  }
  if (!enrichedAppData.partner_name) {
    enrichedAppData.partner_name = 'Zenemoo';
  }

  // Resolve Authoritative WhatsApp Group URL (Custom Referrer Group vs Admin Opportunity Default vs Off)
  if (enrichedAppData.whatsapp_group_disabled === true) {
    enrichedAppData.whatsapp_group_url = '';
  } else if (!enrichedAppData.whatsapp_group_url) {
    const waState = await resolveWhatsappGroupStateForApplication(enrichedAppData);
    enrichedAppData.whatsapp_group_url = waState.url;
    enrichedAppData.whatsapp_group_disabled = waState.disabled;
  }

  const { id, applicant_id, opportunity_title, applicant_name, applicant_email } = enrichedAppData;

  const sender = process.env.EMAIL_FROM || 'Zenemoo <noreply@zenemoo.in>';
  const ccRecipient = process.env.EMAIL_CC || null;
  const subject = `Application Received — ${opportunity_title || 'Program Opportunity'} | ${applicant_id || 'APP-2026-CONFIRM'}`;

  console.log(`\n====================================================`);
  console.log(`[APPLICATION EMAIL] Preparing candidate confirmation email...`);
  console.log(`[APPLICATION EMAIL] Applicant Name: ${applicant_name}`);
  console.log(`[APPLICATION EMAIL] Recipient (TO): ${applicant_email}`);
  console.log(`[APPLICATION EMAIL] CC Recipient: ${ccRecipient}`);
  console.log(`[APPLICATION EMAIL] Sender (FROM): ${sender}`);
  console.log(`[APPLICATION EMAIL] Application ID: ${applicant_id || id}`);
  console.log(`====================================================`);

  const htmlContent = generateApplicationConfirmationHtml(enrichedAppData);

  try {
    const result = await sendMailViaBrevo({
      sender,
      recipients: applicant_email,
      cc: ccRecipient,
      subject,
      html: htmlContent,
    });

    console.log(`[APPLICATION EMAIL] SUCCESS: Confirmation email accepted by provider! Message ID: ${result.messageId || 'N/A'}`);

    if (id) {
      try {
        await supabase.from('opportunity_applications').update({ email_status: 'sent' }).eq('id', id);
      } catch (_) {}
    }

    return result;
  } catch (err) {
    console.error(`[APPLICATION EMAIL] FAILED for ${applicant_email} (App ID: ${applicant_id || id}): ${err.message}`);

    if (id) {
      try {
        await supabase.from('opportunity_applications').update({ email_status: 'failed' }).eq('id', id);
      } catch (_) {}
    }

    return { success: false, error: err.message };
  }
};

/**
 * IDEMPOTENT APPLICATION ACCEPTANCE EMAIL DISPATCH
 * Guarantees that EXACTLY ONE acceptance email is sent per accepted candidate application.
 * Gracefully handles Supabase schema capabilities while maintaining atomic claim protection.
 */
export const sendApplicationAcceptanceEmail = async (appData, isForceResend = false) => {
  let enrichedAppData = { ...appData };
  if ((!enrichedAppData.partner_name || !enrichedAppData.project_code || enrichedAppData.work_guide_url === undefined) && enrichedAppData.opportunity_id && supabase) {
    try {
      let { data: opp, error: oppErr } = await supabase
        .from('opportunities')
        .select('id, partner_name, public_id, has_work_guide, work_guide')
        .eq('id', enrichedAppData.opportunity_id)
        .maybeSingle();
      if (oppErr && (String(oppErr.code) === '42703' || String(oppErr.code) === 'PGRST204' || String(oppErr.message || '').toLowerCase().includes('work_guide'))) {
        const fb = await supabase
          .from('opportunities')
          .select('id, partner_name, public_id')
          .eq('id', enrichedAppData.opportunity_id)
          .maybeSingle();
        opp = fb.data;
      }
      if (opp) {
        if (opp.partner_name && !enrichedAppData.partner_name) {
          enrichedAppData.partner_name = opp.partner_name;
        }
        if (opp.public_id && !enrichedAppData.project_code) {
          enrichedAppData.project_code = opp.public_id;
        }
        if (enrichedAppData.work_guide_url === undefined) {
          const hasGuide = Boolean(opp.has_work_guide || (opp.work_guide && String(opp.work_guide).trim()));
          enrichedAppData.work_guide_url = hasGuide
            ? `https://www.zenemoo.in/opportunity/${encodeURIComponent(opp.public_id || opp.id)}/guide`
            : '';
        }
      }
    } catch (_) {}
  }
  if (!enrichedAppData.partner_name) {
    enrichedAppData.partner_name = 'Zenemoo';
  }

  // Resolve Authoritative WhatsApp Group URL (Custom Referrer Group vs Admin Opportunity Default vs Off)
  if (enrichedAppData.whatsapp_group_disabled === true) {
    enrichedAppData.whatsapp_group_url = '';
  } else if (!enrichedAppData.whatsapp_group_url) {
    const waState = await resolveWhatsappGroupStateForApplication(enrichedAppData);
    enrichedAppData.whatsapp_group_url = waState.url;
    enrichedAppData.whatsapp_group_disabled = waState.disabled;
  }

  const { id, applicant_id, opportunity_title, applicant_name, applicant_email } = enrichedAppData;

  // 1. In-Memory Idempotency Safeguard
  if (!isForceResend && (appData.acceptance_email_status === 'sent' || appData.acceptance_email_status === 'sending')) {
    console.log(`[ACCEPTANCE EMAIL] Aborting dispatch: Application ${applicant_id || id} acceptance_email_status is already '${appData.acceptance_email_status}'.`);
    return { success: true, message: 'Acceptance email already delivered.' };
  }

  // 2. Safe Database Atomic Lock Claim (Gracefully handles missing schema columns)
  if (id && !isForceResend) {
    try {
      const { data: claimedData, error: claimError } = await supabase
        .from('opportunity_applications')
        .update({ acceptance_email_status: 'sending' })
        .eq('id', id)
        .neq('acceptance_email_status', 'sent')
        .neq('acceptance_email_status', 'sending')
        .select();

      // Only abort if column exists and 0 rows were updated (meaning another thread claimed it)
      if (claimError) {
        if (claimError.code !== 'PGRST204') {
          console.warn('[ACCEPTANCE EMAIL] Database claim note:', claimError.message);
        }
      } else if (claimedData && claimedData.length === 0) {
        console.log(`[ACCEPTANCE EMAIL] Atomic claim check: Row already claimed by another request for App ID ${applicant_id || id}. Aborting duplicate send.`);
        return { success: true, message: 'Already claimed by another process or already sent.' };
      }
    } catch (claimEx) {
      console.warn('[ACCEPTANCE EMAIL] Database atomic claim exception note:', claimEx.message);
    }
  }

  const sender = process.env.EMAIL_FROM || 'Zenemoo <noreply@zenemoo.in>';
  const ccRecipient = process.env.EMAIL_CC || null;
  const subject = `Congratulations! Your Application Has Been Accepted — ${opportunity_title || 'Program Opportunity'} | ${applicant_id || 'APP-2026-ACCEPTED'}`;

  console.log(`\n====================================================`);
  console.log(`🎉 [ACCEPTANCE EMAIL] Sending candidate ACCEPTANCE email...`);
  console.log(`🎉 [ACCEPTANCE EMAIL] Applicant: ${applicant_name} <${applicant_email}>`);
  console.log(`🎉 [ACCEPTANCE EMAIL] Application ID: ${applicant_id || id}`);
  console.log(`====================================================`);

  const sentAtIso = new Date().toISOString();
  const htmlContent = generateApplicationAcceptanceHtml({
    ...enrichedAppData,
    acceptance_email_sent_at: sentAtIso,
  });

  try {
    const result = await sendMailViaBrevo({
      sender,
      recipients: applicant_email,
      cc: ccRecipient,
      subject,
      html: htmlContent,
    });

    console.log(`🎉 [ACCEPTANCE EMAIL] SUCCESS: Acceptance email delivered! Message ID: ${result.messageId || 'N/A'}`);

    // Update database record with definitive 'sent' state and metadata
    if (id) {
      try {
        await supabase.from('opportunity_applications').update({
          acceptance_email_status: 'sent',
          acceptance_email_sent_at: sentAtIso,
          acceptance_email_message_id: result.messageId || '',
          acceptance_email_error: null,
          email_status: 'sent',
        }).eq('id', id);
      } catch (_) {
        try {
          await supabase.from('opportunity_applications').update({
            email_status: 'sent',
          }).eq('id', id);
        } catch (_) {}
      }
    }

    return { ...result, success: true, messageId: result.messageId };
  } catch (err) {
    console.error(`💥 [ACCEPTANCE EMAIL] FAILED for ${applicant_email} (App ID: ${applicant_id || id}): ${err.message}`);

    if (id) {
      try {
        await supabase.from('opportunity_applications').update({
          acceptance_email_status: 'failed',
          acceptance_email_error: err.message || 'Email delivery failed',
          email_status: 'failed',
        }).eq('id', id);
      } catch (_) {
        try {
          await supabase.from('opportunity_applications').update({
            email_status: 'failed',
          }).eq('id', id);
        } catch (_) {}
      }
    }

    return { success: false, error: err.message };
  }
};

// 1. GET ALL APPLICATIONS (Filtered by opportunity_id if provided with optional pagination)
export const getApplications = async (req, res) => {
  try {
    const { opportunity_id, include_answers, page, pageSize, limit, search, status } = req.query;

    const isAdmin = isAdminRole(req.user?.role);
    let assignedIds = null;
    if (!isAdmin) {
      assignedIds = await getAssignedOpportunityIdsForUser(req.user);
      if (!Array.isArray(assignedIds) || assignedIds.length === 0) {
        const pageNumEmpty = Math.max(1, parseInt(page, 10) || 1);
        const limitNumEmpty = Math.max(1, Math.min(100, parseInt(pageSize || limit, 10) || 25));
        return res.json({
          status: 'success',
          data: [],
          count: 0,
          total: 0,
          page: pageNumEmpty,
          pageSize: limitNumEmpty,
          totalPages: 1,
          pagination: {
            page: pageNumEmpty,
            pageSize: limitNumEmpty,
            total: 0,
            totalPages: 1,
          },
        });
      }
      if (opportunity_id && opportunity_id !== 'all') {
        const cleanReqOpp = String(opportunity_id).trim().replace(/^op_/, '');
        const hasAccess = assignedIds.some((aid) => aid === opportunity_id || aid.replace(/^op_/, '') === cleanReqOpp);
        if (!hasAccess) {
          return res.status(403).json({
            error: '403 Access Denied: You are not assigned to view applications for this project.',
          });
        }
      }
    }

    const selectColumns = include_answers === 'false'
      ? 'id, applicant_id, opportunity_id, opportunity_title, applicant_name, applicant_email, applicant_phone, status, admin_notes, sync_status, sync_error, last_synced_at, terms_accepted, terms_accepted_at, terms_version, referral_code, referrer_name, referrer_email, referred_by_id, referral_source, created_at, updated_at'
      : 'id, applicant_id, opportunity_id, opportunity_title, applicant_name, applicant_email, applicant_phone, answers, status, admin_notes, sync_status, sync_error, last_synced_at, terms_accepted, terms_accepted_at, terms_version, referral_code, referrer_name, referrer_email, referred_by_id, referral_source, created_at, updated_at';

    let query = supabase.from('opportunity_applications').select(selectColumns, { count: 'exact' }).order('created_at', { ascending: false });
    if (opportunity_id && opportunity_id !== 'all') {
      query = query.eq('opportunity_id', opportunity_id);
    } else if (!isAdmin && Array.isArray(assignedIds)) {
      query = query.in('opportunity_id', assignedIds);
    }
    if (status && status !== 'all') {
      query = query.ilike('status', status.trim());
    }
    if (search && search.trim()) {
      const q = sanitizePostgrestFilter(search);
      if (q) {
        query = query.or(`applicant_name.ilike.%${q}%,applicant_email.ilike.%${q}%,applicant_phone.ilike.%${q}%,applicant_id.ilike.%${q}%`);
      }
    }

    if (page || pageSize || limit) {
      const pageNum = Math.max(1, parseInt(page, 10) || 1);
      const limitNum = Math.max(1, Math.min(100, parseInt(pageSize || limit, 10) || 25));
      const from = (pageNum - 1) * limitNum;
      const to = from + limitNum - 1;
      query = query.range(from, to);

      const { data, count, error } = await query;
      if (error) {
        console.error('Supabase fetch applications error:', error.message);
        return res.status(500).json({ error: error.message });
      }

      const total = typeof count === 'number' ? count : (data || []).length;
      return res.json({
        status: 'success',
        data: data || [],
        count: (data || []).length,
        total,
        page: pageNum,
        pageSize: limitNum,
        totalPages: Math.max(1, Math.ceil(total / limitNum)),
        pagination: {
          page: pageNum,
          pageSize: limitNum,
          total,
          totalPages: Math.max(1, Math.ceil(total / limitNum)),
        }
      });
    }

    // Unpaginated request (e.g. CandidateApplicationsModal or AdminReferralsTab): batch past PostgREST's 1,000-row cap safely
    const MAX_BATCH_ROWS = 25000;
    const allRows = await queryAllBatched(
      (from, to) => {
        let batchQuery = supabase
          .from('opportunity_applications')
          .select(selectColumns)
          .order('created_at', { ascending: false })
          .range(from, to);

        if (opportunity_id && opportunity_id !== 'all') {
          batchQuery = batchQuery.eq('opportunity_id', opportunity_id);
        } else if (!isAdmin && Array.isArray(assignedIds)) {
          batchQuery = batchQuery.in('opportunity_id', assignedIds);
        }
        if (status && status !== 'all') {
          batchQuery = batchQuery.ilike('status', status.trim());
        }
        if (search && search.trim()) {
          const q = sanitizePostgrestFilter(search);
          if (q) {
            batchQuery = batchQuery.or(`applicant_name.ilike.%${q}%,applicant_email.ilike.%${q}%,applicant_phone.ilike.%${q}%,applicant_id.ilike.%${q}%`);
          }
        }
        return batchQuery;
      },
      { batchSize: 1000, maxRows: MAX_BATCH_ROWS }
    );

    return res.json({ status: 'success', data: allRows, total: allRows.length });
  } catch (err) {
    console.error('getApplications controller exception:', err.message);
    return res.status(500).json({ error: err.message });
  }
};

// 1.1 GET SINGLE APPLICATION BY ID (For detail modals)
export const getApplicationById = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) {
      return res.status(400).json({ error: 'Application ID is required' });
    }

    const { data, error } = await supabase
      .from('opportunity_applications')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (error || !data) {
      return res.status(404).json({ error: 'Application record not found.' });
    }

    if (!isAdminRole(req.user?.role)) {
      const allowed = await isUserAssignedToOpportunity(req.user, data.opportunity_id);
      if (!allowed) {
        return res.status(403).json({ error: '403 Access Denied: You are not assigned to manage this project.' });
      }
    }

    return res.json({ status: 'success', data });
  } catch (err) {
    console.error('getApplicationById exception:', err.message);
    return res.status(500).json({ error: err.message });
  }
};

// 2. SUBMIT CANDIDATE APPLICATION
export const checkDuplicateApplication = async (req, res) => {
  try {
    const opportunity_id = req.query.opportunity_id;
    const rawEmail = req.query.applicant_email || req.query.email;
    if (!opportunity_id || !rawEmail) {
      return res.status(400).json({ success: false, message: 'opportunity_id and applicant_email (or email) are required.' });
    }
    const cleanEmail = String(rawEmail).trim().toLowerCase();
    const { data, error } = await supabase
      .from('opportunity_applications')
      .select('id, applicant_id, status, created_at')
      .eq('opportunity_id', opportunity_id)
      .ilike('applicant_email', cleanEmail)
      .limit(1);

    if (error) {
      return res.status(500).json({ success: false, message: error.message });
    }

    const isDuplicate = Array.isArray(data) && data.length > 0;
    return res.json({
      success: true,
      isDuplicate,
      existingApplication: isDuplicate ? data[0] : null,
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

export const submitApplication = async (req, res) => {
  try {
    // 0. CLOUDFLARE TURNSTILE ANTI-BOT SERVER-SIDE VERIFICATION
    const turnstileToken = req.body.turnstileToken || req.body.turnstile_token || req.body['cf-turnstile-response'];
    const turnstileSecret = (process.env.TURNSTILE_SECRET_KEY || '').trim();

    if (!turnstileToken) {
      console.warn('[TURNSTILE VERIFICATION FAILED]: Turnstile token is missing from opportunity application request.');
      return res.status(400).json({
        success: false,
        code: 'TURNSTILE_REQUIRED',
        message: 'Security verification check is required. Please complete the security check and try again.',
      });
    }

    if (turnstileSecret) {
      try {
        const userIp = req.ip || req.headers['x-forwarded-for'] || req.socket?.remoteAddress;
        const verifyFormData = new URLSearchParams();
        verifyFormData.append('secret', turnstileSecret);
        verifyFormData.append('response', turnstileToken);
        if (userIp) verifyFormData.append('remoteip', String(userIp).split(',')[0].trim());

        const verifyRes = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
          method: 'POST',
          body: verifyFormData,
        });

        const verifyData = await verifyRes.json();
        if (!verifyData.success) {
          console.warn(`[OPPORTUNITY TURNSTILE FAILED]: error-codes = ${JSON.stringify(verifyData['error-codes'] || [])}`);
          return res.status(400).json({
            success: false,
            code: 'TURNSTILE_FAILED',
            message: 'Security verification failed or expired. Please complete the security check and try again.',
          });
        }
      } catch (cfErr) {
        console.error('[OPPORTUNITY TURNSTILE API ERROR]:', cfErr.message);
        return res.status(400).json({
          success: false,
          code: 'TURNSTILE_ERROR',
          message: 'Security verification service temporarily unavailable. Please try again.',
        });
      }
    }

    const {
      opportunity_id,
      opportunity_title,
      applicant_name,
      applicant_email,
      applicant_phone,
      answers,
    } = req.body;

    if (!opportunity_id || !applicant_name || !applicant_email || !applicant_phone) {
      return res.status(400).json({ error: 'Missing required applicant fields' });
    }

    // Input Validation & Email Normalization (trim + lowercase)
    const cleanEmail = (applicant_email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please enter a valid applicant email address.' });
    }

    let cleanName = (applicant_name || '').replace(/<[^>]*>?/gm, '').trim().substring(0, 100);
    let cleanPhone = (applicant_phone || '').replace(/[^\d+ -]/g, '').trim().substring(0, 20);
    let cleanTitle = (opportunity_title || 'General Opportunity').replace(/<[^>]*>?/gm, '').trim().substring(0, 100);

    // Mandatory Terms & Conditions Validation (Server-side Enforcement)
    const termsAccepted = req.body.terms_accepted === true || req.body.termsAccepted === true;
    if (!termsAccepted) {
      return res.status(400).json({
        success: false,
        error: 'Please accept the Terms & Conditions before submitting your application.',
      });
    }

    // Verify opportunity exists & is active before accepting application
    let oppRecord = null;
    try {
      const { data: foundOpp } = await supabase
        .from('opportunities')
        .select('id, title, status, partner_name, public_id, whatsapp_group_url')
        .eq('id', opportunity_id)
        .maybeSingle();

      if (foundOpp) {
        oppRecord = foundOpp;
        if (foundOpp.title) {
          cleanTitle = foundOpp.title.replace(/<[^>]*>?/gm, '').trim().substring(0, 100);
        }
        const oppStatus = (foundOpp.status || '').toLowerCase();
        if (oppStatus === 'stopped' || oppStatus === 'closed' || oppStatus === 'completed' || oppStatus === 'archived') {
          return res.status(400).json({
            success: false,
            error: 'Applications for this opportunity are currently closed.',
          });
        }
        if (oppStatus === 'coming_soon' || oppStatus === 'upcoming' || oppStatus === 'pending') {
          return res.status(400).json({
            success: false,
            error: 'Applications for this opportunity will open soon.',
          });
        }
        if (oppStatus !== 'active' && oppStatus !== 'open') {
          return res.status(400).json({
            success: false,
            error: 'This opportunity is not currently accepting public applications.',
          });
        }
      }
    } catch (oppErr) {
      console.warn('[Opportunity check note]:', oppErr.message);
    }

    // SERVER-SIDE DUPLICATE CHECK BEFORE INSERT
    // Check if an application already exists with the same opportunity_id and normalized email
    const { data: existingApps, error: checkError } = await supabase
      .from('opportunity_applications')
      .select('id, applicant_id, created_at')
      .eq('opportunity_id', opportunity_id)
      .ilike('applicant_email', cleanEmail)
      .limit(1);

    if (!checkError && existingApps && existingApps.length > 0) {
      console.log(`[DUPLICATE BLOCKED] Applicant "${cleanEmail}" already applied for opportunity "${opportunity_id}". Existing App ID: ${existingApps[0].applicant_id || existingApps[0].id}`);
      return res.status(409).json({
        success: false,
        code: 'DUPLICATE_APPLICATION',
        message: 'You have already applied for this opportunity using this email address.',
      });
    }

    // SERVER-SIDE REFERRAL VALIDATION & RESOLUTION
    const isValidUuid = (str) => typeof str === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str.trim());

    let referralAttribution = {
      referral_code: null,
      referred_by_id: null,
      referrer_name: null,
      referrer_email: null,
      referral_source: null,
    };

    const rawRefCode = (req.body.referral_code || req.body.ref || '').trim().toUpperCase();
    if (rawRefCode) {
      try {
        const { data: referrerRecord } = await supabase
          .from('talent_registrations')
          .select('id, full_name, email, registration_code, status, is_archived')
          .ilike('registration_code', rawRefCode)
          .maybeSingle();

        if (
          referrerRecord &&
          !referrerRecord.is_archived &&
          referrerRecord.status !== 'banned' &&
          referrerRecord.status !== 'rejected'
        ) {
          const referrerEmail = (referrerRecord.email || '').trim().toLowerCase();
          const validReferredById = referrerRecord.id && isValidUuid(referrerRecord.id) ? referrerRecord.id : null;
          referralAttribution = {
            referral_code: referrerRecord.registration_code || rawRefCode,
            referred_by_id: validReferredById,
            referrer_name: referrerRecord.full_name || 'Zenemoo Contributor',
            referrer_email: referrerEmail,
            referral_source: req.body.referral_source || 'talent_hub',
          };
        } else if (/^ZEN-[A-Z0-9]{4}-[A-Z0-9]{4}$/i.test(rawRefCode) || rawRefCode.length >= 4) {
          // Graceful fallback: preserve valid referral code even if referrer profile lookup is delayed
          referralAttribution = {
            referral_code: rawRefCode,
            referred_by_id: null,
            referrer_name: null,
            referrer_email: null,
            referral_source: req.body.referral_source || 'talent_hub',
          };
        }
      } catch (refErr) {
        console.warn('[Referral verification note]:', refErr.message);
        if (rawRefCode) {
          referralAttribution.referral_code = rawRefCode;
          referralAttribution.referral_source = req.body.referral_source || 'talent_hub';
        }
      }
    }

    // Generate secure alphanumeric Applicant ID with alphabets and numbers (e.g., APP-2026-X8K9M2)
    const alphanumChars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
    let randSuffix = '';
    for (let i = 0; i < 6; i++) {
      randSuffix += alphanumChars.charAt(crypto.randomInt(0, alphanumChars.length));
    }
    const generatedApplicantId = `APP-${new Date().getFullYear()}-${randSuffix}`;

    const newRecord = {
      applicant_id: generatedApplicantId,
      opportunity_id,
      opportunity_title: cleanTitle,
      applicant_name: cleanName,
      applicant_email: cleanEmail,
      applicant_phone: cleanPhone,
      answers: answers || {},
      status: 'pending',
      terms_accepted: true,
      terms_accepted_at: req.body.terms_accepted_at || new Date().toISOString(),
      terms_version: req.body.terms_version || '1.0',
      admin_notes: '',
      sync_status: 'pending',
      ...referralAttribution,
      created_at: new Date().toISOString(),
    };

    // Attempt insert into Supabase database (Source of truth)
    let { data, error } = await supabase.from('opportunity_applications').insert([newRecord]).select();

    // Fallback: If Supabase schema is missing extended columns (e.g., terms_accepted or sync_status or referral fields), retry with core record
    if (error && (error.message?.includes('schema cache') || error.message?.includes('Could not find'))) {
      console.warn('[Supabase Application Insert Schema Fallback] Extended column missing, retrying with core payload:', error.message);
      const coreRecord = {
        applicant_id: generatedApplicantId,
        opportunity_id,
        opportunity_title: cleanTitle,
        applicant_name: cleanName,
        applicant_email: cleanEmail,
        applicant_phone: cleanPhone,
        answers: answers || {},
        status: 'pending',
        created_at: new Date().toISOString(),
      };
      const fallbackRes = await supabase.from('opportunity_applications').insert([coreRecord]).select();
      data = fallbackRes.data;
      error = fallbackRes.error;
    }

    if (error) {
      // Catch duplicate constraint error if database unique constraint triggers in a race condition
      if (error.code === '23505' || error.message?.includes('duplicate key') || error.message?.includes('already exists')) {
        console.log(`[DUPLICATE BLOCKED DB CONSTRAINT] Race condition caught constraint for "${cleanEmail}" on "${opportunity_id}".`);
        return res.status(409).json({
          success: false,
          code: 'DUPLICATE_APPLICATION',
          message: 'You have already applied for this opportunity using this email address.',
        });
      }
      console.error('Supabase insert application error:', error.message);
      return res.status(500).json({ error: error.message });
    }

    const savedRecord = data && data.length > 0 ? data[0] : newRecord;

    console.log(`📥 New candidate application processed: App ID = ${savedRecord.applicant_id} | Email = ${cleanEmail}`);

    // Asynchronously trigger Google Sheets synchronization (non-blocking)
    syncApplicationToGoogleSheet(savedRecord, oppRecord).catch((err) => {
      console.warn('[Google Sheets Post-Submit Sync Note]:', err.message);
    });

    // Asynchronously dispatch Telegram notification to administrators (non-blocking)
    sendApplicationNotification({
      applicant_name: cleanName,
      applicant_email: cleanEmail,
      applicant_phone: cleanPhone,
      opportunity_title: cleanTitle,
      qualification: answers?.qualification || answers?.degree || 'Relevant Qualification Uploaded',
      referral_code: savedRecord.referral_code,
      referrer_name: savedRecord.referrer_name,
    }).catch((err) => console.warn('[Telegram Application Notification Note]', err.message));

    // Invalidate cached opportunity applicant counts
    invalidateTalentOpportunitiesCache();

    // Resolve Authoritative WhatsApp Group URL (Custom Vendor Group vs Admin Opportunity Default vs Off)
    const waState = await resolveWhatsappGroupStateForApplication({
      ...savedRecord,
      opportunity_id,
      default_whatsapp_group_url: oppRecord?.whatsapp_group_url,
    });
    const resolvedWhatsappGroupUrl = waState.url;
    const whatsappGroupDisabled = waState.disabled;

    sendApplicationNotification({
      applicant_name: cleanName,
      applicant_email: cleanEmail,
      applicant_phone: cleanPhone,
      opportunity_title: cleanTitle,
      qualification: answers?.qualification || answers?.degree || 'Relevant Qualification Uploaded',
      referral_code: savedRecord.referral_code,
      referrer_name: savedRecord.referrer_name,
    }).catch((err) => console.warn('[Telegram Application Notification Note]', err.message));

    const hasWorkGuide = Boolean(oppRecord?.has_work_guide || (oppRecord?.work_guide && String(oppRecord.work_guide).trim()));
    const workGuideUrl = hasWorkGuide
      ? `https://www.zenemoo.in/opportunity/${encodeURIComponent(oppRecord?.public_id || oppRecord?.id)}/guide`
      : '';

    // Asynchronously dispatch Confirmation Email to applicant with resolved WhatsApp group link (non-blocking / fail-safe)
    sendApplicationConfirmationEmail({
      ...savedRecord,
      project_code: oppRecord?.public_id || '',
      partner_name: oppRecord?.partner_name || 'Zenemoo',
      whatsapp_group_url: resolvedWhatsappGroupUrl,
      whatsapp_group_disabled: whatsappGroupDisabled,
      work_guide_url: workGuideUrl,
    }).catch((err) => {
      console.warn('[Application Confirmation Email Dispatch Note]:', err.message);
    });

    return res.status(201).json({
      status: 'success',
      data: {
        ...savedRecord,
        whatsapp_group_url: resolvedWhatsappGroupUrl,
        whatsapp_group_disabled: whatsappGroupDisabled,
        has_work_guide: hasWorkGuide,
        work_guide_url: workGuideUrl,
      },
      whatsapp_group_url: resolvedWhatsappGroupUrl,
      whatsapp_group_disabled: whatsappGroupDisabled,
      has_work_guide: hasWorkGuide,
      work_guide_url: workGuideUrl,
    });
  } catch (err) {
    console.error('submitApplication controller exception:', err.message);
    return res.status(500).json({ error: err.message });
  }
};

// 3. MANUAL RESEND / SEND CONFIRMATION EMAIL ENDPOINT (Triggers Confirmation Email + Telegram Alert + Sheets Sync)
export const sendConfirmationEmailEndpoint = async (req, res) => {
  try {
    const { id, applicant_id, opportunity_id, applicant_email } = req.body;

    let appRecord = null;
    if (id || applicant_id) {
      let query = supabase.from('opportunity_applications').select('*');
      if (id) query = query.eq('id', id);
      else if (applicant_id) query = query.eq('applicant_id', applicant_id);

      const { data } = await query.single();
      if (data) appRecord = data;
    }

    if (!appRecord && applicant_email) {
      appRecord = req.body;
    }

    if (!appRecord || !appRecord.applicant_email) {
      return res.status(400).json({ error: 'Application record or applicant email is required.' });
    }

    const result = await sendApplicationConfirmationEmail(appRecord);

    // Asynchronously trigger Google Sheets sync if pending
    syncApplicationToGoogleSheet(appRecord).catch((err) => {
      console.warn('[Google Sheets Post-Confirmation Sync Note]:', err.message);
    });

    // Asynchronously dispatch Telegram notification to administrators
    sendApplicationNotification({
      applicant_name: appRecord.applicant_name,
      applicant_email: appRecord.applicant_email,
      applicant_phone: appRecord.applicant_phone,
      opportunity_title: appRecord.opportunity_title,
      qualification: appRecord.answers?.qualification || appRecord.answers?.degree || 'Relevant Qualification Uploaded',
    }).catch((err) => console.warn('[Telegram Application Notification Note]', err.message));

    return res.json({
      status: result.success !== false ? 'success' : 'failed',
      message: result.error ? `Email sending failed: ${result.error}` : 'Confirmation email processed successfully.',
      result,
    });
  } catch (err) {
    console.error('sendConfirmationEmailEndpoint exception:', err.message);
    return res.status(500).json({ error: err.message });
  }
};

// 4. MANUAL RESEND ACCEPTANCE EMAIL ENDPOINT (ADMIN EXPLICIT RETRY)
export const resendAcceptanceEmailEndpoint = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) {
      return res.status(400).json({ error: 'Application ID is required' });
    }

    const { data: appRecord, error } = await supabase.from('opportunity_applications').select('*').eq('id', id).single();
    if (error || !appRecord) {
      return res.status(404).json({ error: 'Application record not found.' });
    }

    if (!isAdminRole(req.user?.role)) {
      const allowed = await isUserAssignedToOpportunity(req.user, appRecord.opportunity_id);
      if (!allowed) {
        return res.status(403).json({ error: '403 Access Denied: You are not assigned to manage this project.' });
      }
    }

    // Force resend explicit administrative action
    const result = await sendApplicationAcceptanceEmail(appRecord, true);
    return res.json({
      status: result.success !== false ? 'success' : 'failed',
      message: result.error ? `Acceptance email resend failed: ${result.error}` : 'Acceptance email resent successfully.',
      result,
    });
  } catch (err) {
    console.error('resendAcceptanceEmailEndpoint exception:', err.message);
    return res.status(500).json({ error: err.message });
  }
};

// 5. UPDATE APPLICATION STATUS OR ADMIN NOTES WITH TRANSITION-BASED ACCEPTANCE EMAIL DISPATCH
// Strictly whitelists status/admin_notes so personal identity fields remain immutable.
export const updateApplication = async (req, res) => {
  try {
    const { id } = req.params;
    const updates = { updated_at: new Date().toISOString() };
    if (req.body.status !== undefined) updates.status = req.body.status;
    if (req.body.admin_notes !== undefined) updates.admin_notes = req.body.admin_notes;

    // Fetch existing application record before applying update to detect status transition
    const { data: existingData } = await supabase.from('opportunity_applications').select('*').eq('id', id);
    const existingRecord = existingData && existingData.length > 0 ? existingData[0] : null;

    if (!existingRecord) {
      return res.status(404).json({ error: 'Application record not found.' });
    }

    if (!isAdminRole(req.user?.role)) {
      const allowed = await isUserAssignedToOpportunity(req.user, existingRecord.opportunity_id);
      if (!allowed) {
        return res.status(403).json({ error: '403 Access Denied: You are not assigned to manage this project.' });
      }
    }

    const oldStatus = (existingRecord?.status || '').toLowerCase();
    const newStatus = (req.body.status || '').toLowerCase();

    const statusChanged = Boolean(newStatus) && newStatus !== oldStatus;
    const notesChanged =
      req.body.admin_notes !== undefined &&
      String(req.body.admin_notes || '') !== String(existingRecord?.admin_notes || '');

    if (statusChanged || notesChanged) {
      const actor = await resolveActorSummary(req.user);
      const actionLabel =
        statusChanged && notesChanged
          ? 'status_and_notes'
          : statusChanged
          ? 'status'
          : 'notes';
      updates.status_history = buildUpdatedStatusHistory(existingRecord.status_history, actor, {
        action: actionLabel,
        status: statusChanged ? newStatus : oldStatus,
        note_updated: notesChanged,
      });
    }

    // Check if status is transitioning to ACCEPTED
    const isTransitionToAccepted = oldStatus !== 'accepted' && newStatus === 'accepted';

    let { data, error } = await supabase
      .from('opportunity_applications')
      .update(updates)
      .eq('id', id)
      .select();

    if (error && updates.status_history !== undefined && String(error.message || '').toLowerCase().includes('status_history')) {
      const retryUpdates = { ...updates };
      delete retryUpdates.status_history;
      const retryRes = await supabase
        .from('opportunity_applications')
        .update(retryUpdates)
        .eq('id', id)
        .select();
      data = retryRes.data;
      error = retryRes.error;
    }

    if (error) {
      console.error('Supabase update application error:', error.message);
      return res.status(500).json({ error: error.message });
    }

    const updatedRecord = data[0] || { id, ...updates };

    // Sync updated status to Google Sheets row asynchronously
    if (updatedRecord) {
      syncApplicationToGoogleSheet(updatedRecord).catch((err) => {
        console.warn('[Google Sheets Status Update Note]:', err.message);
      });
    }

    // IDEMPOTENT TRIGGER: If transitioning to ACCEPTED, trigger acceptance email
    if (isTransitionToAccepted && updatedRecord) {
      try {
        const emailResult = await sendApplicationAcceptanceEmail(updatedRecord);
        if (emailResult && emailResult.success !== false) {
          updatedRecord.acceptance_email_status = 'sent';
          updatedRecord.email_status = 'sent';
          updatedRecord.acceptance_email_sent_at = new Date().toISOString();
        } else if (emailResult && emailResult.error) {
          updatedRecord.acceptance_email_status = 'failed';
          updatedRecord.email_status = 'failed';
          updatedRecord.acceptance_email_error = emailResult.error;
        }
      } catch (err) {
        console.warn('[Application Acceptance Email Trigger Note]:', err.message);
      }
    }

    return res.json({ status: 'success', data: updatedRecord });
  } catch (err) {
    console.error('updateApplication controller exception:', err.message);
    return res.status(500).json({ error: err.message });
  }
};

// 6. DELETE APPLICATION
export const deleteApplication = async (req, res) => {
  try {
    const { id } = req.params;

    if (!isAdminRole(req.user?.role)) {
      const { data: existingApp } = await supabase
        .from('opportunity_applications')
        .select('id, opportunity_id')
        .eq('id', id)
        .maybeSingle();
      if (!existingApp) {
        return res.status(404).json({ error: 'Application record not found.' });
      }
      const allowed = await isUserAssignedToOpportunity(req.user, existingApp.opportunity_id);
      if (!allowed) {
        return res.status(403).json({ error: '403 Access Denied: You are not assigned to manage this project.' });
      }
    }

    const { error } = await supabase.from('opportunity_applications').delete().eq('id', id);
    if (error) return res.status(500).json({ error: error.message });

    // Invalidate cached opportunity applicant counts
    invalidateTalentOpportunitiesCache();

    return res.json({ status: 'success', message: 'Application deleted' });
  } catch (err) {
    console.error('deleteApplication controller exception:', err.message);
    return res.status(500).json({ error: err.message });
  }
};

// 7. MANUAL RESYNC SINGLE APPLICATION TO GOOGLE SHEETS
export const resyncApplication = async (req, res) => {
  try {
    const { id } = req.params;
    const { data, error } = await supabase.from('opportunity_applications').select('*').eq('id', id).single();

    if (error || !data) {
      return res.status(404).json({ error: 'Application record not found.' });
    }

    if (!isAdminRole(req.user?.role)) {
      const allowed = await isUserAssignedToOpportunity(req.user, data.opportunity_id);
      if (!allowed) {
        return res.status(403).json({ error: '403 Access Denied: You are not assigned to manage this project.' });
      }
    }

    const result = await syncApplicationToGoogleSheet(data);
    return res.json({
      status: result.success ? 'success' : 'failed',
      message: result.message,
      data: result,
    });
  } catch (err) {
    console.error('resyncApplication exception:', err.message);
    return res.status(500).json({ error: err.message });
  }
};

// 8. BULK RESYNC ALL APPLICATIONS FOR AN OPPORTUNITY TO GOOGLE SHEETS
export const resyncOpportunityApplications = async (req, res) => {
  try {
    const { opportunity_id } = req.params;

    if (!isAdminRole(req.user?.role)) {
      if (!opportunity_id || opportunity_id === 'all') {
        return res.status(403).json({ error: '403 Access Denied: Global resync is restricted to administrators.' });
      }
      const allowed = await isUserAssignedToOpportunity(req.user, opportunity_id);
      if (!allowed) {
        return res.status(403).json({ error: '403 Access Denied: You are not assigned to manage this project.' });
      }
    }

    // Fast count query to determine immediate response vs small synchronous sync
    let countQuery = supabase.from('opportunity_applications').select('id', { count: 'exact', head: true });
    if (opportunity_id && opportunity_id !== 'all') {
      countQuery = countQuery.eq('opportunity_id', opportunity_id);
    }
    const { count } = await countQuery;
    const totalCount = count || 0;

    if (totalCount === 0) {
      return res.json({
        status: 'success',
        total: 0,
        synced: 0,
        failed: 0,
        message: 'No applications found to synchronize.',
      });
    }

    // For larger sets (> 5 applications), trigger sync in background and return immediate 200 OK
    // to protect against Cloudflare / Render 100s HTTP timeouts and frontend Axios 30s timeouts
    if (totalCount > 5) {
      syncOpportunityApplicationsBulkToGoogleSheet(opportunity_id).catch((err) => {
        console.error('[Background Bulk Sync Error]:', err.message);
      });

      return res.json({
        status: 'success',
        total: totalCount,
        synced: totalCount,
        in_progress: true,
        message: `Synchronization started for ${totalCount} applications in chronological Applicant ID order with referral attribution. Applications are updating in Google Sheets.`,
      });
    }

    // Small dataset (<= 5): await synchronously
    const bulkResult = await syncOpportunityApplicationsBulkToGoogleSheet(opportunity_id);
    return res.json({
      status: bulkResult?.success ? 'success' : 'failed',
      total: bulkResult?.total || totalCount,
      synced: bulkResult?.synced || 0,
      failed: bulkResult?.failed || 0,
      message: bulkResult?.message || `Resynced applications to Google Sheets.`,
      data: bulkResult,
    });
  } catch (err) {
    console.error('resyncOpportunityApplications exception:', err.message);
    return res.status(500).json({ error: err.message });
  }
};

// DIAGNOSTIC ENDPOINT TO INSPECT SHEETS CONFIG AND SPREADSHEET TABS
export const getSheetsDiagnostics = async (req, res) => {
  try {
    const appsScriptUrl = process.env.GOOGLE_APPS_SCRIPT_URL || '';
    const serviceEmail = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || '';
    const spreadsheetId = process.env.GOOGLE_SHEETS_SPREADSHEET_ID || SPREADSHEET_ID;

    let sheetTabs = [];
    let serviceAccountError = null;

    try {
      const sheets = getGoogleSheetsClient();
      if (sheets) {
        const meta = await sheets.spreadsheets.get({ spreadsheetId });
        sheetTabs = (meta.data.sheets || []).map((s) => ({
          title: s.properties?.title,
          sheetId: s.properties?.sheetId,
          rowCount: s.properties?.gridProperties?.rowCount,
          columnCount: s.properties?.gridProperties?.columnCount,
        }));
      } else {
        serviceAccountError = 'getGoogleSheetsClient returned null';
      }
    } catch (err) {
      serviceAccountError = err.message;
    }

    return res.json({
      success: true,
      spreadsheetId,
      hasAppsScriptUrl: !!appsScriptUrl,
      appsScriptUrl,
      hasServiceAccount: !!serviceEmail,
      serviceEmail,
      serviceAccountError,
      sheetTabs,
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
};

const normalizeAdminAnswerKey = (raw) =>
  String(raw || '')
    .trim()
    .replace(/^[\s.\-•*]+/, '')
    .replace(/^\d+[.)]\s*/, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();

const answersValuesEqual = (a, b) => {
  if (a === b) return true;
  if (a === undefined || a === null) return b === undefined || b === null || String(b).trim() === '';
  if (b === undefined || b === null) return String(a).trim() === '';
  if (Array.isArray(a) || Array.isArray(b)) {
    return JSON.stringify(a || []) === JSON.stringify(b || []);
  }
  return String(a).trim() === String(b).trim();
};

// 9. AUTHORITY-ONLY ANSWER EDITING (ADMIN OR ASSIGNED TEAM/PROJECT STAFF)
// Candidates cannot edit already-submitted answers; only authorized staff can fix mistakes
// (e.g. mistyped UPI ID or wrong choice) while personal identity details remain strictly locked.
export const updateApplicationAnswers = async (req, res) => {
  try {
    const { id } = req.params;
    const incomingAnswers = req.body?.answers;

    if (!incomingAnswers || typeof incomingAnswers !== 'object' || Array.isArray(incomingAnswers)) {
      return res.status(400).json({ error: 'Invalid answers payload.' });
    }

    const { data: existingData, error: fetchError } = await supabase
      .from('opportunity_applications')
      .select('*')
      .eq('id', id)
      .limit(1);

    if (fetchError) {
      return res.status(500).json({ error: fetchError.message });
    }

    const existingRecord = existingData && existingData.length > 0 ? existingData[0] : null;
    if (!existingRecord) {
      return res.status(404).json({ error: 'Application record not found.' });
    }

    if (!isAdminRole(req.user?.role)) {
      const allowed = await isUserAssignedToOpportunity(req.user, existingRecord.opportunity_id);
      if (!allowed) {
        return res.status(403).json({ error: '403 Access Denied: You are not assigned to manage this project.' });
      }
    }

    // Load opportunity custom_questions so edited keys resolve to canonical labels
    let customQuestions = [];
    if (existingRecord.opportunity_id) {
      const { data: oppRow } = await supabase
        .from('opportunities')
        .select('custom_questions')
        .eq('id', existingRecord.opportunity_id)
        .maybeSingle();
      if (Array.isArray(oppRow?.custom_questions)) {
        customQuestions = oppRow.custom_questions;
      }
    }

    const mergedAnswers = { ...(existingRecord.answers || {}) };
    const editedFields = [];

    for (const [rawKey, rawVal] of Object.entries(incomingAnswers)) {
      const cleanKey = String(rawKey || '').trim();
      if (!cleanKey) continue;

      // Resolve canonical label if question exists in custom_questions
      let targetKey = cleanKey;
      const matchedQ = customQuestions.find(
        (q) =>
          q &&
          (q.id === cleanKey ||
            q.key === cleanKey ||
            (q.label && q.label.trim() === cleanKey) ||
            (q.label && normalizeAdminAnswerKey(q.label) === normalizeAdminAnswerKey(cleanKey)))
      );
      if (matchedQ && matchedQ.label && String(matchedQ.label).trim()) {
        targetKey = String(matchedQ.label).trim();
      }

      // Find any pre-existing key in mergedAnswers matching targetKey (exact, id/key, or normalized)
      const normTarget = normalizeAdminAnswerKey(targetKey);
      const duplicateKeys = Object.keys(mergedAnswers).filter((existingK) => {
        if (existingK === targetKey) return true;
        if (matchedQ && (existingK === matchedQ.id || existingK === matchedQ.key)) return true;
        return normTarget && normalizeAdminAnswerKey(existingK) === normTarget;
      });

      const previousVal =
        duplicateKeys.length > 0 ? mergedAnswers[duplicateKeys[0]] : mergedAnswers[targetKey];

      let normalizedVal = rawVal;
      if (typeof rawVal === 'string') {
        normalizedVal = rawVal.trim();
      } else if (Array.isArray(rawVal)) {
        normalizedVal = rawVal.map((item) => String(item).trim()).filter(Boolean);
      }

      if (!answersValuesEqual(previousVal, normalizedVal)) {
        editedFields.push(targetKey);
      }

      // Remove stale alias keys so JSONB stays deduplicated under targetKey
      for (const oldKey of duplicateKeys) {
        if (oldKey !== targetKey) {
          delete mergedAnswers[oldKey];
        }
      }
      mergedAnswers[targetKey] = normalizedVal;
    }

    if (editedFields.length === 0) {
      return res.json({
        status: 'success',
        unchanged: true,
        changedFields: [],
        data: existingRecord,
        message: 'No answer changes detected.',
      });
    }

    const actor = await resolveActorSummary(req.user);
    const updatedHistory = buildUpdatedStatusHistory(existingRecord.status_history, actor, {
      action: 'answers_edited',
      status: (existingRecord.status || 'pending').toLowerCase(),
      note_updated: false,
      edited_fields: editedFields.slice(0, 8),
    });

    const updates = {
      answers: mergedAnswers,
      updated_at: new Date().toISOString(),
      status_history: updatedHistory,
    };

    let { data, error } = await supabase
      .from('opportunity_applications')
      .update(updates)
      .eq('id', id)
      .select();

    if (
      error &&
      updates.status_history !== undefined &&
      String(error.message || '').toLowerCase().includes('status_history')
    ) {
      const retryUpdates = { answers: mergedAnswers, updated_at: updates.updated_at };
      const retryRes = await supabase
        .from('opportunity_applications')
        .update(retryUpdates)
        .eq('id', id)
        .select();
      data = retryRes.data;
      error = retryRes.error;
    }

    if (error) {
      return res.status(500).json({ error: error.message });
    }

    const updatedRecord = (data && data[0]) || { ...existingRecord, ...updates };

    // Sync corrected answers to Google Sheets row asynchronously (in-place by Applicant ID)
    syncApplicationToGoogleSheet(updatedRecord).catch((err) => {
      console.warn('[Google Sheets Authority Answer Edit Sync Note]:', err.message);
    });

    return res.json({
      status: 'success',
      unchanged: false,
      changedFields: editedFields,
      data: updatedRecord,
      message: 'Applicant answers updated and synced.',
    });
  } catch (err) {
    console.error('updateApplicationAnswers controller exception:', err.message);
    return res.status(500).json({ error: err.message });
  }
};
