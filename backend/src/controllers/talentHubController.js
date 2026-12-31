import crypto from 'crypto';
import { supabase } from '../config/supabase.js';
import { supabaseService, queryAllBatched } from '../services/supabaseService.js';
import { sendApplicationNotification } from '../services/telegramNotificationService.js';
import { syncApplicationToGoogleSheet } from '../services/googleSheetsService.js';
import {
  sendApplicationConfirmationEmail,
  resolveWhatsappGroupStateForApplication,
  parseStoredWhatsappGroupSetting,
  WHATSAPP_DISABLED_PREFIX,
} from './opportunityApplicationController.js';
import {
  loadDiskRegistrations,
  saveDiskRegistrations,
  invalidateAdminRegistrationsCache,
} from './talentRegistrationController.js';
import { normalizeValidDateOfBirth, isMissingDateOfBirthColumnError } from '../utils/dateOfBirthUtils.js';



/**
 * Sanitizes a talent registration record for user-facing exposure.
 * Strips all internal admin notes, scoring, and sensitive administrative fields.
 */
const sanitizeTalentRecord = (talent) => {
  if (!talent) return null;
  const sanitized = { ...talent };
  delete sanitized.internal_notes;
  delete sanitized.internal_scoring;
  delete sanitized.talent_admin_notes;
  return sanitized;
};

/**
 * Sanitizes an opportunity application record and ensures answer keys resolve to clean question labels.
 * Strips administrative internal notes.
 */
const sanitizeApplicationRecord = (app, opportunitiesMap = {}) => {
  if (!app) return null;
  const sanitized = { ...app };
  delete sanitized.admin_notes;

  if (sanitized.answers && typeof sanitized.answers === 'object') {
    const customQuestions = opportunitiesMap[sanitized.opportunity_id] || [];
    if (Array.isArray(customQuestions) && customQuestions.length > 0) {
      const resolved = {};
      Object.entries(sanitized.answers).forEach(([key, val]) => {
        const matched = customQuestions.find((q) => q && (q.id === key || q.key === key));
        if (matched && matched.label) {
          resolved[matched.label.trim()] = val;
        } else {
          resolved[key] = val;
        }
      });
      sanitized.answers = resolved;
    }
  }

  return sanitized;
};

/**
 * GET /api/talent-hub/me
 * Retrieves the authenticated talent's registered profile, languages, and experiences.
 */
export const getTalentProfile = async (req, res) => {
  try {
    const email = req.talentEmail;
    if (!email) {
      return res.status(401).json({ success: false, message: 'Unauthenticated email' });
    }

    if (!supabase) {
      return res.status(500).json({ success: false, message: 'Database connection unavailable' });
    }

    // Query talent_registrations matching normalized email
    const { data: talentRecord, error: talentError } = await supabase
      .from('talent_registrations')
      .select('*')
      .ilike('email', email)
      .maybeSingle();

    if (talentError) {
      console.error('[TalentHub Profile Fetch Error]:', talentError.message);
      return res.status(500).json({ success: false, message: 'Failed to retrieve profile data' });
    }

    if (!talentRecord) {
      // Authenticated via Google, but not registered in Zenemoo talent database
      return res.json({
        success: true,
        registered: false,
        isRegistered: false,
        email,
        profile: null,
        talent: null,
        languages: [],
        experiences: [],
        message: 'No Zenemoo talent registration found for this Google account',
      });
    }

    // Fetch related languages and experiences
    const [langRes, expRes] = await Promise.all([
      supabase
        .from('talent_languages')
        .select('id, language, proficiency, speaker_availability, capacity, created_at')
        .eq('registration_id', talentRecord.id)
        .order('created_at', { ascending: true }),
      supabase
        .from('talent_experiences')
        .select('id, project_company_name, type_of_work, languages_used, work_volume, duration, description, created_at')
        .eq('registration_id', talentRecord.id)
        .order('created_at', { ascending: true }),
    ]);

    const sanitizedTalent = sanitizeTalentRecord(talentRecord);

    return res.json({
      success: true,
      registered: true,
      isRegistered: true,
      talent: sanitizedTalent,
      profile: sanitizedTalent,
      languages: langRes.data || [],
      experiences: expRes.data || [],
    });
  } catch (err) {
    console.error('[TalentHub getTalentProfile Exception]:', err.message);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
};

// In-memory cache & in-flight deduplication for Talent Hub Opportunities with exact head:true counts (60s TTL)
let talentOpportunitiesCache = {
  data: null,
  timestamp: 0,
};
let talentOppsInFlightPromise = null;
const TALENT_OPPS_CACHE_TTL = 60 * 1000; // 60 seconds

const OPPORTUNITY_TALENT_COLUMNS_BASE =
  'id, position, title, partner_name, badge, status, description, company_logo, poster_url, public_id, features, requirements, language_skills, eligibility_criteria, whatsapp_group_url, whatsapp_channel_url, telegram_url, contact_support_url, linkedin_post_url, x_post_url, facebook_post_url, instagram_url, youtube_url, other_social_url, application_post_url, pdf_link, contact_details, custom_questions, action_url, about_project, what_you_will_do, experience_requirements, equipment_requirements, internet_requirements, working_hours, project_duration, payment_info, payment_frequency, work_mode, availability_requirement, project_highlights, benefits, why_join, important_notes, created_at, updated_at';
const OPPORTUNITY_TALENT_COLUMNS = `${OPPORTUNITY_TALENT_COLUMNS_BASE}, has_work_guide`;

const isTalentWorkGuideSchemaError = (err) => {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || err || '').toLowerCase();
  return code === '42703' || code === 'PGRST204' || msg.includes('has_work_guide') || msg.includes('work_guide');
};

export const invalidateTalentOpportunitiesCache = () => {
  talentOpportunitiesCache = { data: null, timestamp: 0 };
};

/**
 * GET /api/talent-hub/opportunities
 * Retrieves all opportunities with exact head:true applicant counts (zero row egress, no 1,000-row cap).
 */
export const getTalentOpportunities = async (req, res) => {
  try {
    const now = Date.now();
    if (talentOpportunitiesCache.data && now - talentOpportunitiesCache.timestamp < TALENT_OPPS_CACHE_TTL) {
      return res.json({
        success: true,
        data: talentOpportunitiesCache.data,
        cached: true,
      });
    }

    if (!supabase) {
      return res.status(500).json({ success: false, message: 'Database connection unavailable' });
    }

    if (!talentOppsInFlightPromise) {
      talentOppsInFlightPromise = (async () => {
        // 1. Fetch lightweight opportunity columns (excludes heavy work_guide body text)
        let oppsRes = await supabase
          .from('opportunities')
          .select(OPPORTUNITY_TALENT_COLUMNS)
          .order('position', { ascending: true });

        if (oppsRes.error && isTalentWorkGuideSchemaError(oppsRes.error)) {
          oppsRes = await supabase
            .from('opportunities')
            .select(OPPORTUNITY_TALENT_COLUMNS_BASE)
            .order('position', { ascending: true });
        }

        if (oppsRes.error) {
          throw new Error(oppsRes.error.message || 'Failed to load opportunities');
        }

        const oppRows = oppsRes.data || [];

        // 2. Fetch exact applicant count per opportunity using head:true (0 row bytes transferred, scales to 10M+ rows)
        const countResults = await Promise.all(
          oppRows.map((opp) =>
            supabase
              .from('opportunity_applications')
              .select('id', { count: 'exact', head: true })
              .eq('opportunity_id', opp.id)
          )
        );

        const oppsWithCounts = oppRows.map((opp, idx) => ({
          ...opp,
          project_code: opp.public_id || '',
          has_work_guide: Boolean(opp.has_work_guide),
          applicant_count: countResults[idx]?.count ?? 0,
        }));

        talentOpportunitiesCache = {
          data: oppsWithCounts,
          timestamp: Date.now(),
        };

        return oppsWithCounts;
      })().finally(() => {
        talentOppsInFlightPromise = null;
      });
    }

    const oppsWithCounts = await talentOppsInFlightPromise;

    return res.json({
      success: true,
      data: oppsWithCounts,
    });
  } catch (err) {
    console.error('[TalentHub getTalentOpportunities Exception]:', err.message);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
};

/**
 * GET /api/talent-hub/opportunities/:id
 * Retrieves opportunity details for preview and application modal.
 */
export const getTalentOpportunityById = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) {
      return res.status(400).json({ success: false, message: 'Opportunity ID is required' });
    }

    if (!supabase) {
      return res.status(500).json({ success: false, message: 'Database connection unavailable' });
    }

    const { data, error } = await supabase
      .from('opportunities')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (error) {
      console.error('[TalentHub getOpportunityById Error]:', error.message);
      return res.status(500).json({ success: false, message: 'Failed to load opportunity' });
    }

    if (!data) {
      return res.status(404).json({ success: false, message: 'Opportunity not found' });
    }

    let applicantCount = 0;
    try {
      const { count } = await supabase
        .from('opportunity_applications')
        .select('id', { count: 'exact', head: true })
        .eq('opportunity_id', data.id);
      applicantCount = count || 0;
    } catch (_) {}

    const hasGuide = Boolean(data.has_work_guide || (data.work_guide && String(data.work_guide).trim()));
    const cleanOpp = { ...data };
    delete cleanOpp.work_guide;

    return res.json({
      success: true,
      data: {
        ...cleanOpp,
        has_work_guide: hasGuide,
        applicant_count: applicantCount,
      },
    });
  } catch (err) {
    console.error('[TalentHub getTalentOpportunityById Exception]:', err.message);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
};

/**
 * GET /api/talent-hub/applications
 * Retrieves only the applications submitted by the authenticated talent.
 */
export const getTalentApplications = async (req, res) => {
  try {
    const email = req.talentEmail;
    if (!email) {
      return res.status(401).json({ success: false, message: 'Unauthenticated email' });
    }

    if (!supabase) {
      return res.status(500).json({ success: false, message: 'Database connection unavailable' });
    }

    const { data, error } = await supabase
      .from('opportunity_applications')
      .select('id, applicant_id, opportunity_id, opportunity_title, applicant_name, applicant_email, applicant_phone, answers, status, referral_code, referrer_name, referral_source, referred_by_id, created_at, updated_at')
      .ilike('applicant_email', email)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('[TalentHub getApplications Error]:', error.message);
      return res.status(500).json({ success: false, message: 'Failed to load your applications' });
    }

    // Build map of opportunity custom_questions to resolve any legacy q1, q2... answer keys
    const oppIds = [...new Set((data || []).map((a) => a.opportunity_id).filter(Boolean))];
    const referrerIds = [...new Set((data || []).map((a) => a.referred_by_id).filter(Boolean))];
    const opportunitiesMap = {};
    const disabledWaSet = new Set();

    if (oppIds.length > 0) {
      try {
        const { data: opps } = await supabase
          .from('opportunities')
          .select('id, custom_questions')
          .in('id', oppIds);
        (opps || []).forEach((opp) => {
          opportunitiesMap[opp.id] = opp.custom_questions || [];
        });
      } catch (_) {}

      if (referrerIds.length > 0) {
        try {
          const { data: waRows } = await supabase
            .from('talent_opportunity_whatsapp_groups')
            .select('talent_registration_id, opportunity_id, whatsapp_group_url')
            .in('talent_registration_id', referrerIds)
            .in('opportunity_id', oppIds)
            .eq('is_active', true);
          (waRows || []).forEach((row) => {
            if (parseStoredWhatsappGroupSetting(row.whatsapp_group_url).isDisabled) {
              disabledWaSet.add(`${row.talent_registration_id}:${row.opportunity_id}`);
            }
          });
        } catch (_) {}
      }
    }

    const sanitizedList = (data || []).map((app) => {
      const refId = app.referred_by_id;
      const oppId = app.opportunity_id;
      const cleanApp = sanitizeApplicationRecord(app, opportunitiesMap);
      delete cleanApp.referred_by_id;
      if (refId && oppId && disabledWaSet.has(`${refId}:${oppId}`)) {
        cleanApp.whatsapp_group_disabled = true;
      }
      return cleanApp;
    });

    return res.json({
      success: true,
      data: sanitizedList,
    });
  } catch (err) {
    console.error('[TalentHub getTalentApplications Exception]:', err.message);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
};

/**
 * GET /api/talent-hub/applications/:id
 * Retrieves a single application owned by the authenticated talent.
 * Strictly prevents IDOR by verifying applicant_email ownership.
 */
export const getTalentApplicationById = async (req, res) => {
  try {
    const { id } = req.params;
    const email = req.talentEmail;

    if (!id || !email) {
      return res.status(400).json({ success: false, message: 'Invalid application request' });
    }

    if (!supabase) {
      return res.status(500).json({ success: false, message: 'Database connection unavailable' });
    }

    const { data, error } = await supabase
      .from('opportunity_applications')
      .select('id, applicant_id, opportunity_id, opportunity_title, applicant_name, applicant_email, applicant_phone, answers, status, referral_code, referrer_name, referral_source, created_at, updated_at')
      .eq('id', id)
      .ilike('applicant_email', email)
      .maybeSingle();

    if (error) {
      console.error('[TalentHub getApplicationById Error]:', error.message);
      return res.status(500).json({ success: false, message: 'Failed to load application' });
    }

    if (!data) {
      return res.status(404).json({ success: false, message: 'Application not found or unauthorized' });
    }

    const opportunitiesMap = {};
    if (data.opportunity_id) {
      try {
        const { data: opp } = await supabase
          .from('opportunities')
          .select('id, custom_questions')
          .eq('id', data.opportunity_id)
          .maybeSingle();
        if (opp) {
          opportunitiesMap[opp.id] = opp.custom_questions || [];
        }
      } catch (_) {}
    }

    return res.json({
      success: true,
      data: sanitizeApplicationRecord(data, opportunitiesMap),
    });
  } catch (err) {
    console.error('[TalentHub getTalentApplicationById Exception]:', err.message);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
};

const normalizeAppQuestionKey = (raw) =>
  String(raw || '')
    .trim()
    .replace(/^[\s.\-•*]+/, '')
    .replace(/^\d+[.)]\s*/, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();

const isAppAnswerPresent = (val) => {
  if (val === undefined || val === null) return false;
  if (typeof val === 'boolean') return true;
  if (Array.isArray(val)) return val.length > 0;
  return String(val).trim() !== '';
};

const findExistingAnswerForQuestion = (answersObj, q, idx) => {
  if (!answersObj || typeof answersObj !== 'object') return null;
  const qLabel = (q?.label && String(q.label).trim()) || '';
  const candidates = [qLabel, q?.id, q?.key, idx !== undefined ? `q_${idx}` : ''].filter(Boolean);
  for (const key of candidates) {
    if (isAppAnswerPresent(answersObj[key])) {
      return { key, value: answersObj[key] };
    }
  }
  const normTarget = normalizeAppQuestionKey(qLabel);
  if (normTarget) {
    for (const [k, v] of Object.entries(answersObj)) {
      if (isAppAnswerPresent(v) && normalizeAppQuestionKey(k) === normTarget) {
        return { key: k, value: v };
      }
    }
  }
  return null;
};

/**
 * PATCH /api/talent-hub/applications/:id/answers
 * Strictly append-only merge for newly added opportunity questions.
 * Previously submitted answers are locked server-side and can never be modified.
 */
export const updateTalentApplicationNewAnswers = async (req, res) => {
  try {
    const { id } = req.params;
    const email = req.talentEmail;
    const incomingAnswers = req.body?.answers;

    if (!id || !email) {
      return res.status(400).json({ success: false, message: 'Invalid application request' });
    }
    if (!incomingAnswers || typeof incomingAnswers !== 'object' || Array.isArray(incomingAnswers)) {
      return res.status(400).json({ success: false, message: 'Answers object is required' });
    }
    if (!supabase) {
      return res.status(500).json({ success: false, message: 'Database connection unavailable' });
    }

    const { data: appRow, error: fetchError } = await supabase
      .from('opportunity_applications')
      .select('id, applicant_id, opportunity_id, opportunity_title, applicant_name, applicant_email, applicant_phone, answers, status, referral_code, referrer_name, referral_source, created_at, updated_at')
      .eq('id', id)
      .ilike('applicant_email', email)
      .maybeSingle();

    if (fetchError) {
      console.error('[TalentHub updateNewAnswers Fetch Error]:', fetchError.message);
      return res.status(500).json({ success: false, message: 'Failed to load application record' });
    }
    if (!appRow) {
      return res.status(404).json({ success: false, message: 'Application not found or unauthorized' });
    }

    const { data: oppRecord, error: oppError } = await supabase
      .from('opportunities')
      .select('id, title, custom_questions')
      .eq('id', appRow.opportunity_id)
      .maybeSingle();

    if (oppError || !oppRecord) {
      return res.status(404).json({ success: false, message: 'Associated opportunity not found' });
    }

    const customQuestions = Array.isArray(oppRecord.custom_questions) ? oppRecord.custom_questions : [];
    const existingAnswers = appRow.answers && typeof appRow.answers === 'object' ? { ...appRow.answers } : {};
    const newAnswersToMerge = {};
    let unansweredCount = 0;

    for (let idx = 0; idx < customQuestions.length; idx++) {
      const q = customQuestions[idx];
      if (!q) continue;

      // Locked: skip questions that were already answered previously
      const alreadyAnswered = findExistingAnswerForQuestion(existingAnswers, q, idx);
      if (alreadyAnswered) continue;

      unansweredCount += 1;
      const qLabel = (q.label && String(q.label).trim()) || q.id || `Question ${idx + 1}`;
      const val =
        incomingAnswers[qLabel] !== undefined
          ? incomingAnswers[qLabel]
          : q.id && incomingAnswers[q.id] !== undefined
          ? incomingAnswers[q.id]
          : q.key && incomingAnswers[q.key] !== undefined
          ? incomingAnswers[q.key]
          : incomingAnswers[`q_${idx}`];

      if (q.required && !isAppAnswerPresent(val)) {
        return res.status(400).json({
          success: false,
          message: `Please provide an answer for required new question: "${qLabel}"`,
        });
      }

      if (isAppAnswerPresent(val)) {
        newAnswersToMerge[qLabel] = val;
      }
    }

    const addedCount = Object.keys(newAnswersToMerge).length;
    if (unansweredCount === 0 || addedCount === 0) {
      return res.status(400).json({
        success: false,
        message: 'No new unanswered questions found. Previously submitted answers are locked.',
      });
    }

    const mergedAnswers = { ...existingAnswers, ...newAnswersToMerge };
    const nowIso = new Date().toISOString();

    const { data: updatedRow, error: updateError } = await supabase
      .from('opportunity_applications')
      .update({
        answers: mergedAnswers,
        updated_at: nowIso,
      })
      .eq('id', appRow.id)
      .ilike('applicant_email', email)
      .select('id, applicant_id, opportunity_id, opportunity_title, applicant_name, applicant_email, applicant_phone, answers, status, referral_code, referrer_name, referral_source, created_at, updated_at')
      .single();

    if (updateError || !updatedRow) {
      console.error('[TalentHub updateNewAnswers Save Error]:', updateError?.message);
      return res.status(500).json({ success: false, message: 'Failed to save your new responses' });
    }

    // Background single-row Google Sheet sync (zero blocking, minimal egress)
    syncApplicationToGoogleSheet(updatedRow, oppRecord).catch((err) => {
      console.warn('[TalentHub updateNewAnswers Sheet Sync Note]:', err?.message || err);
    });

    const opportunitiesMap = { [oppRecord.id]: customQuestions };
    return res.json({
      success: true,
      addedCount,
      data: sanitizeApplicationRecord(updatedRow, opportunitiesMap),
      message: `Saved ${addedCount} new question ${addedCount === 1 ? 'response' : 'responses'} successfully!`,
    });
  } catch (err) {
    console.error('[TalentHub updateTalentApplicationNewAnswers Exception]:', err.message);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
};

/**
 * POST /api/talent-hub/opportunities/:id/apply
 * Submits an opportunity application on behalf of the authenticated talent.
 * Pre-fills and locks identity from authorized talent profile.
 * Performs duplicate application check on the backend.
 * Handles server-verified referral attribution.
 */
export const submitTalentOpportunityApplication = async (req, res) => {
  try {
    const { id: opportunity_id } = req.params;
    const email = req.talentEmail;

    if (!opportunity_id || !email) {
      return res.status(400).json({ success: false, message: 'Opportunity ID and authenticated email are required' });
    }

    if (!supabase) {
      return res.status(500).json({ success: false, message: 'Database connection unavailable' });
    }

    // 1. Verify candidate profile exists in talent_registrations
    const { data: talentRecord, error: talentError } = await supabase
      .from('talent_registrations')
      .select('id, full_name, email, phone, status, registration_code')
      .ilike('email', email)
      .maybeSingle();

    if (talentError || !talentRecord) {
      return res.status(403).json({
        success: false,
        message: 'You must have a verified talent registration with Zenemoo to apply for opportunities.',
      });
    }

    // 2. Verify opportunity exists and is currently active
    const { data: oppRecord, error: oppError } = await supabase
      .from('opportunities')
      .select('id, title, status, partner_name, public_id, whatsapp_group_url, custom_questions')
      .eq('id', opportunity_id)
      .maybeSingle();

    if (oppError || !oppRecord) {
      return res.status(404).json({ success: false, message: 'Opportunity not found' });
    }

    const oppStatus = (oppRecord.status || '').toLowerCase();
    if (oppStatus !== 'active' && oppStatus !== 'open') {
      return res.status(400).json({
        success: false,
        message: `Applications for this opportunity are not currently open (Status: ${oppRecord.status}).`,
      });
    }

    // 3. Duplicate application protection check
    const { data: existingApps, error: dupCheckError } = await supabase
      .from('opportunity_applications')
      .select('id, applicant_id, created_at')
      .eq('opportunity_id', opportunity_id)
      .ilike('applicant_email', email)
      .limit(1);

    if (!dupCheckError && existingApps && existingApps.length > 0) {
      return res.status(409).json({
        success: false,
        code: 'DUPLICATE_APPLICATION',
        message: 'You have already applied for this opportunity.',
      });
    }

    // 4. Server-Side Referral Attribution Validation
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
            referral_source: 'talent_hub',
          };
        } else if (/^ZEN-[A-Z0-9]{4}-[A-Z0-9]{4}$/i.test(rawRefCode) || rawRefCode.length >= 4) {
          // Graceful fallback: preserve valid referral code even if referrer lookup is delayed
          referralAttribution = {
            referral_code: rawRefCode,
            referred_by_id: null,
            referrer_name: null,
            referrer_email: null,
            referral_source: 'talent_hub',
          };
        }
      } catch (refErr) {
        console.warn('[TalentHub Referral Verification Note]:', refErr.message);
        if (rawRefCode) {
          referralAttribution.referral_code = rawRefCode;
          referralAttribution.referral_source = 'talent_hub';
        }
      }
    }

    // 5. Normalize and validate custom questions to ensure keys are human-readable question text
    const incomingAnswers = req.body.answers || {};
    const customQuestions = Array.isArray(oppRecord.custom_questions) ? oppRecord.custom_questions : [];
    const normalizedAnswers = {};

    for (let idx = 0; idx < customQuestions.length; idx++) {
      const q = customQuestions[idx];
      const qLabel = (q.label && q.label.trim()) || q.id || `Question ${idx + 1}`;
      const val =
        incomingAnswers[qLabel] !== undefined
          ? incomingAnswers[qLabel]
          : q.id && incomingAnswers[q.id] !== undefined
          ? incomingAnswers[q.id]
          : incomingAnswers[`q_${idx}`];

      if (q.required) {
        if (val === undefined || val === null || (typeof val === 'string' && !val.trim()) || (Array.isArray(val) && val.length === 0)) {
          return res.status(400).json({
            success: false,
            message: `Please provide an answer for required question: "${qLabel}"`,
          });
        }
      }

      if (val !== undefined && val !== null && val !== '') {
        normalizedAnswers[qLabel] = val;
      }
    }

    // Preserve any answers that might have been supplied with custom keys not in custom_questions definition
    Object.entries(incomingAnswers).forEach(([k, v]) => {
      const isRawId = customQuestions.some((q) => q.id === k);
      if (!isRawId && normalizedAnswers[k] === undefined && v !== undefined && v !== null && v !== '') {
        normalizedAnswers[k] = v;
      }
    });

    // 6. Construct new application record with identity locked from talent profile
    const alphanumChars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
    let randSuffix = '';
    for (let i = 0; i < 6; i++) {
      randSuffix += alphanumChars.charAt(crypto.randomInt(0, alphanumChars.length));
    }
    const generatedApplicantId = `APP-${new Date().getFullYear()}-${randSuffix}`;
    const newRecord = {
      applicant_id: generatedApplicantId,
      opportunity_id: oppRecord.id,
      opportunity_title: oppRecord.title || 'Zenemoo Opportunity',
      applicant_name: talentRecord.full_name || 'Zenemoo Contributor',
      applicant_email: email,
      applicant_phone: talentRecord.phone || req.body.applicant_phone || '',
      answers: normalizedAnswers,
      status: 'pending', // Applicants cannot choose a status
      admin_notes: '',
      ...referralAttribution,
      created_at: new Date().toISOString(),
    };

    let { data: insertedData, error: insertError } = await supabase
      .from('opportunity_applications')
      .insert([newRecord])
      .select();

    // Fallback: If database schema has not yet applied extended referral columns, retry with core payload
    if (insertError && (insertError.message?.includes('schema cache') || insertError.message?.includes('Could not find'))) {
      console.warn('[TalentHub Application Insert Schema Fallback] Retrying with core payload:', insertError.message);
      const coreRecord = {
        applicant_id: generatedApplicantId,
        opportunity_id: oppRecord.id,
        opportunity_title: oppRecord.title || 'Zenemoo Opportunity',
        applicant_name: talentRecord.full_name || 'Zenemoo Contributor',
        applicant_email: email,
        applicant_phone: talentRecord.phone || req.body.applicant_phone || '',
        answers: normalizedAnswers,
        status: 'pending',
        admin_notes: '',
        created_at: new Date().toISOString(),
      };
      const fallbackRes = await supabase.from('opportunity_applications').insert([coreRecord]).select();
      insertedData = fallbackRes.data;
      insertError = fallbackRes.error;
    }

    if (insertError) {
      if (insertError.code === '23505' || insertError.message?.includes('duplicate key')) {
        return res.status(409).json({
          success: false,
          code: 'DUPLICATE_APPLICATION',
          message: 'You have already applied for this opportunity.',
        });
      }
      console.error('[TalentHub Application Insert Error]:', insertError.message);
      return res.status(500).json({ success: false, message: 'Failed to submit application. Please try again.' });
    }

    const savedApp = insertedData && insertedData[0] ? insertedData[0] : newRecord;
    invalidateTalentOpportunitiesCache();

    // Resolve Authoritative WhatsApp Group URL (Custom Vendor Group vs Admin Opportunity Default vs Off)
    const waState = await resolveWhatsappGroupStateForApplication({
      ...savedApp,
      opportunity_id: oppRecord.id,
      default_whatsapp_group_url: oppRecord?.whatsapp_group_url,
    });
    const resolvedWhatsappGroupUrl = waState.url;
    const whatsappGroupDisabled = waState.disabled;

    // Resolve Work Guide URL ONLY when configured (hidden from emails if absent)
    const hasWorkGuide = Boolean(oppRecord?.has_work_guide || (oppRecord?.work_guide && String(oppRecord.work_guide).trim()));
    const workGuideUrl = hasWorkGuide
      ? `https://www.zenemoo.in/opportunity/${encodeURIComponent(oppRecord?.public_id || oppRecord?.id)}/guide`
      : '';

    // 7. Asynchronously trigger background notifications (non-blocking)
    try {
      sendApplicationConfirmationEmail({
        ...savedApp,
        project_code: oppRecord?.public_id || '',
        partner_name: oppRecord?.partner_name || 'Zenemoo',
        whatsapp_group_url: resolvedWhatsappGroupUrl,
        whatsapp_group_disabled: whatsappGroupDisabled,
        work_guide_url: workGuideUrl,
      }).catch((err) => {
        console.warn('[TalentHub Email Confirmation Note]:', err.message);
      });
      syncApplicationToGoogleSheet(savedApp, oppRecord).catch((err) => {
        console.warn('[TalentHub Google Sheet Sync Note]:', err.message);
      });
      sendApplicationNotification({
        applicant_name: savedApp.applicant_name,
        applicant_email: savedApp.applicant_email,
        applicant_phone: savedApp.applicant_phone,
        opportunity_title: savedApp.opportunity_title,
        applicant_id: savedApp.applicant_id,
        referral_code: savedApp.referral_code,
        referrer_name: savedApp.referrer_name,
      }).catch((err) => {
        console.warn('[TalentHub Telegram Alert Note]:', err.message);
      });
    } catch (notifyErr) {
      console.warn('[TalentHub Post-Submission Notifications Note]:', notifyErr.message);
    }

    return res.status(201).json({
      success: true,
      message: 'Application submitted successfully!',
      data: {
        ...sanitizeApplicationRecord(savedApp),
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
    console.error('[TalentHub submitTalentOpportunityApplication Exception]:', err.message);
    return res.status(500).json({ success: false, message: 'Internal server error while submitting application' });
  }
};

/**
 * GET /api/talent-hub/referrals
 * Retrieves the authenticated talent's referral profile, global stats, opportunity breakdown,
 * and privacy-sanitized referred members list.
 */
export const getTalentReferrals = async (req, res) => {
  try {
    const email = req.talentEmail;
    if (!email) {
      return res.status(401).json({ success: false, message: 'Unauthenticated email' });
    }

    if (!supabase) {
      return res.status(500).json({ success: false, message: 'Database connection unavailable' });
    }

    // 1. Fetch authenticated talent record
    const { data: talentRecord, error: talentError } = await supabase
      .from('talent_registrations')
      .select('id, full_name, email, registration_code, status')
      .ilike('email', email)
      .maybeSingle();

    if (talentError || !talentRecord) {
      return res.status(404).json({
        success: false,
        message: 'No talent registration profile found for this account.',
      });
    }

    const talentCode = talentRecord.registration_code;
    if (!talentCode) {
      return res.json({
        success: true,
        referral_code: '',
        stats: { total: 0, applications: 0, selected: 0, pending: 0, rejected: 0 },
        opportunity_referrals: [],
        referred_applications: [],
      });
    }

    // 2. Query all applications referred by this talent (by referred_by_id OR referral_code)
    const isTalentUuid = talentRecord.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(talentRecord.id).trim());
    let referredApps = [];
    let appError = null;
    try {
      referredApps = await queryAllBatched((from, to) => {
        let query = supabase
          .from('opportunity_applications')
          .select('id, applicant_id, applicant_name, applicant_email, applicant_phone, opportunity_id, opportunity_title, status, created_at, referral_code, referred_by_id, referral_source')
          .order('created_at', { ascending: false })
          .range(from, to);

        if (isTalentUuid) {
          query = query.or(`referred_by_id.eq.${talentRecord.id},referral_code.ilike.${talentCode}`);
        } else {
          query = query.ilike('referral_code', talentCode);
        }
        return query;
      });
    } catch (err) {
      appError = err;
    }

    if (appError) {
      console.warn('[TalentHub Referrals Fetch Note]:', appError.message);
    }

    const appsList = referredApps || [];

    // 3. Compute Aggregated Statistics
    let pendingCount = 0;
    let shortlistedCount = 0;
    let acceptedCount = 0;
    let rejectedCount = 0;

    const oppStatsMap = {};

    appsList.forEach((app) => {
      const s = (app.status || 'pending').toLowerCase();
      if (s === 'accepted') acceptedCount++;
      else if (s === 'shortlisted') shortlistedCount++;
      else if (s === 'rejected') rejectedCount++;
      else pendingCount++;

      const oppId = app.opportunity_id || 'general';
      if (!oppStatsMap[oppId]) {
        oppStatsMap[oppId] = {
          opportunity_id: oppId,
          opportunity_title: app.opportunity_title || 'Opportunity',
          total: 0,
          pending: 0,
          shortlisted: 0,
          accepted: 0,
          rejected: 0,
          selected: 0,
        };
      }
      oppStatsMap[oppId].total++;
      if (s === 'accepted') {
        oppStatsMap[oppId].accepted++;
        oppStatsMap[oppId].selected++;
      } else if (s === 'shortlisted') {
        oppStatsMap[oppId].shortlisted++;
        oppStatsMap[oppId].selected++;
      } else if (s === 'rejected') {
        oppStatsMap[oppId].rejected++;
      } else {
        oppStatsMap[oppId].pending++;
      }
    });

    const totalApplications = appsList.length;
    const selectedCount = acceptedCount + shortlistedCount;

    // 4. Return referred applications with real Application ID
    const sanitizedReferredList = appsList.map((app) => {
      const realAppId = app.applicant_id || (app.id ? `APP-2026-${app.id.substring(0, 4)}` : 'APP-RECORD');

      return {
        id: app.id,
        applicant_id: realAppId,
        applicant_name: app.applicant_name || 'Zenemoo Applicant',
        applicant_email: app.applicant_email || '',
        applicant_phone: app.applicant_phone || '',
        opportunity_id: app.opportunity_id,
        opportunity_title: app.opportunity_title,
        status: app.status || 'pending',
        created_at: app.created_at,
        referral_code: app.referral_code || talentCode,
        referral_source: app.referral_source || 'talent_hub',
      };
    });

    return res.json({
      success: true,
      referral_code: talentCode,
      referrer_name: talentRecord.full_name,
      stats: {
        total: totalApplications,
        applications: totalApplications,
        selected: selectedCount,
        accepted: acceptedCount,
        shortlisted: shortlistedCount,
        pending: pendingCount,
        rejected: rejectedCount,
      },
      opportunity_referrals: Object.values(oppStatsMap),
      referred_applications: sanitizedReferredList,
    });
  } catch (err) {
    console.error('[TalentHub getTalentReferrals Exception]:', err.message);
    return res.status(500).json({ success: false, message: 'Internal server error while fetching referrals' });
  }
};

/**
 * GET /api/talent-hub/profile-form-config
 * Retrieves form options: dynamic supported languages from Admin directory (talent_supported_languages),
 * available roles, capabilities, equipment options, and Indian states.
 */
export const getTalentProfileFormConfig = async (req, res) => {
  try {
    let supportedLanguages = [];
    try {
      if (supabase) {
        const { data, error } = await supabase
          .from('talent_supported_languages')
          .select('id, language, code, status')
          .eq('status', 'active')
          .order('language', { ascending: true });
        if (!error && Array.isArray(data)) {
          supportedLanguages = data;
        }
      }
    } catch (_) {}

    return res.json({
      success: true,
      supported_languages: supportedLanguages || [],
      roles: [
        'Individual Participant',

        'Coordinator',
        'Speaker Recruiter',
        'Singer / Vocal Artist',
        'Recording Team',
        'Field Agent',
        'Vendor / Agency',
        'Community / Organization',
        'Other',
      ],
      work_capabilities: [
        'Voice / Audio Recording',
        'Speech Data Collection',
        'Video Recording',
        'Image Collection',
        'Text Data Collection',
        'Transcription',
        'Translation / Localization',
        'Data Annotation / Labeling',
        'AI / LLM Evaluation',
        'Human Feedback / RLHF',
        'Search Relevance',
        'OCR / Document Data',
        'Field Data Collection',
        'Participant Recruitment',
        'Singing / Vocal Recording',
        'Other',
      ],
      equipment_options: [
        'Smartphone',
        'Professional Microphone',
        'USB Microphone',
        'Headphones',
        'Camera',
        'Laptop/Desktop',
        'Recording Studio',
        'Quiet Recording Environment',
      ],
      recording_environments: [
        'Professional Studio',
        'Quiet Home/Room',
        'Office',
        'Outdoor',
        'Other',
      ],
      internet_qualities: [
        'Good (High speed / Broadband)',
        'Average (Stable 4G/Mobile)',
        'Limited',
      ],
      states: [
        'Andaman and Nicobar Islands',
        'Andhra Pradesh',
        'Arunachal Pradesh',
        'Assam',
        'Bihar',
        'Chandigarh',
        'Chhattisgarh',
        'Dadra and Nagar Haveli and Daman and Diu',
        'Delhi (NCT)',
        'Goa',
        'Gujarat',
        'Haryana',
        'Himachal Pradesh',
        'Jammu and Kashmir',
        'Jharkhand',
        'Karnataka',
        'Kerala',
        'Ladakh',
        'Lakshadweep',
        'Madhya Pradesh',
        'Maharashtra',
        'Manipur',
        'Meghalaya',
        'Mizoram',
        'Nagaland',
        'Odisha',
        'Puducherry',
        'Punjab',
        'Rajasthan',
        'Sikkim',
        'Tamil Nadu',
        'Telangana',
        'Tripura',
        'Uttar Pradesh',
        'Uttarakhand',
        'West Bengal',
      ],
    });
  } catch (err) {
    console.error('[TalentHub getTalentProfileFormConfig Exception]:', err.message);
    return res.status(500).json({ success: false, message: 'Failed to retrieve profile configuration' });
  }
};

/**
 * PUT /api/talent-hub/profile
 * Updates the authenticated talent's own profile in the canonical database.
 * Strictly verifies identity, disallows restricted fields, replaces languages/experiences,
 * and records an audit log entry in talent_admin_notes.
 */
export const updateTalentProfile = async (req, res) => {
  try {
    const email = req.talentEmail;
    if (!email) {
      return res.status(401).json({ success: false, message: 'Unauthenticated session email' });
    }

    if (!supabase) {
      return res.status(500).json({ success: false, message: 'Database connection unavailable' });
    }

    const body = req.body || {};
    const {
      full_name,
      gender,
      date_of_birth,
      dateOfBirth,
      phone,
      country = 'India',
      country_code,
      state,
      city_district,
      preferred_contact,
      primary_role,
      role_details,
      has_previous_experience,
      work_capabilities,
      availability,
      working_preference,
      equipment_resources,
      additional_info,
      languages,
      experiences,
    } = body;

    const normalizedCountry = (country || 'India').trim();
    const isIndia = normalizedCountry.toLowerCase() === 'india';

    // 1. Validate required fields
    if (!full_name || !String(full_name).trim()) {
      return res.status(400).json({ success: false, message: 'Full name is required.' });
    }
    if (!phone || !String(phone).trim()) {
      return res.status(400).json({ success: false, message: 'Phone number is required.' });
    }
    if (isIndia && (!state || !String(state).trim())) {
      return res.status(400).json({ success: false, message: 'State selection is required for India.' });
    }
    if (!city_district || !String(city_district).trim()) {
      return res.status(400).json({ success: false, message: 'City / District / Locality is required.' });
    }
    if (!primary_role || !String(primary_role).trim()) {
      return res.status(400).json({ success: false, message: 'Primary role selection is required.' });
    }

    const rawDobInput = date_of_birth !== undefined ? date_of_birth : dateOfBirth;
    let resolvedDobUpdate;
    if (rawDobInput !== undefined) {
      const dobCheck = normalizeValidDateOfBirth(rawDobInput);
      if (dobCheck.error) {
        return res.status(400).json({ success: false, message: dobCheck.error });
      }
      resolvedDobUpdate = dobCheck.value;
    }

    // 2. Load existing talent record strictly by authenticated email
    const { data: talentRecord, error: fetchErr } = await supabase
      .from('talent_registrations')
      .select('*')
      .ilike('email', email)
      .maybeSingle();

    if (fetchErr) {
      console.error('[TalentHub Update Profile Query Error]:', fetchErr.message);
      return res.status(500).json({ success: false, message: 'Failed to access talent record.' });
    }

    // Also check disk fallback if necessary
    const diskList = loadDiskRegistrations();
    const diskIdx = diskList.findIndex((r) => (r.email || '').toLowerCase() === email.toLowerCase());
    const oldRecord = talentRecord || (diskIdx !== -1 ? diskList[diskIdx] : null);

    if (!oldRecord) {
      return res.status(404).json({ success: false, message: 'Registered talent profile not found for this account.' });
    }

    const isUuid = (str) => typeof str === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str);
    const realUuid = isUuid(oldRecord.id) ? oldRecord.id : talentRecord?.id;

    // 3. Track changed fields for Audit Log
    const changedFields = [];
    if (full_name && full_name.trim() !== (oldRecord.full_name || '').trim()) {
      changedFields.push(`Name ("${oldRecord.full_name || ''}" -> "${full_name.trim()}")`);
    }
    if (phone && phone.trim() !== (oldRecord.phone || '').trim()) {
      changedFields.push(`Phone ("${oldRecord.phone || ''}" -> "${phone.trim()}")`);
    }
    if (normalizedCountry !== (oldRecord.country || 'India')) {
      changedFields.push(`Country ("${oldRecord.country || 'India'}" -> "${normalizedCountry}")`);
    }
    if (gender && gender !== oldRecord.gender) {
      changedFields.push(`Gender ("${oldRecord.gender || ''}" -> "${gender}")`);
    }
    if (resolvedDobUpdate !== undefined && resolvedDobUpdate !== (oldRecord.date_of_birth || null)) {
      changedFields.push(`Date of Birth ("${oldRecord.date_of_birth || ''}" -> "${resolvedDobUpdate || ''}")`);
    }
    if (state !== undefined && state.trim() !== (oldRecord.state || '').trim()) {
      changedFields.push(`State ("${oldRecord.state || ''}" -> "${state.trim()}")`);
    }
    if (city_district && city_district.trim() !== (oldRecord.city_district || '').trim()) {
      changedFields.push(`City ("${oldRecord.city_district || ''}" -> "${city_district.trim()}")`);
    }
    if (primary_role && primary_role !== oldRecord.primary_role) {
      changedFields.push(`Role ("${oldRecord.primary_role || ''}" -> "${primary_role}")`);
    }
    if (Array.isArray(languages)) {
      changedFields.push(`Languages updated (${languages.length} configured)`);
    }
    if (Array.isArray(experiences)) {
      changedFields.push(`Experiences updated (${experiences.length} records)`);
    }
    if (work_capabilities !== undefined) {
      changedFields.push(`Work Capabilities updated`);
    }
    if (availability && availability !== oldRecord.availability) {
      changedFields.push(`Availability ("${oldRecord.availability || ''}" -> "${availability}")`);
    }
    if (equipment_resources !== undefined) {
      changedFields.push(`Equipment & Resources updated`);
    }
    if (additional_info !== undefined) {
      changedFields.push(`Additional Information updated`);
    }

    const timestamp = new Date().toISOString();

    // 4. Construct strictly sanitized update payload - Restricted fields CANNOT be overwritten
    const updatedDbPayload = {
      full_name: full_name.trim(),
      gender: gender || oldRecord.gender || 'Male',
      ...(resolvedDobUpdate !== undefined ? { date_of_birth: resolvedDobUpdate } : {}),
      phone: phone.trim(),
      country: normalizedCountry,
      country_code: country_code ? country_code.trim() : (oldRecord.country_code || '+91'),
      state: state !== undefined ? state.trim() : (oldRecord.state || ''),
      city_district: city_district.trim(),
      preferred_contact: preferred_contact || oldRecord.preferred_contact || 'WhatsApp',
      primary_role: primary_role.trim(),
      role_details: role_details !== undefined ? role_details : (oldRecord.role_details || {}),
      has_previous_experience: has_previous_experience !== undefined ? Boolean(has_previous_experience) : Boolean(oldRecord.has_previous_experience),
      work_capabilities: Array.isArray(work_capabilities) ? work_capabilities : (oldRecord.work_capabilities || []),
      availability: availability || oldRecord.availability || 'Immediately',
      working_preference: working_preference || oldRecord.working_preference || 'Project Basis',
      equipment_resources: equipment_resources !== undefined ? equipment_resources : (oldRecord.equipment_resources || {}),
      additional_info: additional_info !== undefined ? additional_info : (oldRecord.additional_info || {}),
      updated_at: timestamp,
    };

    // 5. Update Database Record
    if (realUuid) {
      let { error: updateErr } = await supabase
        .from('talent_registrations')
        .update(updatedDbPayload)
        .eq('id', realUuid);

      if (updateErr && isMissingDateOfBirthColumnError(updateErr)) {
        const { date_of_birth: _omittedDob, ...fallbackUpdatePayload } = updatedDbPayload;
        ({ error: updateErr } = await supabase
          .from('talent_registrations')
          .update(fallbackUpdatePayload)
          .eq('id', realUuid));
      }

      if (updateErr) {
        console.error('[TalentHub Profile Update DB Error]:', updateErr.message);
        return res.status(500).json({ success: false, message: 'Failed to update profile record in database.' });
      }

      // 6. Update Languages Table
      if (Array.isArray(languages)) {
        await supabase.from('talent_languages').delete().eq('registration_id', realUuid);
        const validLanguages = languages.filter((l) => l && (l.language || l.name));
        if (validLanguages.length > 0) {
          const langRows = validLanguages.map((l) => ({
            registration_id: realUuid,
            language: l.language || l.name,
            proficiency: l.proficiency || 'Native',
            speaker_availability: l.speaker_availability || l.speakerAvailability || 'I am a native speaker',
            capacity: Number(l.capacity) || 1,
            created_at: timestamp,
          }));
          await supabase.from('talent_languages').insert(langRows);
        }
      }

      // 7. Update Experiences Table
      if (Array.isArray(experiences)) {
        await supabase.from('talent_experiences').delete().eq('registration_id', realUuid);
        const validExperiences = experiences.filter((e) => e && (e.projectName || e.project_company_name || e.typeOfWork || e.type_of_work));
        if (validExperiences.length > 0) {
          const expRows = validExperiences.map((e) => ({
            registration_id: realUuid,
            project_company_name: e.projectName || e.project_company_name || '',
            type_of_work: e.typeOfWork || e.type_of_work || '',
            languages_used: e.languagesUsed || e.languages_used || '',
            work_volume: e.workVolume || e.work_volume || '',
            duration: e.duration || '',
            description: e.description || '',
            created_at: timestamp,
          }));
          await supabase.from('talent_experiences').insert(expRows);
        }
      }

      // 8. Record Audit Log in talent_admin_notes
      if (changedFields.length > 0) {
        const auditLogEntry = {
          registration_id: realUuid,
          admin_email: 'Self (Talent)',
          note: `[SELF-EDIT] Contributor self-updated profile: ${changedFields.join('; ')}`,
          created_at: timestamp,
        };
        try {
          await supabase.from('talent_admin_notes').insert([auditLogEntry]);
        } catch (auditErr) {
          console.warn('[TalentHub Audit Log Warning]:', auditErr.message);
        }
      }
    }

    // 9. Sync Disk Fallback
    if (diskIdx !== -1) {
      diskList[diskIdx] = {
        ...diskList[diskIdx],
        ...updatedDbPayload,
        languages: Array.isArray(languages) ? languages : diskList[diskIdx].languages,
        experiences: Array.isArray(experiences) ? experiences : diskList[diskIdx].experiences,
      };
      saveDiskRegistrations(diskList);
    }

    // 10. Fetch and return freshly updated complete profile state
    const [freshTalent, freshLangs, freshExps] = await Promise.all([
      supabase
        .from('talent_registrations')
        .select('*')
        .ilike('email', email)
        .maybeSingle(),
      supabase
        .from('talent_languages')
        .select('id, language, proficiency, speaker_availability, capacity, created_at')
        .eq('registration_id', realUuid || oldRecord.id)
        .order('created_at', { ascending: true }),
      supabase
        .from('talent_experiences')
        .select('id, project_company_name, type_of_work, languages_used, work_volume, duration, description, created_at')
        .eq('registration_id', realUuid || oldRecord.id)
        .order('created_at', { ascending: true }),
    ]);

    const sanitizedResult = sanitizeTalentRecord(freshTalent.data || { ...oldRecord, ...updatedDbPayload });
    invalidateAdminRegistrationsCache();

    return res.json({
      success: true,
      message: 'Profile updated successfully!',
      talent: sanitizedResult,
      profile: sanitizedResult,
      languages: freshLangs.data || (Array.isArray(languages) ? languages : []),
      experiences: freshExps.data || (Array.isArray(experiences) ? experiences : []),
    });
  } catch (err) {
    console.error('[TalentHub updateTalentProfile Exception]:', err.message);
    return res.status(500).json({ success: false, message: 'Failed to update profile. Please try again.' });
  }
};

/**
 * PATCH /api/talent-hub/profile/dob
 * Ultra-low-egress targeted endpoint to set or update only date_of_birth for an authenticated member.
 * Avoids touching languages/experiences or returning full profile rows.
 */
export const updateTalentDateOfBirth = async (req, res) => {
  try {
    const email = req.talentEmail;
    if (!email) {
      return res.status(401).json({ success: false, message: 'Unauthenticated session email' });
    }

    if (!supabase) {
      return res.status(500).json({ success: false, message: 'Database connection unavailable' });
    }

    const rawDob = req.body?.date_of_birth ?? req.body?.dateOfBirth;
    const dobCheck = normalizeValidDateOfBirth(rawDob);
    if (dobCheck.empty) {
      return res.status(400).json({ success: false, message: 'Please select your date of birth.' });
    }
    if (dobCheck.error) {
      return res.status(400).json({ success: false, message: dobCheck.error });
    }
    const normalizedDob = dobCheck.value;
    const timestamp = new Date().toISOString();

    // Minimal projection lookup: only id + existing date_of_birth
    let existingRow = null;
    const { data: rowData, error: lookupErr } = await supabase
      .from('talent_registrations')
      .select('id, date_of_birth')
      .ilike('email', email)
      .maybeSingle();

    if (lookupErr) {
      if (isMissingDateOfBirthColumnError(lookupErr)) {
        return res.status(503).json({
          success: false,
          message: 'Date of birth column is pending database migration. Please run add_date_of_birth_migration.sql in Supabase.',
        });
      }
      console.error('[TalentHub DOB Lookup Error]:', lookupErr.message);
      return res.status(500).json({ success: false, message: 'Failed to access talent record.' });
    }

    existingRow = rowData;
    const diskList = loadDiskRegistrations();
    const diskIdx = diskList.findIndex((r) => (r.email || '').toLowerCase() === email.toLowerCase());

    if (!existingRow && diskIdx === -1) {
      return res.status(404).json({ success: false, message: 'Registered talent profile not found for this account.' });
    }

    if (existingRow?.id) {
      const { error: updateErr } = await supabase
        .from('talent_registrations')
        .update({ date_of_birth: normalizedDob, updated_at: timestamp })
        .eq('id', existingRow.id);

      if (updateErr) {
        if (isMissingDateOfBirthColumnError(updateErr)) {
          return res.status(503).json({
            success: false,
            message: 'Date of birth column is pending database migration. Please run add_date_of_birth_migration.sql in Supabase.',
          });
        }
        console.error('[TalentHub DOB Update Error]:', updateErr.message);
        return res.status(500).json({ success: false, message: 'Failed to save date of birth.' });
      }

      if (normalizedDob !== (existingRow.date_of_birth || null)) {
        try {
          await supabase.from('talent_admin_notes').insert([
            {
              registration_id: existingRow.id,
              admin_email: 'Self (Talent)',
              note: `[SELF-EDIT] Contributor updated Date of Birth ("${existingRow.date_of_birth || ''}" -> "${normalizedDob}")`,
              created_at: timestamp,
            },
          ]);
        } catch (auditErr) {
          console.warn('[TalentHub DOB Audit Warning]:', auditErr.message);
        }
      }
    }

    if (diskIdx !== -1) {
      diskList[diskIdx] = {
        ...diskList[diskIdx],
        date_of_birth: normalizedDob,
        updated_at: timestamp,
      };
      saveDiskRegistrations(diskList);
    }

    invalidateAdminRegistrationsCache();

    return res.json({
      success: true,
      date_of_birth: normalizedDob,
      updated_at: timestamp,
      message: 'Date of birth updated successfully!',
    });
  } catch (err) {
    console.error('[TalentHub updateTalentDateOfBirth Exception]:', err.message);
    return res.status(500).json({ success: false, message: 'Failed to save date of birth.' });
  }
};

/**
 * Validates whether a given string is a legitimate, secure WhatsApp invite/chat URL.
 */
export const isValidWhatsAppUrl = (url) => {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed.startsWith('https://')) return false;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    const hostname = parsed.hostname.toLowerCase();

    const allowedHostnames = [
      'chat.whatsapp.com',
      'wa.me',
      'api.whatsapp.com',
      'whatsapp.com',
      'web.whatsapp.com',
    ];

    if (!allowedHostnames.includes(hostname) && !allowedHostnames.some((h) => hostname.endsWith('.' + h))) {
      return false;
    }

    if (parsed.pathname.length < 2) return false;

    return true;
  } catch (_) {
    return false;
  }
};

/**
 * GET /api/talent-hub/opportunities/:opportunityId/whatsapp-group
 * Retrieves the custom WhatsApp group configured by the authenticated talent for a specific opportunity.
 */
export const getTalentOpportunityWhatsappGroup = async (req, res) => {
  try {
    const email = req.talentEmail;
    if (!email) {
      return res.status(401).json({ success: false, message: 'Unauthenticated' });
    }
    const { opportunityId } = req.params;
    if (!opportunityId) {
      return res.status(400).json({ success: false, message: 'Opportunity ID is required' });
    }

    if (!supabase) {
      return res.json({ success: true, hasCustomGroup: false });
    }

    const { data: talentRecord } = await supabase
      .from('talent_registrations')
      .select('id')
      .ilike('email', email)
      .maybeSingle();

    if (!talentRecord || !talentRecord.id) {
      return res.json({ success: true, hasCustomGroup: false });
    }

    // Low-egress query: specific columns, composite lookup, limit 1
    const { data: groupRecord, error } = await supabase
      .from('talent_opportunity_whatsapp_groups')
      .select('whatsapp_group_url, is_active')
      .eq('talent_registration_id', talentRecord.id)
      .eq('opportunity_id', opportunityId)
      .eq('is_active', true)
      .maybeSingle();

    if (error || !groupRecord || !groupRecord.whatsapp_group_url) {
      return res.json({ success: true, hasCustomGroup: false, isWhatsappDisabled: false });
    }

    const parsed = parseStoredWhatsappGroupSetting(groupRecord.whatsapp_group_url);
    return res.json({
      success: true,
      hasCustomGroup: Boolean(parsed.customUrl),
      isWhatsappDisabled: parsed.isDisabled,
      whatsappGroupUrl: parsed.customUrl,
      savedCustomUrl: parsed.savedPreviousUrl,
    });
  } catch (err) {
    console.warn('[TalentHub getTalentOpportunityWhatsappGroup Note]:', err.message);
    return res.json({ success: true, hasCustomGroup: false });
  }
};

/**
 * GET /api/talent-hub/opportunities-whatsapp-groups
 * Low-egress bulk lookup of all active custom WhatsApp groups for the authenticated talent.
 */
export const getAllTalentOpportunityWhatsappGroups = async (req, res) => {
  try {
    const email = req.talentEmail;
    if (!email) {
      return res.status(401).json({ success: false, message: 'Unauthenticated' });
    }

    if (!supabase) {
      return res.json({ success: true, groups: {} });
    }

    const { data: talentRecord } = await supabase
      .from('talent_registrations')
      .select('id')
      .ilike('email', email)
      .maybeSingle();

    if (!talentRecord || !talentRecord.id) {
      return res.json({ success: true, groups: {} });
    }

    const { data: groupRecords, error } = await supabase
      .from('talent_opportunity_whatsapp_groups')
      .select('opportunity_id, whatsapp_group_url')
      .eq('talent_registration_id', talentRecord.id)
      .eq('is_active', true);

    if (error || !groupRecords) {
      return res.json({ success: true, groups: {} });
    }

    const groupsMap = {};
    groupRecords.forEach((r) => {
      if (r.opportunity_id && r.whatsapp_group_url) {
        const parsed = parseStoredWhatsappGroupSetting(r.whatsapp_group_url);
        if (parsed.isDisabled || parsed.customUrl) {
          groupsMap[r.opportunity_id] = {
            hasCustomGroup: Boolean(parsed.customUrl),
            isWhatsappDisabled: parsed.isDisabled,
            whatsappGroupUrl: parsed.customUrl,
            savedCustomUrl: parsed.savedPreviousUrl,
          };
        }
      }
    });

    return res.json({ success: true, groups: groupsMap });
  } catch (err) {
    console.warn('[TalentHub getAllTalentOpportunityWhatsappGroups Note]:', err.message);
    return res.json({ success: true, groups: {} });
  }
};

/**
 * PUT /api/talent-hub/opportunities/:opportunityId/whatsapp-group
 * Creates or updates the authenticated talent's custom WhatsApp group for a specific opportunity.
 */
export const setTalentOpportunityWhatsappGroup = async (req, res) => {
  try {
    const email = req.talentEmail;
    if (!email) {
      return res.status(401).json({ success: false, message: 'Unauthenticated' });
    }
    const { opportunityId } = req.params;
    const { whatsapp_group_url, disabled, clear_custom } = req.body;
    const isDisableRequest = disabled === true;

    if (!opportunityId) {
      return res.status(400).json({ success: false, message: 'Opportunity ID is required' });
    }

    if (!isDisableRequest && (!whatsapp_group_url || !isValidWhatsAppUrl(whatsapp_group_url))) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a valid WhatsApp group link (e.g. https://chat.whatsapp.com/...)',
      });
    }

    if (!supabase) {
      return res.status(500).json({ success: false, message: 'Database connection unavailable' });
    }

    // 1. Derive authenticated talent identity
    const { data: talentRecord } = await supabase
      .from('talent_registrations')
      .select('id, status, is_archived')
      .ilike('email', email)
      .maybeSingle();

    if (!talentRecord || talentRecord.is_archived || talentRecord.status === 'banned' || talentRecord.status === 'rejected') {
      return res.status(403).json({ success: false, message: 'Account is not eligible to configure referral groups' });
    }

    // 2. Verify opportunity exists
    const { data: oppRecord } = await supabase
      .from('opportunities')
      .select('id, title')
      .eq('id', opportunityId)
      .maybeSingle();

    if (!oppRecord) {
      return res.status(404).json({ success: false, message: 'Opportunity not found' });
    }

    let storedValue = '';
    let preservedCustomUrl = '';

    if (isDisableRequest) {
      if (!clear_custom) {
        // Preserve any previously saved custom URL so toggling back ON restores it seamlessly
        const { data: existingRow } = await supabase
          .from('talent_opportunity_whatsapp_groups')
          .select('whatsapp_group_url, is_active')
          .eq('talent_registration_id', talentRecord.id)
          .eq('opportunity_id', oppRecord.id)
          .maybeSingle();

        if (existingRow?.whatsapp_group_url) {
          const parsedExisting = parseStoredWhatsappGroupSetting(existingRow.whatsapp_group_url);
          if (existingRow.is_active && parsedExisting.savedPreviousUrl) {
            preservedCustomUrl = parsedExisting.savedPreviousUrl;
          }
        }
      }
      storedValue = preservedCustomUrl
        ? `${WHATSAPP_DISABLED_PREFIX}|${preservedCustomUrl}`
        : WHATSAPP_DISABLED_PREFIX;
    } else {
      storedValue = whatsapp_group_url.trim();
      preservedCustomUrl = storedValue;
    }

    // 3. Upsert mapping record with onConflict on (talent_registration_id, opportunity_id)
    const { error } = await supabase
      .from('talent_opportunity_whatsapp_groups')
      .upsert(
        [
          {
            talent_registration_id: talentRecord.id,
            opportunity_id: oppRecord.id,
            whatsapp_group_url: storedValue,
            is_active: true,
            updated_at: new Date().toISOString(),
          },
        ],
        { onConflict: 'talent_registration_id,opportunity_id' }
      )
      .select('id, whatsapp_group_url, is_active')
      .maybeSingle();

    if (error) {
      console.error('[TalentHub setTalentOpportunityWhatsappGroup DB Error]:', error.message);
      return res.status(500).json({
        success: false,
        message: 'Failed to save custom WhatsApp group. (Ensure table talent_opportunity_whatsapp_groups is created in Supabase)',
        error: error.message,
      });
    }

    if (isDisableRequest) {
      return res.json({
        success: true,
        message: 'WhatsApp group turned off for your referrals on this project.',
        hasCustomGroup: false,
        isWhatsappDisabled: true,
        whatsappGroupUrl: '',
        savedCustomUrl: preservedCustomUrl,
      });
    }

    return res.json({
      success: true,
      message: 'Custom WhatsApp group saved successfully!',
      hasCustomGroup: true,
      isWhatsappDisabled: false,
      whatsappGroupUrl: storedValue,
      savedCustomUrl: storedValue,
    });
  } catch (err) {
    console.error('[TalentHub setTalentOpportunityWhatsappGroup Exception]:', err.message);
    return res.status(500).json({ success: false, message: 'Internal server error while saving WhatsApp group' });
  }
};

/**
 * DELETE /api/talent-hub/opportunities/:opportunityId/whatsapp-group
 * Soft-deletes (is_active = false) the authenticated talent's custom WhatsApp group for a specific opportunity.
 */
export const deleteTalentOpportunityWhatsappGroup = async (req, res) => {
  try {
    const email = req.talentEmail;
    if (!email) {
      return res.status(401).json({ success: false, message: 'Unauthenticated' });
    }
    const { opportunityId } = req.params;
    if (!opportunityId) {
      return res.status(400).json({ success: false, message: 'Opportunity ID is required' });
    }

    if (!supabase) {
      return res.status(500).json({ success: false, message: 'Database connection unavailable' });
    }

    const { data: talentRecord } = await supabase
      .from('talent_registrations')
      .select('id')
      .ilike('email', email)
      .maybeSingle();

    if (!talentRecord) {
      return res.status(404).json({ success: false, message: 'Talent profile not found' });
    }

    const { error } = await supabase
      .from('talent_opportunity_whatsapp_groups')
      .update({
        is_active: false,
        updated_at: new Date().toISOString(),
      })
      .eq('talent_registration_id', talentRecord.id)
      .eq('opportunity_id', opportunityId);

    if (error) {
      console.error('[TalentHub deleteTalentOpportunityWhatsappGroup DB Error]:', error.message);
      return res.status(500).json({ success: false, message: 'Failed to remove custom WhatsApp group', error: error.message });
    }

    return res.json({
      success: true,
      message: 'Custom WhatsApp group removed. Default admin group will be used for future applicants.',
      hasCustomGroup: false,
      isWhatsappDisabled: false,
      savedCustomUrl: '',
    });
  } catch (err) {
    console.error('[TalentHub deleteTalentOpportunityWhatsappGroup Exception]:', err.message);
    return res.status(500).json({ success: false, message: 'Internal server error while removing WhatsApp group' });
  }
};


