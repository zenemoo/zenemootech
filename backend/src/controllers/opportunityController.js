import axios from 'axios';
import { supabase } from '../config/supabase.js';
import { ensureOpportunitySheetExists } from '../services/googleSheetsService.js';
import { sendZenemooNotification } from '../services/pushNotificationEngine.js';
import { getOrGenerateOpportunityOgImageUrl, generateOpportunitySvg } from '../services/opportunityOgImageService.js';
import { invalidateTalentOpportunitiesCache } from './talentHubController.js';
import { sanitizePostgrestFilter } from '../utils/postgrestSanitizer.js';
import {
  isAdminRole,
  getAssignedOpportunityIdsForUser,
  isUserAssignedToOpportunity,
  getAssignmentsMapForOpportunities,
  getAssignmentsForOpportunity,
  setAssignmentsForOpportunity,
  invalidateOpportunityAssignmentCache,
} from '../services/opportunityAssignmentService.js';

// In-Memory Public Cache (3-Minute TTL)
let opportunitiesCache = {
  data: null,
  timestamp: 0,
};
const OPPORTUNITIES_CACHE_TTL = 3 * 60 * 1000; // 3 minutes

// In-Memory Admin Cache (30-second TTL for fast admin operations)
let adminOpportunitiesCache = {
  data: null,
  timestamp: 0,
};
const ADMIN_OPPORTUNITIES_CACHE_TTL = 30 * 1000; // 30 seconds

// In-Memory Unlisted Work Guide Cache (2-minute TTL, cleared on edits)
const workGuideCache = new Map();
const WORK_GUIDE_CACHE_TTL = 2 * 60 * 1000;

const isWorkGuideSchemaError = (err) => {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || err || '').toLowerCase();
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    msg.includes('work_guide') ||
    msg.includes('has_work_guide')
  );
};

export const invalidateOpportunitiesCache = () => {
  opportunitiesCache = { data: null, timestamp: 0 };
  adminOpportunitiesCache = { data: null, timestamp: 0 };
  workGuideCache.clear();
  invalidateTalentOpportunitiesCache();
};

/**
 * Generates the next monotonic global Project ID in the format: ZEN-{TYPE}-{XXX}
 * Scans all existing opportunities in the database, extracts the highest sequence number,
 * and increments by 1.
 */
export const generateNextProjectCode = async (projectType = 'GEN') => {
  try {
    const rawType = String(projectType || 'GEN').toUpperCase().trim().replace(/[^A-Z0-9]/g, '');
    const cleanType = rawType.length > 0 ? rawType.substring(0, 6) : 'GEN';

    // Fetch all existing public_id from opportunities
    const { data: rows, error } = await supabase
      .from('opportunities')
      .select('public_id');

    let maxSeq = 0;
    if (!error && Array.isArray(rows)) {
      for (const row of rows) {
        const pid = String(row.public_id || '').trim().toUpperCase();
        // Match ZEN-{TYPE}-{NUM} or any trailing digits
        const match = pid.match(/^ZEN-[A-Z0-9]+-(\d+)$/i) || pid.match(/(\d+)$/);
        if (match && match[1]) {
          const num = parseInt(match[1], 10);
          if (!isNaN(num) && num > maxSeq) {
            maxSeq = num;
          }
        }
      }
    }

    const nextSeq = maxSeq + 1;
    const padded = String(nextSeq).padStart(3, '0');
    return `ZEN-${cleanType}-${padded}`;
  } catch (err) {
    console.warn('[generateNextProjectCode exception]:', err.message);
    return `ZEN-GEN-${Date.now().toString().slice(-3)}`;
  }
};

/**
 * Public preview endpoint to query the next auto-incremented Project ID
 */
export const getNextProjectCodePreview = async (req, res) => {
  try {
    const pType = req.query.type || req.query.project_type || 'GEN';
    const nextCode = await generateNextProjectCode(pType);
    return res.json({ status: 'success', next_code: nextCode });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

const OPPORTUNITY_PUBLIC_COLUMNS_BASE = 'id, position, title, partner_name, badge, status, description, company_logo, poster_url, public_id, features, requirements, language_skills, eligibility_criteria, whatsapp_group_url, whatsapp_channel_url, telegram_url, contact_support_url, linkedin_post_url, x_post_url, facebook_post_url, instagram_url, youtube_url, other_social_url, application_post_url, pdf_link, contact_details, custom_questions, action_url, about_project, what_you_will_do, experience_requirements, equipment_requirements, internet_requirements, working_hours, project_duration, payment_info, payment_frequency, work_mode, availability_requirement, project_highlights, benefits, why_join, important_notes, created_at, updated_at';
const OPPORTUNITY_PUBLIC_COLUMNS = `${OPPORTUNITY_PUBLIC_COLUMNS_BASE}, has_work_guide`;

// 1. GET PUBLIC OPPORTUNITY PROGRAMS (Sorted by position ASC, excluding drafts)
export const getOpportunities = async (req, res) => {
  try {
    const now = Date.now();
    if (opportunitiesCache.data && now - opportunitiesCache.timestamp < OPPORTUNITIES_CACHE_TTL) {
      return res.json({ status: 'success', data: opportunitiesCache.data, cached: true });
    }

    let { data, error } = await supabase
      .from('opportunities')
      .select(OPPORTUNITY_PUBLIC_COLUMNS)
      .neq('status', 'draft')
      .order('position', { ascending: true });

    if (error && isWorkGuideSchemaError(error)) {
      const fb = await supabase
        .from('opportunities')
        .select(OPPORTUNITY_PUBLIC_COLUMNS_BASE)
        .neq('status', 'draft')
        .order('position', { ascending: true });
      data = fb.data;
      error = fb.error;
    }

    if (error) {
      console.error('Supabase fetch opportunities error:', error.message);
      return res.status(500).json({ error: error.message });
    }

    const rawList = data || [];
    const resultList = rawList.map((item) => ({
      ...item,
      has_work_guide: Boolean(item.has_work_guide),
      project_code: item.public_id || '',
    }));
    opportunitiesCache = {
      data: resultList,
      timestamp: Date.now(),
    };

    return res.json({ status: 'success', data: resultList });
  } catch (err) {
    console.error('getOpportunities controller exception:', err.message);
    return res.status(500).json({ error: err.message });
  }
};

const ADMIN_OPPORTUNITY_CARD_COLUMNS_BASE = 'id, position, title, partner_name, badge, status, description, about_project, poster_url, public_id, features, project_highlights, work_mode, payment_info, pdf_link, created_at, updated_at';
const ADMIN_OPPORTUNITY_CARD_COLUMNS = `${ADMIN_OPPORTUNITY_CARD_COLUMNS_BASE}, has_work_guide`;

// 1B. GET ALL OPPORTUNITIES FOR ADMIN (Supports low-egress DB pagination when page/pageSize supplied)
export const getAdminOpportunities = async (req, res) => {
  try {
    const { page, pageSize, limit, search, status } = req.query || {};
    const isPaginated = page !== undefined || pageSize !== undefined || limit !== undefined;

    if (isPaginated) {
      const pageNum = Math.max(1, parseInt(page, 10) || 1);
      const limitNum = Math.max(1, Math.min(50, parseInt(pageSize || limit, 10) || 6));
      const from = (pageNum - 1) * limitNum;
      const to = from + limitNum - 1;

      const buildQuery = (cols) => {
        let qBuilder = supabase
          .from('opportunities')
          .select(cols, { count: 'exact' });
        if (status && String(status).trim() && String(status).toLowerCase() !== 'all') {
          qBuilder = qBuilder.ilike('status', String(status).trim());
        }
        if (search && String(search).trim()) {
          const q = sanitizePostgrestFilter(search);
          if (q) {
            qBuilder = qBuilder.or(`title.ilike.%${q}%,partner_name.ilike.%${q}%,public_id.ilike.%${q}%,status.ilike.%${q}%`);
          }
        }
        return qBuilder.order('position', { ascending: true }).range(from, to);
      };

      // Run paginated rows + zero-row head:true counts in parallel for minimal Supabase egress
      let [mainRes, totalAllRes, activeRes, posterRes] = await Promise.all([
        buildQuery(ADMIN_OPPORTUNITY_CARD_COLUMNS),
        supabase.from('opportunities').select('id', { count: 'exact', head: true }),
        supabase.from('opportunities').select('id', { count: 'exact', head: true }).eq('status', 'active'),
        supabase.from('opportunities').select('id', { count: 'exact', head: true }).not('poster_url', 'is', null).neq('poster_url', ''),
      ]);

      if (mainRes.error && isWorkGuideSchemaError(mainRes.error)) {
        mainRes = await buildQuery(ADMIN_OPPORTUNITY_CARD_COLUMNS_BASE);
      }

      if (mainRes.error) {
        console.error('Supabase fetch paginated admin opportunities error:', mainRes.error.message);
        return res.status(500).json({ error: mainRes.error.message });
      }

      const pageRows = mainRes.data || [];

      // Fetch applicant counts ONLY for the opportunities on this page using head:true (zero application rows transferred)
      const countResults = await Promise.all(
        pageRows.map((item) =>
          supabase
            .from('opportunity_applications')
            .select('id', { count: 'exact', head: true })
            .eq('opportunity_id', item.id)
        )
      );

      const assignmentsMap = await getAssignmentsMapForOpportunities(pageRows.map((r) => r.id));

      const resultList = pageRows.map((item, idx) => {
        const assignedIds = assignmentsMap.get(String(item.id)) || [];
        return {
          ...item,
          project_code: item.public_id || '',
          applicant_count: countResults[idx]?.count ?? 0,
          assigned_user_ids: assignedIds,
          assigned_count: assignedIds.length,
        };
      });

      const total = typeof mainRes.count === 'number' ? mainRes.count : resultList.length;
      const totalCount = typeof totalAllRes?.count === 'number' ? totalAllRes.count : total;
      const activeCount = typeof activeRes?.count === 'number' ? activeRes.count : 0;
      const posterCount = typeof posterRes?.count === 'number' ? posterRes.count : 0;

      return res.json({
        status: 'success',
        success: true,
        count: resultList.length,
        total,
        page: pageNum,
        pageSize: limitNum,
        totalPages: Math.max(1, Math.ceil(total / limitNum)),
        totalCount,
        activeCount,
        posterCount,
        data: resultList,
      });
    }

    const now = Date.now();
    if (adminOpportunitiesCache.data && now - adminOpportunitiesCache.timestamp < ADMIN_OPPORTUNITIES_CACHE_TTL) {
      return res.json({ status: 'success', data: adminOpportunitiesCache.data, cached: true });
    }

    const { data, error } = await supabase
      .from('opportunities')
      .select('*')
      .order('position', { ascending: true });

    if (error) {
      console.error('Supabase fetch admin opportunities error:', error.message);
      return res.status(500).json({ error: error.message });
    }

    const rawList = data || [];
    const resultList = rawList.map((item) => ({
      ...item,
      project_code: item.public_id || '',
    }));
    adminOpportunitiesCache = {
      data: resultList,
      timestamp: Date.now(),
    };

    return res.json({ status: 'success', data: resultList });
  } catch (err) {
    console.error('getAdminOpportunities controller exception:', err.message);
    return res.status(500).json({ error: err.message });
  }
};

// 1B-ASSIGNED. GET SCOPED OPPORTUNITIES FOR LOGGED-IN TEAM / HR / PORTAL USER
export const getAssignedOpportunities = async (req, res) => {
  try {
    if (isAdminRole(req.user?.role)) {
      return getAdminOpportunities(req, res);
    }

    const assignedIds = await getAssignedOpportunityIdsForUser(req.user);
    if (!Array.isArray(assignedIds) || assignedIds.length === 0) {
      return res.json({
        status: 'success',
        success: true,
        count: 0,
        total: 0,
        page: 1,
        pageSize: Number(req.query?.pageSize || 12) || 12,
        totalPages: 1,
        totalCount: 0,
        activeCount: 0,
        posterCount: 0,
        data: [],
      });
    }

    const { page, pageSize, limit, search, status } = req.query || {};
    const isPaginated = page !== undefined || pageSize !== undefined || limit !== undefined;

    let pageNum = 1;
    let limitNum = 50;
    const buildAssignedQuery = (cols) => {
      let qBuilder = supabase
        .from('opportunities')
        .select(cols, { count: 'exact' })
        .in('id', assignedIds);

      if (status && String(status).trim() && String(status).toLowerCase() !== 'all') {
        qBuilder = qBuilder.ilike('status', String(status).trim());
      }

      if (search && String(search).trim()) {
        const q = sanitizePostgrestFilter(search);
        if (q) {
          qBuilder = qBuilder.or(`title.ilike.%${q}%,partner_name.ilike.%${q}%,public_id.ilike.%${q}%,status.ilike.%${q}%`);
        }
      }

      qBuilder = qBuilder.order('position', { ascending: true });
      if (isPaginated) {
        pageNum = Math.max(1, parseInt(page, 10) || 1);
        limitNum = Math.max(1, Math.min(50, parseInt(pageSize || limit, 10) || 12));
        const from = (pageNum - 1) * limitNum;
        const to = from + limitNum - 1;
        qBuilder = qBuilder.range(from, to);
      }
      return qBuilder;
    };

    let [mainRes, activeRes] = await Promise.all([
      buildAssignedQuery(ADMIN_OPPORTUNITY_CARD_COLUMNS),
      supabase
        .from('opportunities')
        .select('id', { count: 'exact', head: true })
        .in('id', assignedIds)
        .eq('status', 'active'),
    ]);

    if (mainRes.error && isWorkGuideSchemaError(mainRes.error)) {
      mainRes = await buildAssignedQuery(ADMIN_OPPORTUNITY_CARD_COLUMNS_BASE);
    }

    if (mainRes.error) {
      return res.status(500).json({ error: mainRes.error.message });
    }

    const rows = mainRes.data || [];
    const countResults = await Promise.all(
      rows.map((item) =>
        supabase
          .from('opportunity_applications')
          .select('id', { count: 'exact', head: true })
          .eq('opportunity_id', item.id)
      )
    );

    const resultList = rows.map((item, idx) => ({
      ...item,
      project_code: item.public_id || '',
      applicant_count: countResults[idx]?.count ?? 0,
    }));

    const total = typeof mainRes.count === 'number' ? mainRes.count : resultList.length;
    const activeCount = typeof activeRes?.count === 'number' ? activeRes.count : 0;

    return res.json({
      status: 'success',
      success: true,
      count: resultList.length,
      total,
      page: pageNum,
      pageSize: limitNum,
      totalPages: Math.max(1, Math.ceil(total / limitNum)),
      totalCount: assignedIds.length,
      activeCount,
      posterCount: resultList.filter((r) => Boolean(r.poster_url)).length,
      data: resultList,
    });
  } catch (err) {
    console.error('getAssignedOpportunities exception:', err.message);
    return res.status(500).json({ error: err.message });
  }
};

// 1B-META. ADMIN: GET / PUT ASSIGNED USERS FOR AN OPPORTUNITY
export const getOpportunityAssignments = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) return res.status(400).json({ error: 'Opportunity ID is required' });

    const rows = await getAssignmentsForOpportunity(id);
    return res.json({
      status: 'success',
      success: true,
      opportunity_id: id,
      assigned_user_ids: rows.map((r) => r.user_account_id),
      assignments: rows,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

export const updateOpportunityAssignments = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) return res.status(400).json({ error: 'Opportunity ID is required' });

    const userIds = Array.isArray(req.body?.user_account_ids)
      ? req.body.user_account_ids
      : Array.isArray(req.body?.userIds)
      ? req.body.userIds
      : [];

    const savedIds = await setAssignmentsForOpportunity(id, userIds, req.user?.email || 'admin@zenemoo.in');
    invalidateOpportunitiesCache();

    return res.json({
      status: 'success',
      success: true,
      opportunity_id: id,
      assigned_user_ids: savedIds,
      assigned_count: savedIds.length,
      message: `Updated project assignments (${savedIds.length} member${savedIds.length === 1 ? '' : 's'} assigned).`,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

// 1C. GET SINGLE OPPORTUNITY FULL DETAILS FOR ADMIN OR ASSIGNED MEMBER (On-demand fetch when editing to minimize list egress)
export const getAdminOpportunityById = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) {
      return res.status(400).json({ error: 'Opportunity ID is required' });
    }

    if (!isAdminRole(req.user?.role)) {
      const allowed = await isUserAssignedToOpportunity(req.user, id);
      if (!allowed) {
        return res.status(403).json({ error: '403 Access Denied: You are not assigned to manage this project.' });
      }
    }

    const { data, error } = await supabase
      .from('opportunities')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (error) {
      console.error('Supabase fetch single admin opportunity error:', error.message);
      return res.status(500).json({ error: error.message });
    }

    if (!data) {
      return res.status(404).json({ error: 'Opportunity not found' });
    }

    return res.json({
      status: 'success',
      data: {
        ...data,
        project_code: data.public_id || '',
      },
    });
  } catch (err) {
    console.error('getAdminOpportunityById controller exception:', err.message);
    return res.status(500).json({ error: err.message });
  }
};

// Canonical Whitelist & Normalizer for all supported opportunity fields
export const sanitizeOpportunityPayload = (body, isCreate = false, fallbackPosition = 1) => {
  const opTitle = body.title || body.name || (isCreate ? 'New Opportunity Program' : undefined);
  const partnerName = body.partner_name || (isCreate ? 'Zenemoo' : undefined);

  const payload = {};

  // Core Fields
  if (opTitle !== undefined) payload.title = String(opTitle).trim();
  if (partnerName !== undefined) payload.partner_name = String(partnerName).trim();
  if (body.badge !== undefined) payload.badge = body.badge ? String(body.badge).trim() : null;
  if (body.status !== undefined) payload.status = body.status || 'active';
  if (body.description !== undefined) payload.description = String(body.description || '').trim();
  if (body.action_url !== undefined) payload.action_url = String(body.action_url || '').trim();
  if (body.public_id !== undefined || body.project_code !== undefined) {
    const rawCode = body.project_code !== undefined ? body.project_code : body.public_id;
    payload.public_id = rawCode ? String(rawCode).trim() : null;
  }
  if (body.position !== undefined || isCreate) {
    const pos = Number(body.position);
    payload.position = (!pos || isNaN(pos) || pos < 1) ? fallbackPosition : pos;
  }

  // Media
  if (body.company_logo !== undefined) payload.company_logo = body.company_logo ? String(body.company_logo).trim() : null;
  if (body.poster_url !== undefined || body.image_url !== undefined) {
    const pUrl = body.poster_url || body.image_url;
    payload.poster_url = pUrl ? String(pUrl).trim() : null;
  }

  // Social & Communication Links
  if (body.whatsapp_group_url !== undefined) payload.whatsapp_group_url = body.whatsapp_group_url ? String(body.whatsapp_group_url).trim() : null;
  if (body.whatsapp_channel_url !== undefined) payload.whatsapp_channel_url = body.whatsapp_channel_url ? String(body.whatsapp_channel_url).trim() : null;
  if (body.telegram_url !== undefined) payload.telegram_url = body.telegram_url ? String(body.telegram_url).trim() : null;
  if (body.contact_support_url !== undefined) payload.contact_support_url = body.contact_support_url ? String(body.contact_support_url).trim() : null;
  if (body.linkedin_post_url !== undefined) payload.linkedin_post_url = body.linkedin_post_url ? String(body.linkedin_post_url).trim() : null;
  if (body.x_post_url !== undefined) payload.x_post_url = body.x_post_url ? String(body.x_post_url).trim() : null;
  if (body.facebook_post_url !== undefined) payload.facebook_post_url = body.facebook_post_url ? String(body.facebook_post_url).trim() : null;
  if (body.instagram_url !== undefined) payload.instagram_url = body.instagram_url ? String(body.instagram_url).trim() : null;
  if (body.youtube_url !== undefined) payload.youtube_url = body.youtube_url ? String(body.youtube_url).trim() : null;
  if (body.other_social_url !== undefined) payload.other_social_url = body.other_social_url ? String(body.other_social_url).trim() : null;
  if (body.application_post_url !== undefined) payload.application_post_url = body.application_post_url ? String(body.application_post_url).trim() : null;
  if (body.pdf_link !== undefined) payload.pdf_link = body.pdf_link ? String(body.pdf_link).trim() : null;

  // Contact Details JSON
  if (body.contact_details !== undefined) {
    if (body.contact_details && typeof body.contact_details === 'object' && !Array.isArray(body.contact_details)) {
      payload.contact_details = {
        contact_person: body.contact_details.contact_person ? String(body.contact_details.contact_person).trim() : undefined,
        email: body.contact_details.email ? String(body.contact_details.email).trim() : undefined,
        phone: body.contact_details.phone ? String(body.contact_details.phone).trim() : undefined,
      };
    } else {
      payload.contact_details = {};
    }
  }

  // Work Information
  if (body.work_mode !== undefined) payload.work_mode = body.work_mode ? String(body.work_mode).trim() : 'remote';
  if (body.working_hours !== undefined) payload.working_hours = body.working_hours ? String(body.working_hours).trim() : null;
  if (body.payment_info !== undefined) payload.payment_info = body.payment_info ? String(body.payment_info).trim() : null;
  if (body.payment_frequency !== undefined) payload.payment_frequency = body.payment_frequency ? String(body.payment_frequency).trim() : null;
  if (body.project_duration !== undefined) payload.project_duration = body.project_duration ? String(body.project_duration).trim() : null;
  if (body.availability_requirement !== undefined) payload.availability_requirement = body.availability_requirement ? String(body.availability_requirement).trim() : null;

  // Project Scope & Requirements
  if (body.about_project !== undefined) payload.about_project = body.about_project ? String(body.about_project).trim() : null;
  if (body.what_you_will_do !== undefined) payload.what_you_will_do = Array.isArray(body.what_you_will_do) ? body.what_you_will_do.map((s) => String(s).trim()).filter(Boolean) : [];
  if (body.language_skills !== undefined) payload.language_skills = Array.isArray(body.language_skills) ? body.language_skills.map((s) => String(s).trim()).filter(Boolean) : [];
  if (body.requirements !== undefined) payload.requirements = Array.isArray(body.requirements) ? body.requirements.map((s) => String(s).trim()).filter(Boolean) : [];
  if (body.eligibility_criteria !== undefined) payload.eligibility_criteria = Array.isArray(body.eligibility_criteria) ? body.eligibility_criteria.map((s) => String(s).trim()).filter(Boolean) : [];
  if (body.experience_requirements !== undefined) payload.experience_requirements = body.experience_requirements ? String(body.experience_requirements).trim() : null;
  if (body.equipment_requirements !== undefined) payload.equipment_requirements = body.equipment_requirements ? String(body.equipment_requirements).trim() : null;
  if (body.internet_requirements !== undefined) payload.internet_requirements = body.internet_requirements ? String(body.internet_requirements).trim() : null;

  // Highlights & Benefits
  if (body.project_highlights !== undefined) payload.project_highlights = Array.isArray(body.project_highlights) ? body.project_highlights.map((s) => String(s).trim()).filter(Boolean) : [];
  if (body.benefits !== undefined) payload.benefits = Array.isArray(body.benefits) ? body.benefits.map((s) => String(s).trim()).filter(Boolean) : [];
  if (body.why_join !== undefined) payload.why_join = body.why_join ? String(body.why_join).trim() : null;
  if (body.important_notes !== undefined) payload.important_notes = body.important_notes ? String(body.important_notes).trim() : null;

  // Custom Form Builder Questions & Legacy Features
  if (body.custom_questions !== undefined) payload.custom_questions = Array.isArray(body.custom_questions) ? body.custom_questions : [];
  if (body.features !== undefined) payload.features = Array.isArray(body.features) ? body.features.map((s) => String(s).trim()).filter(Boolean) : [];

  // Optional Per-Project Work Guide (Markdown / Text / Code / HTML)
  if (body.work_guide !== undefined) {
    const rawGuide = body.work_guide === null ? '' : String(body.work_guide).replace(/\r\n/g, '\n');
    const trimmedGuide = rawGuide.trim();
    payload.work_guide = trimmedGuide ? trimmedGuide : null;
    payload.has_work_guide = Boolean(trimmedGuide);
  }

  return payload;
};

// 2. CREATE NEW OPPORTUNITY PROGRAM
export const createOpportunity = async (req, res) => {
  try {
    const rawPos = Number(req.body.position);
    let finalPosition = (!rawPos || isNaN(rawPos) || rawPos < 1) ? 1 : rawPos;

    // Shift existing records >= finalPosition by +1
    const { data: existingRows } = await supabase
      .from('opportunities')
      .select('id, position')
      .order('position', { ascending: true });

    if (Array.isArray(existingRows) && existingRows.length > 0) {
      for (let i = 0; i < existingRows.length; i++) {
        const row = existingRows[i];
        const newPos = (i >= finalPosition - 1) ? (i + 2) : (i + 1);
        await supabase.from('opportunities').update({ position: 10000 + newPos }).eq('id', row.id);
      }
      for (let i = 0; i < existingRows.length; i++) {
        const row = existingRows[i];
        const newPos = (i >= finalPosition - 1) ? (i + 2) : (i + 1);
        await supabase.from('opportunities').update({ position: newPos }).eq('id', row.id);
      }
    }

    const newRecord = sanitizeOpportunityPayload(req.body, true, finalPosition);

    // Auto-generate monotonic unique global Project ID if not explicitly provided
    if (!newRecord.public_id) {
      newRecord.public_id = await generateNextProjectCode(req.body.project_type || 'GEN');
    }

    let { data, error } = await supabase
      .from('opportunities')
      .insert([newRecord])
      .select();

    if (error && isWorkGuideSchemaError(error)) {
      console.warn('[createOpportunity WorkGuide Schema Fallback] Run supabase/migrations/20261222_opportunity_work_guide.sql');
      const fallbackRecord = { ...newRecord };
      delete fallbackRecord.work_guide;
      delete fallbackRecord.has_work_guide;
      const fb = await supabase.from('opportunities').insert([fallbackRecord]).select();
      data = fb.data;
      error = fb.error;
    }

    if (error) {
      console.error('Supabase insert opportunity error:', error.message);
      return res.status(500).json({ error: error.message });
    }

    const createdRecord = data[0];

    // Asynchronously pre-generate and warm Design 2 Social Card on Cloudinary
    getOrGenerateOpportunityOgImageUrl(createdRecord).catch((imgErr) => {
      console.warn('[Social OG Image Prewarm Note]:', imgErr.message);
    });

    // Asynchronously pre-create dedicated sheet tab in Google Sheets for this new project
    ensureOpportunitySheetExists(createdRecord).catch((sheetErr) => {
      console.warn('[Google Sheets Ensure Sheet Note]:', sheetErr.message);
    });

    // AUTOMATIC OPPORTUNITY PUSH NOTIFICATION (Fires ONLY after successful DB insert)
    let notificationSummary = null;
    try {
      const notifRes = await sendZenemooNotification({
        notification_type: 'opportunity_published',
        title: '🎯 New Opportunity Available',
        message: `A new opportunity "${createdRecord.title}" is now available. Check the opportunity details and apply now.`,
        url: `/opportunities`,
        opportunity_id: createdRecord.id,
        target_type: 'broadcast',
      });
      notificationSummary = notifRes?.summary?.formatted_summary;
    } catch (notifErr) {
      console.warn('[Automatic Opportunity Notification Error]:', notifErr.message);
    }

    invalidateOpportunitiesCache();
    // Return updated full list with notification dispatch status
    const { data: fullList } = await supabase.from('opportunities').select('*').order('position', { ascending: true });
    return res.status(201).json({
      status: 'success',
      data: createdRecord,
      opportunities: fullList,
      notification_sent: true,
      notification_summary: notificationSummary || 'Notification sent to active subscribers.',
    });
  } catch (err) {
    console.error('createOpportunity controller exception:', err.message);
    return res.status(500).json({ error: err.message });
  }
};

// 3. UPDATE OPPORTUNITY PROGRAM (Idempotent — NO opportunity notification sent on edits!)
export const updateOpportunity = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isAdminRole(req.user?.role)) {
      const allowed = await isUserAssignedToOpportunity(req.user, id);
      if (!allowed) {
        return res.status(403).json({ error: '403 Access Denied: You are not assigned to edit this project.' });
      }
    }
    const sanitized = sanitizeOpportunityPayload(req.body, false);
    const updates = { ...sanitized, updated_at: new Date().toISOString() };

    let { data, error } = await supabase
      .from('opportunities')
      .update(updates)
      .eq('id', id)
      .select();

    if (error && isWorkGuideSchemaError(error)) {
      console.warn('[updateOpportunity WorkGuide Schema Fallback] Run supabase/migrations/20261222_opportunity_work_guide.sql');
      const fallbackUpdates = { ...updates };
      delete fallbackUpdates.work_guide;
      delete fallbackUpdates.has_work_guide;
      const fb = await supabase
        .from('opportunities')
        .update(fallbackUpdates)
        .eq('id', id)
        .select();
      data = fb.data;
      error = fb.error;
    }

    if (error) {
      console.error('Supabase update opportunity error:', error.message);
      return res.status(500).json({ error: error.message });
    }

    const updatedRecord = data[0];

    // Asynchronously refresh Design 2 Social Card on Cloudinary with updated details
    if (updatedRecord) {
      getOrGenerateOpportunityOgImageUrl(updatedRecord).catch((imgErr) => {
        console.warn('[Social OG Image Refresh Note]:', imgErr.message);
      });
    }

    // Pre-create/verify dedicated sheet tab in Google Sheets
    if (updatedRecord) {
      ensureOpportunitySheetExists(updatedRecord).catch((sheetErr) => {
        console.warn('[Google Sheets Ensure Sheet Note]:', sheetErr.message);
      });
    }

    invalidateOpportunitiesCache();
    let fullList = [];
    if (isAdminRole(req.user?.role)) {
      const { data: listData } = await supabase.from('opportunities').select('*').order('position', { ascending: true });
      fullList = listData || [];
    } else {
      const assignedIds = await getAssignedOpportunityIdsForUser(req.user);
      if (assignedIds.length > 0) {
        const { data: listData } = await supabase
          .from('opportunities')
          .select('*')
          .in('id', assignedIds)
          .order('position', { ascending: true });
        fullList = listData || [];
      }
    }
    return res.json({ status: 'success', data: updatedRecord, opportunities: fullList });
  } catch (err) {
    console.error('updateOpportunity controller exception:', err.message);
    return res.status(500).json({ error: err.message });
  }
};

// 4. REORDER OPPORTUNITY POSITION
export const reorderOpportunity = async (req, res) => {
  try {
    const { id } = req.params;
    const { newPosition } = req.body;
    const targetPos = Number(newPosition);

    if (isNaN(targetPos) || targetPos < 1) {
      return res.status(400).json({ error: 'Invalid newPosition integer' });
    }

    // Fetch current list
    const { data: allOps, error: fetchErr } = await supabase
      .from('opportunities')
      .select('id, position')
      .order('position', { ascending: true });

    if (fetchErr) return res.status(500).json({ error: fetchErr.message });

    const currentIdx = allOps.findIndex((p) => p.id === id);
    if (currentIdx === -1) return res.status(404).json({ error: 'Opportunity not found' });

    const clampedPos = Math.max(1, Math.min(targetPos, allOps.length));
    const [moved] = allOps.splice(currentIdx, 1);
    allOps.splice(clampedPos - 1, 0, moved);

    // 2-Phase Offset Update
    for (let i = 0; i < allOps.length; i++) {
      await supabase.from('opportunities').update({ position: 10000 + i + 1 }).eq('id', allOps[i].id);
    }
    for (let i = 0; i < allOps.length; i++) {
      await supabase.from('opportunities').update({ position: i + 1 }).eq('id', allOps[i].id);
    }

    invalidateOpportunitiesCache();
    const { data: fullList } = await supabase.from('opportunities').select('*').order('position', { ascending: true });
    return res.json({ status: 'success', opportunities: fullList });
  } catch (err) {
    console.error('reorderOpportunity exception:', err.message);
    return res.status(500).json({ error: err.message });
  }
};

// 5. DELETE OPPORTUNITY PROGRAM
export const deleteOpportunity = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isAdminRole(req.user?.role)) {
      const allowed = await isUserAssignedToOpportunity(req.user, id);
      if (!allowed) {
        return res.status(403).json({ error: '403 Access Denied: You are not assigned to delete this project.' });
      }
    }

    const { error } = await supabase.from('opportunities').delete().eq('id', id);
    if (error) return res.status(500).json({ error: error.message });
    invalidateOpportunityAssignmentCache();

    // Re-index remaining positions
    const { data: remaining } = await supabase.from('opportunities').select('id').order('position', { ascending: true });
    if (remaining && remaining.length > 0) {
      for (let i = 0; i < remaining.length; i++) {
        await supabase.from('opportunities').update({ position: 10000 + i + 1 }).eq('id', remaining[i].id);
      }
      for (let i = 0; i < remaining.length; i++) {
        await supabase.from('opportunities').update({ position: i + 1 }).eq('id', remaining[i].id);
      }
    }

    invalidateOpportunitiesCache();
    let fullList = [];
    if (isAdminRole(req.user?.role)) {
      const { data: listData } = await supabase.from('opportunities').select('*').order('position', { ascending: true });
      fullList = listData || [];
    } else {
      const assignedIds = await getAssignedOpportunityIdsForUser(req.user);
      if (assignedIds.length > 0) {
        const { data: listData } = await supabase
          .from('opportunities')
          .select('*')
          .in('id', assignedIds)
          .order('position', { ascending: true });
        fullList = listData || [];
      }
    }
    return res.json({ status: 'success', opportunities: fullList });
  } catch (err) {
    console.error('deleteOpportunity controller exception:', err.message);
    return res.status(500).json({ error: err.message });
  }
};

// 6. GET OPPORTUNITY OPEN GRAPH PREVIEW IMAGE (Design 2 Minimalist Obsidian)
export const getOpportunityOgImage = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) return res.redirect(302, 'https://www.zenemoo.in/assets/logo.png');

    let opp = null;
    if (opportunitiesCache.data) {
      opp = opportunitiesCache.data.find((o) => o.id === id || o.public_id === id);
    }
    if (!opp) {
      const { data, error } = await supabase
        .from('opportunities')
        .select(OPPORTUNITY_PUBLIC_COLUMNS)
        .or(`id.eq.${id},public_id.eq.${id}`)
        .maybeSingle();
      if (!error && data) opp = data;
    }

    if (!opp) {
      return res.redirect(302, 'https://www.zenemoo.in/assets/logo.png');
    }

    if (req.query.format === 'svg') {
      const svg = generateOpportunitySvg(opp);
      res.setHeader('Content-Type', 'image/svg+xml');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.send(svg);
    }

    const cdnUrl = await getOrGenerateOpportunityOgImageUrl(opp);
    try {
      const imgRes = await axios.get(cdnUrl, { responseType: 'stream' });
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=2592000, immutable');
      return imgRes.data.pipe(res);
    } catch (_) {
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.redirect(302, cdnUrl);
    }
  } catch (err) {
    console.error('getOpportunityOgImage error:', err.message);
    return res.redirect(302, 'https://www.zenemoo.in/assets/logo.png');
  }
};

// 7. GET OPPORTUNITY SHARE CARD METADATA & PREVIEW (Public API for Sharing UI)
export const getOpportunityShareCard = async (req, res) => {
  try {
    const { id } = req.params;
    let opp = null;
    if (opportunitiesCache.data) {
      opp = opportunitiesCache.data.find((o) => o.id === id || o.public_id === id);
    }
    if (!opp) {
      const { data, error } = await supabase
        .from('opportunities')
        .select(OPPORTUNITY_PUBLIC_COLUMNS)
        .or(`id.eq.${id},public_id.eq.${id}`)
        .maybeSingle();
      if (!error && data) opp = data;
    }

    if (!opp) {
      return res.status(404).json({ error: 'Opportunity not found' });
    }

    const ogImageUrl = await getOrGenerateOpportunityOgImageUrl(opp);
    const projectCode = opp.public_id || '';
    const pageUrl = `https://www.zenemoo.in/opportunity/${opp.id}`;
    const shareText = `🚀 ZENEMOO Program Opportunity:${projectCode ? ` [${projectCode}]` : ''}
📌 ${opp.title} (Partner: ${opp.partner_name || 'Zenemoo'})
💼 Work Mode: ${opp.work_mode || 'Remote WFH'}
${opp.payment_info ? `💰 Compensation: ${opp.payment_info}\n` : ''}Apply now on Zenemoo: ${pageUrl}`;

    return res.json({
      status: 'success',
      data: {
        id: opp.id,
        title: opp.title,
        project_code: projectCode,
        partner_name: opp.partner_name,
        work_mode: opp.work_mode,
        og_image_url: ogImageUrl,
        share_text: shareText,
        share_url: pageUrl,
      },
    });
  } catch (err) {
    console.error('getOpportunityShareCard error:', err.message);
    return res.status(500).json({ error: err.message });
  }
};

// 8. GET DEDICATED UNLISTED WORK GUIDE FOR AN OPPORTUNITY (Low-egress on-demand fetch)
export const getOpportunityWorkGuide = async (req, res) => {
  try {
    const rawId = decodeURIComponent(String(req.params.id || '')).trim();
    if (!rawId) {
      return res.status(400).json({ success: false, error: 'Opportunity ID is required' });
    }

    const cacheKey = rawId.toLowerCase();
    const cached = workGuideCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < WORK_GUIDE_CACHE_TTL) {
      return res.json({ status: 'success', success: true, data: cached.data, cached: true });
    }

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawId);
    const guideColumns = 'id, public_id, title, partner_name, badge, status, company_logo, work_mode, payment_info, work_guide, has_work_guide, updated_at';
    const guideColumnsFallback = 'id, public_id, title, partner_name, badge, status, company_logo, work_mode, payment_info, updated_at';

    const runQuery = async (cols) => {
      let query = supabase.from('opportunities').select(cols);
      if (isUuid) {
        query = query.eq('id', rawId);
      } else {
        query = query.ilike('public_id', sanitizePostgrestFilter(rawId) || rawId);
      }
      return query.neq('status', 'draft').maybeSingle();
    };

    let { data, error } = await runQuery(guideColumns);
    if (error && isWorkGuideSchemaError(error)) {
      const fb = await runQuery(guideColumnsFallback);
      data = fb.data;
      error = fb.error;
    }

    if (error) {
      console.error('getOpportunityWorkGuide error:', error.message);
      return res.status(500).json({ success: false, error: error.message });
    }

    if (!data) {
      return res.status(404).json({ success: false, error: 'Opportunity work guide not found' });
    }

    const guideText = typeof data.work_guide === 'string' ? data.work_guide : '';
    const hasGuide = Boolean(data.has_work_guide || guideText.trim().length > 0);
    const responseData = {
      id: data.id,
      public_id: data.public_id || '',
      project_code: data.public_id || '',
      title: data.title || 'Project Work Guide',
      partner_name: data.partner_name || 'Zenemoo',
      badge: data.badge || 'ACTIVE',
      status: data.status || 'active',
      company_logo: data.company_logo || '',
      work_mode: data.work_mode || 'remote',
      payment_info: data.payment_info || '',
      has_work_guide: hasGuide,
      work_guide: guideText,
      updated_at: data.updated_at || null,
    };

    workGuideCache.set(cacheKey, { data: responseData, timestamp: Date.now() });
    if (responseData.id) workGuideCache.set(String(responseData.id).toLowerCase(), { data: responseData, timestamp: Date.now() });
    if (responseData.public_id) workGuideCache.set(String(responseData.public_id).toLowerCase(), { data: responseData, timestamp: Date.now() });

    return res.json({ status: 'success', success: true, data: responseData });
  } catch (err) {
    console.error('getOpportunityWorkGuide exception:', err.message);
    return res.status(500).json({ success: false, error: err.message });
  }
};
