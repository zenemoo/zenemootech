import { supabase } from './supabaseClient';
import { opportunityApi } from '../services/api';

export interface CustomQuestion {
  id: string;
  label: string;
  type: 'text' | 'textarea' | 'number' | 'select' | 'multiselect' | 'yesno' | 'email' | 'phone' | 'date' | 'checkbox';
  options?: string[];
  required: boolean;
  placeholder?: string;
  helper_text?: string;
}

export interface OpportunityContactDetails {
  email?: string;
  phone?: string;
  contact_person?: string;
}

export interface OpportunityProgram {
  id: string;
  position: number;
  title: string;
  partner_name: string;
  badge?: string;
  status: 'active' | 'stopped' | 'coming_soon' | 'draft';
  description: string;
  company_logo?: string;
  poster_url?: string;
  public_id?: string;
  project_code?: string;
  project_type?: string;
  features: string[];
  requirements: string[];
  language_skills?: string[];
  eligibility_criteria?: string[];
  linkedin_post_url?: string;
  pdf_link?: string;
  contact_details?: OpportunityContactDetails;
  custom_questions?: CustomQuestion[];
  action_url: string;

  // Communication links
  whatsapp_group_url?: string;
  whatsapp_channel_url?: string;
  telegram_url?: string;
  contact_support_url?: string;

  // Social & Promotion links
  x_post_url?: string;
  facebook_post_url?: string;
  instagram_url?: string;
  youtube_url?: string;
  other_social_url?: string;
  application_post_url?: string;

  // Project details & requirements
  about_project?: string;
  what_you_will_do?: string[];
  experience_requirements?: string;
  equipment_requirements?: string;
  internet_requirements?: string;
  working_hours?: string;
  project_duration?: string;
  payment_info?: string;
  payment_frequency?: string;
  work_mode?: 'remote' | 'hybrid' | 'onsite' | string;
  availability_requirement?: string;

  // Highlights & Benefits
  project_highlights?: string[];
  benefits?: string[];
  why_join?: string;
  important_notes?: string;

  // Optional Per-Project Work Guide (Unlisted / Talent Hub & Emails)
  work_guide?: string;
  has_work_guide?: boolean;

  applicant_count?: number;
  assigned_user_ids?: string[];
  assigned_count?: number;
  created_at?: string;
  updated_at?: string;
}

// ----------------------------------------------------------------------
// CENTRALIZED DATA PARSING & NORMALIZATION UTILITIES
// ----------------------------------------------------------------------

/**
 * Safely parses options input into a clean string array.
 * Supports comma-separated strings ("Opt A, Opt B"), newline-separated strings, or arrays.
 */
export const parseQuestionOptions = (optionsInput: any): string[] => {
  if (!optionsInput) return [];
  if (Array.isArray(optionsInput)) {
    return optionsInput
      .flatMap((opt) => (typeof opt === 'string' ? opt.split(/[\n,]/) : [String(opt)]))
      .map((s) => s.trim())
      .filter(Boolean);
  }
  if (typeof optionsInput === 'string') {
    return optionsInput
      .split(/[\n,]/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
};

/**
 * Normalizes custom question data structure ensuring stable IDs, valid question types,
 * required flags, and clean options arrays.
 */
export const normalizeQuestion = (q: any, idx: number): CustomQuestion => {
  const rawType = (q.type || '').toLowerCase().trim();
  const rawOptions = q.options || q.choices || [];
  const parsedOptions = parseQuestionOptions(rawOptions);

  let finalType: CustomQuestion['type'] = 'text';

  if (rawType === 'textarea' || rawType === 'longtext' || rawType === 'paragraph') {
    finalType = 'textarea';
  } else if (rawType === 'number' || rawType === 'numeric' || rawType === 'integer') {
    finalType = 'number';
  } else if (rawType === 'email') {
    finalType = 'email';
  } else if (rawType === 'phone' || rawType === 'tel' || rawType === 'mobile') {
    finalType = 'phone';
  } else if (rawType === 'date') {
    finalType = 'date';
  } else if (rawType === 'yesno' || rawType === 'yes_no' || rawType === 'boolean') {
    finalType = 'yesno';
  } else if (rawType === 'checkbox') {
    finalType = 'checkbox';
  } else if (
    rawType === 'multiselect' ||
    rawType === 'multi_select' ||
    rawType === 'multiple_choice' ||
    rawType === 'multiple-choice' ||
    rawType === 'checkboxes'
  ) {
    finalType = 'multiselect';
  } else if (
    rawType === 'select' ||
    rawType === 'single_choice' ||
    rawType === 'single-choice' ||
    rawType === 'choice' ||
    rawType === 'dropdown' ||
    rawType === 'radio'
  ) {
    finalType = 'select';
  } else if (parsedOptions.length > 0) {
    // If options exist but type is unspecified or text, treat as select
    finalType = 'select';
  }

  const cleanPlaceholder = typeof q.placeholder === 'string' ? q.placeholder.trim() : '';
  const cleanHelperText = typeof q.helper_text === 'string' ? q.helper_text.trim() : '';

  return {
    id: q.id || `q_${Date.now()}_${idx}`,
    label: (q.label || q.question || q.text || `Question ${idx + 1}`).trim(),
    type: finalType,
    options: parsedOptions,
    required: q.required === true || q.is_required === true,
    ...(cleanPlaceholder ? { placeholder: cleanPlaceholder } : {}),
    ...(cleanHelperText ? { helper_text: cleanHelperText } : {}),
  };
};

/**
 * Normalizes a complete OpportunityProgram object ensuring robust backward compatibility
 * for old and new records alike.
 */
export const normalizeOpportunity = (op: any): OpportunityProgram => {
  if (!op) return {} as OpportunityProgram;

  const rawQuestions = Array.isArray(op.custom_questions) ? op.custom_questions : [];
  const normalizedQuestions = rawQuestions.map((q: any, idx: number) => normalizeQuestion(q, idx));

  return {
    id: String(op.id || `op_${Date.now()}`),
    position: Number(op.position) || 1,
    title: String(op.title || '').trim(),
    partner_name: String(op.partner_name || '').trim(),
    badge: op.badge ? String(op.badge).trim() : undefined,
    status: op.status || 'active',
    description: String(op.description || '').trim(),
    company_logo: op.company_logo ? String(op.company_logo).trim() : undefined,
    poster_url: op.poster_url ? String(op.poster_url).trim() : undefined,
    public_id: op.public_id || op.project_code ? String(op.public_id || op.project_code).trim() : undefined,
    project_code: op.project_code || op.public_id ? String(op.project_code || op.public_id).trim() : undefined,
    project_type: op.project_type ? String(op.project_type).trim() : undefined,

    features: Array.isArray(op.features) ? op.features.map((item: any) => String(item).trim()).filter(Boolean) : [],
    requirements: Array.isArray(op.requirements) ? op.requirements.map((item: any) => String(item).trim()).filter(Boolean) : [],
    language_skills: Array.isArray(op.language_skills) ? op.language_skills.map((item: any) => String(item).trim()).filter(Boolean) : [],
    eligibility_criteria: Array.isArray(op.eligibility_criteria) ? op.eligibility_criteria.map((item: any) => String(item).trim()).filter(Boolean) : [],

    whatsapp_group_url: op.whatsapp_group_url ? String(op.whatsapp_group_url).trim() : undefined,
    whatsapp_channel_url: op.whatsapp_channel_url ? String(op.whatsapp_channel_url).trim() : undefined,
    telegram_url: op.telegram_url ? String(op.telegram_url).trim() : undefined,
    contact_support_url: op.contact_support_url ? String(op.contact_support_url).trim() : undefined,

    linkedin_post_url: op.linkedin_post_url ? String(op.linkedin_post_url).trim() : undefined,
    x_post_url: op.x_post_url || op.facebook_post_url ? String(op.x_post_url || op.facebook_post_url).trim() : undefined,
    facebook_post_url: op.facebook_post_url || op.x_post_url ? String(op.facebook_post_url || op.x_post_url).trim() : undefined,
    instagram_url: op.instagram_url ? String(op.instagram_url).trim() : undefined,
    youtube_url: op.youtube_url ? String(op.youtube_url).trim() : undefined,
    other_social_url: op.other_social_url ? String(op.other_social_url).trim() : undefined,
    application_post_url: op.application_post_url ? String(op.application_post_url).trim() : undefined,
    pdf_link: op.pdf_link ? String(op.pdf_link).trim() : undefined,

    contact_details: op.contact_details && typeof op.contact_details === 'object' ? op.contact_details : {},

    about_project: op.about_project ? String(op.about_project).trim() : undefined,
    what_you_will_do: Array.isArray(op.what_you_will_do) ? op.what_you_will_do.map((item: any) => String(item).trim()).filter(Boolean) : [],
    experience_requirements: op.experience_requirements ? String(op.experience_requirements).trim() : undefined,
    equipment_requirements: op.equipment_requirements ? String(op.equipment_requirements).trim() : undefined,
    internet_requirements: op.internet_requirements ? String(op.internet_requirements).trim() : undefined,
    working_hours: op.working_hours ? String(op.working_hours).trim() : undefined,
    project_duration: op.project_duration ? String(op.project_duration).trim() : undefined,
    payment_info: op.payment_info ? String(op.payment_info).trim() : undefined,
    payment_frequency: op.payment_frequency ? String(op.payment_frequency).trim() : undefined,
    work_mode: op.work_mode ? String(op.work_mode).trim() : 'remote',
    availability_requirement: op.availability_requirement ? String(op.availability_requirement).trim() : undefined,

    project_highlights: Array.isArray(op.project_highlights) ? op.project_highlights.map((item: any) => String(item).trim()).filter(Boolean) : [],
    benefits: Array.isArray(op.benefits) ? op.benefits.map((item: any) => String(item).trim()).filter(Boolean) : [],
    why_join: op.why_join ? String(op.why_join).trim() : undefined,
    important_notes: op.important_notes ? String(op.important_notes).trim() : undefined,

    work_guide: op.work_guide !== undefined && op.work_guide !== null ? String(op.work_guide) : undefined,
    has_work_guide: Boolean(op.has_work_guide || (op.work_guide && String(op.work_guide).trim())),

    custom_questions: normalizedQuestions,
    action_url: op.action_url || '#desicrew-contributors',
    applicant_count: typeof op.applicant_count === 'number' ? op.applicant_count : undefined,
    assigned_user_ids: Array.isArray(op.assigned_user_ids) ? op.assigned_user_ids.map(String) : undefined,
    assigned_count: typeof op.assigned_count === 'number' ? op.assigned_count : (Array.isArray(op.assigned_user_ids) ? op.assigned_user_ids.length : undefined),
    created_at: op.created_at,
    updated_at: op.updated_at,
  };
};

const LOCAL_STORAGE_KEY = 'zenemoo_opportunities_db';

const getLocalOpportunities = (): OpportunityProgram[] => {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed
          .map(normalizeOpportunity)
          .sort((a, b) => Number(a.position) - Number(b.position));
      }
    }
  } catch (e) { }
  return [];
};

const saveLocalOpportunities = (list: OpportunityProgram[]): OpportunityProgram[] => {
  const sorted = list
    .map(normalizeOpportunity)
    .map((item, idx) => ({ ...item, position: idx + 1 }))
    .sort((a, b) => Number(a.position) - Number(b.position));
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(sorted));
  } catch (e) { }
  return sorted;
};


let opportunitiesMemoryCache: { data: OpportunityProgram[] | null; timestamp: number } = {
  data: null,
  timestamp: 0,
};
let adminOpportunitiesMemoryCache: { data: OpportunityProgram[] | null; timestamp: number } = {
  data: null,
  timestamp: 0,
};
const OPPORTUNITIES_CACHE_TTL_MS = 3 * 60 * 1000; // 3 minutes client cache

export const invalidateOpportunitiesCache = () => {
  opportunitiesMemoryCache = { data: null, timestamp: 0 };
  adminOpportunitiesMemoryCache = { data: null, timestamp: 0 };
};

// Fetch public opportunities ordered by position ASC (with client-side in-memory caching)
// Uses backend API (which securely serves all non-draft programs: active, coming_soon, stopped), falling back to Supabase direct anon query or local storage
export const getStoredOpportunities = async (forceRefresh = false): Promise<OpportunityProgram[]> => {
  const now = Date.now();
  if (!forceRefresh && opportunitiesMemoryCache.data && now - opportunitiesMemoryCache.timestamp < OPPORTUNITIES_CACHE_TTL_MS) {
    return opportunitiesMemoryCache.data;
  }

  // 1. Fetch from public backend API (primary path)
  try {
    const res = await opportunityApi.getAll();
    if (res.data && res.data.data && Array.isArray(res.data.data)) {
      const live = res.data.data
        .map(normalizeOpportunity)
        .sort((a: OpportunityProgram, b: OpportunityProgram) => Number(a.position) - Number(b.position))
        .map((item: OpportunityProgram, idx: number) => ({ ...item, position: idx + 1 }));
      opportunitiesMemoryCache = { data: live, timestamp: now };
      saveLocalOpportunities(live);
      return live;
    }
  } catch (err: any) {
    console.warn('Backend API getOpportunities unavailable. Trying Supabase fallback:', err.message);
  }

  // 2. Direct Supabase anon fallback (restricted by RLS)
  try {
    const { data, error } = await supabase
      .from('opportunities')
      .select('id, position, title, partner_name, badge, status, description, company_logo, poster_url, public_id, features, requirements, language_skills, eligibility_criteria, whatsapp_group_url, whatsapp_channel_url, telegram_url, contact_support_url, linkedin_post_url, x_post_url, facebook_post_url, instagram_url, youtube_url, other_social_url, application_post_url, pdf_link, contact_details, custom_questions, action_url, about_project, what_you_will_do, experience_requirements, equipment_requirements, internet_requirements, working_hours, project_duration, payment_info, payment_frequency, work_mode, availability_requirement, project_highlights, benefits, why_join, important_notes, created_at, updated_at')
      .order('position', { ascending: true });

    if (!error && Array.isArray(data)) {
      const formatted = data
        .map(normalizeOpportunity)
        .sort((a, b) => Number(a.position) - Number(b.position))
        .map((item, idx) => ({ ...item, position: idx + 1 }));

      opportunitiesMemoryCache = { data: formatted, timestamp: now };
      saveLocalOpportunities(formatted);
      return formatted;
    } else if (error) {
      console.warn('Supabase fetch opportunities error:', error.message);
    }
  } catch (err: any) {
    console.warn('Direct Supabase fetch opportunities error:', err.message);
  }

  return getLocalOpportunities();
};

// Fetch ALL opportunities for Admin via authenticated backend service_role API
// Includes all statuses: active, coming_soon, stopped, draft
export const getAllOpportunitiesForAdmin = async (forceRefresh = false): Promise<OpportunityProgram[]> => {
  const now = Date.now();
  if (!forceRefresh && adminOpportunitiesMemoryCache.data && now - adminOpportunitiesMemoryCache.timestamp < OPPORTUNITIES_CACHE_TTL_MS) {
    return adminOpportunitiesMemoryCache.data;
  }

  try {
    const res = await opportunityApi.getAllAdmin();
    if (res.data && res.data.data && Array.isArray(res.data.data)) {
      const live = res.data.data
        .map(normalizeOpportunity)
        .sort((a: OpportunityProgram, b: OpportunityProgram) => Number(a.position) - Number(b.position))
        .map((item: OpportunityProgram, idx: number) => ({ ...item, position: idx + 1 }));
      adminOpportunitiesMemoryCache = { data: live, timestamp: now };
      saveLocalOpportunities(live);
      return live;
    }
  } catch (err: any) {
    console.warn('Admin opportunities API error. Trying fallback:', err.message);
  }

  // Fallback to getStoredOpportunities or local cache if offline
  return getStoredOpportunities(forceRefresh);
};

export interface PaginatedAdminOpportunitiesResult {
  items: OpportunityProgram[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  totalCount: number;
  activeCount: number;
  posterCount: number;
}

// Fetch paginated opportunities for Admin (low Supabase egress: fetches only requested page + head:true counts)
export const getPaginatedOpportunitiesForAdmin = async (params: {
  page?: number;
  pageSize?: number;
  search?: string;
  status?: string;
} = {}): Promise<PaginatedAdminOpportunitiesResult> => {
  const page = Math.max(1, params.page || 1);
  const pageSize = Math.max(1, params.pageSize || 6);

  try {
    const res = await opportunityApi.getAllAdmin({
      page,
      pageSize,
      search: params.search?.trim() || undefined,
      status: params.status && params.status !== 'all' ? params.status : undefined,
    });

    if (res.data && Array.isArray(res.data.data)) {
      const items = res.data.data.map(normalizeOpportunity);
      const total = typeof res.data.total === 'number' ? res.data.total : items.length;
      const totalCount = typeof res.data.totalCount === 'number' ? res.data.totalCount : total;
      const activeCount = typeof res.data.activeCount === 'number' ? res.data.activeCount : items.filter((o: OpportunityProgram) => o.status === 'active').length;
      const posterCount = typeof res.data.posterCount === 'number' ? res.data.posterCount : items.filter((o: OpportunityProgram) => Boolean(o.poster_url)).length;

      return {
        items,
        page: typeof res.data.page === 'number' ? res.data.page : page,
        pageSize: typeof res.data.pageSize === 'number' ? res.data.pageSize : pageSize,
        total,
        totalPages: typeof res.data.totalPages === 'number' ? res.data.totalPages : Math.max(1, Math.ceil(total / pageSize)),
        totalCount,
        activeCount,
        posterCount,
      };
    }
  } catch (err: any) {
    console.warn('Paginated admin opportunities API error. Trying fallback:', err.message);
  }

  // Fallback client slice if offline
  const all = await getAllOpportunitiesForAdmin();
  const q = (params.search || '').trim().toLowerCase();
  const filtered = all.filter((op) => {
    if (params.status && params.status !== 'all' && op.status !== params.status) return false;
    if (!q) return true;
    return (
      op.title.toLowerCase().includes(q) ||
      op.partner_name.toLowerCase().includes(q) ||
      (op.project_code || op.public_id || '').toLowerCase().includes(q) ||
      op.status.toLowerCase().includes(q)
    );
  });
  const total = filtered.length;
  const start = (page - 1) * pageSize;
  return {
    items: filtered.slice(start, start + pageSize),
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
    totalCount: all.length,
    activeCount: all.filter((o) => o.status === 'active').length,
    posterCount: all.filter((o) => Boolean(o.poster_url)).length,
  };
};

// Fetch assigned opportunities for Team / HR / Portal users (strictly scoped on backend; never falls back to public/all list)
export const getAssignedOpportunitiesList = async (): Promise<OpportunityProgram[]> => {
  const res = await opportunityApi.getAssigned();
  if (res.data && Array.isArray(res.data.data)) {
    return res.data.data.map(normalizeOpportunity);
  }
  return [];
};

export const getPaginatedAssignedOpportunities = async (params: {
  page?: number;
  pageSize?: number;
  search?: string;
  status?: string;
} = {}): Promise<PaginatedAdminOpportunitiesResult> => {
  const page = Math.max(1, params.page || 1);
  const pageSize = Math.max(1, params.pageSize || 12);

  const res = await opportunityApi.getAssigned({
    page,
    pageSize,
    search: params.search?.trim() || undefined,
    status: params.status && params.status !== 'all' ? params.status : undefined,
  });

  const items = Array.isArray(res.data?.data) ? res.data.data.map(normalizeOpportunity) : [];
  const total = typeof res.data?.total === 'number' ? res.data.total : items.length;
  const totalCount = typeof res.data?.totalCount === 'number' ? res.data.totalCount : total;
  const activeCount = typeof res.data?.activeCount === 'number' ? res.data.activeCount : items.filter((o: OpportunityProgram) => o.status === 'active').length;
  const posterCount = typeof res.data?.posterCount === 'number' ? res.data.posterCount : items.filter((o: OpportunityProgram) => Boolean(o.poster_url)).length;

  return {
    items,
    page: typeof res.data?.page === 'number' ? res.data.page : page,
    pageSize: typeof res.data?.pageSize === 'number' ? res.data.pageSize : pageSize,
    total,
    totalPages: typeof res.data?.totalPages === 'number' ? res.data.totalPages : Math.max(1, Math.ceil(total / pageSize)),
    totalCount,
    activeCount,
    posterCount,
  };
};

// Fetch full details of a single opportunity on demand (used when opening Edit modal)
export const getAdminOpportunityById = async (id: string): Promise<OpportunityProgram | null> => {
  if (!id || isTempId(id)) return null;
  try {
    const res = await opportunityApi.getByIdAdmin(id);
    if (res.data && res.data.data) {
      return normalizeOpportunity(res.data.data);
    }
  } catch (err: any) {
    console.warn('Fetch single admin opportunity note:', err.message);
  }
  return null;
};

// Fetch public opportunities excluding drafts
export const getPublicOpportunities = async (): Promise<OpportunityProgram[]> => {
  const list = await getStoredOpportunities();
  return list.filter((op) => op.status !== 'draft');
};

// Helper to check if an ID is a temporary frontend ID
export const isTempId = (id?: string | null): boolean => {
  if (!id) return true;
  const str = String(id).trim().toLowerCase();
  return str.startsWith('temp_') || str.startsWith('new_') || str.includes('temp');
};

// Save or update opportunity directly in Supabase (with column fallback safety)
export const saveOpportunityToApi = async (
  opportunity: Partial<OpportunityProgram>,
  options?: { scopedPortal?: boolean }
): Promise<OpportunityProgram[]> => {
  let localList = getLocalOpportunities();

  const isExistingRecord = Boolean(opportunity.id && !isTempId(opportunity.id));
  const targetPosition = opportunity.position ? Number(opportunity.position) : 1;

  // Normalize questions & array fields before constructing payload
  const rawQuestions = Array.isArray(opportunity.custom_questions) ? opportunity.custom_questions : [];
  const normalizedQuestions = rawQuestions.map((q, idx) => normalizeQuestion(q, idx));

  const fullPayload: Record<string, any> = {
    title: (opportunity.title || 'New Opportunity Program').trim(),
    partner_name: (opportunity.partner_name || 'Partner Company').trim(),
    badge: (opportunity.badge || 'ACTIVE').trim(),
    status: opportunity.status || 'active',
    description: (opportunity.description || '').trim(),
    company_logo: (opportunity.company_logo || '').trim(),
    poster_url: (opportunity.poster_url || '').trim(),
    public_id: (opportunity.project_code || opportunity.public_id || '').trim(),
    project_code: (opportunity.project_code || opportunity.public_id || '').trim(),
    project_type: (opportunity.project_type || '').trim(),
    features: Array.isArray(opportunity.features) ? opportunity.features.map((item: any) => String(item).trim()).filter(Boolean) : [],
    requirements: Array.isArray(opportunity.requirements) ? opportunity.requirements.map((item: any) => String(item).trim()).filter(Boolean) : [],
    language_skills: Array.isArray(opportunity.language_skills) ? opportunity.language_skills.map((item: any) => String(item).trim()).filter(Boolean) : [],
    eligibility_criteria: Array.isArray(opportunity.eligibility_criteria) ? opportunity.eligibility_criteria.map((item: any) => String(item).trim()).filter(Boolean) : [],
    linkedin_post_url: (opportunity.linkedin_post_url || '').trim(),
    pdf_link: (opportunity.pdf_link || '').trim(),
    contact_details: opportunity.contact_details || {},
    custom_questions: normalizedQuestions,
    action_url: (opportunity.action_url || '#desicrew-contributors').trim(),
    position: targetPosition,
    updated_at: new Date().toISOString(),

    // Extended fields
    whatsapp_group_url: (opportunity.whatsapp_group_url || '').trim(),
    whatsapp_channel_url: (opportunity.whatsapp_channel_url || '').trim(),
    telegram_url: (opportunity.telegram_url || '').trim(),
    contact_support_url: (opportunity.contact_support_url || '').trim(),
    x_post_url: (opportunity.x_post_url || opportunity.facebook_post_url || '').trim(),
    facebook_post_url: (opportunity.facebook_post_url || opportunity.x_post_url || '').trim(),
    instagram_url: (opportunity.instagram_url || '').trim(),
    youtube_url: (opportunity.youtube_url || '').trim(),
    other_social_url: (opportunity.other_social_url || '').trim(),
    application_post_url: (opportunity.application_post_url || '').trim(),
    about_project: (opportunity.about_project || '').trim(),
    what_you_will_do: Array.isArray(opportunity.what_you_will_do) ? opportunity.what_you_will_do.map((item: any) => String(item).trim()).filter(Boolean) : [],
    experience_requirements: (opportunity.experience_requirements || '').trim(),
    equipment_requirements: (opportunity.equipment_requirements || '').trim(),
    internet_requirements: (opportunity.internet_requirements || '').trim(),
    working_hours: (opportunity.working_hours || '').trim(),
    project_duration: (opportunity.project_duration || '').trim(),
    payment_info: (opportunity.payment_info || '').trim(),
    payment_frequency: (opportunity.payment_frequency || '').trim(),
    work_mode: opportunity.work_mode || 'remote',
    availability_requirement: (opportunity.availability_requirement || '').trim(),
    project_highlights: Array.isArray(opportunity.project_highlights) ? opportunity.project_highlights.map((item: any) => String(item).trim()).filter(Boolean) : [],
    benefits: Array.isArray(opportunity.benefits) ? opportunity.benefits.map((item: any) => String(item).trim()).filter(Boolean) : [],
    why_join: (opportunity.why_join || '').trim(),
    important_notes: (opportunity.important_notes || '').trim(),
    work_guide: typeof opportunity.work_guide === 'string' ? opportunity.work_guide.trim() : '',
    has_work_guide: Boolean(opportunity.work_guide && String(opportunity.work_guide).trim()),
  };

  const corePayload = {
    title: fullPayload.title,
    partner_name: fullPayload.partner_name,
    badge: fullPayload.badge,
    status: fullPayload.status,
    description: fullPayload.description,
    features: fullPayload.features,
    requirements: fullPayload.requirements,
    poster_url: fullPayload.poster_url,
    public_id: fullPayload.public_id,
    action_url: fullPayload.action_url,
    position: fullPayload.position,
    updated_at: fullPayload.updated_at,
  };

  try {
    let apiRes: any = null;
    if (isExistingRecord && opportunity.id) {
      apiRes = await opportunityApi.update(opportunity.id, fullPayload);
    } else {
      const insertPayload: Record<string, any> = { ...fullPayload, position: targetPosition };
      delete insertPayload.id;
      apiRes = await opportunityApi.create(insertPayload);
    }

    invalidateOpportunitiesCache();
    if (options?.scopedPortal) {
      if (Array.isArray(apiRes?.data?.opportunities)) {
        return apiRes.data.opportunities.map(normalizeOpportunity);
      }
      return await getAssignedOpportunitiesList();
    }
    const updatedList = await getAllOpportunitiesForAdmin(true);
    if (updatedList.length > 0) return updatedList;
  } catch (err: any) {
    if (options?.scopedPortal) {
      throw new Error(err.response?.data?.error || err.message || 'Failed to save assigned opportunity');
    }
    console.warn('Backend opportunity save error. Trying local fallback:', err.message);
  }

  // Fallback LocalStorage update
  if (isExistingRecord) {
    localList = localList.map((op) => (op.id === opportunity.id ? normalizeOpportunity({ ...op, ...fullPayload, id: opportunity.id }) : op));
  } else {
    const newRecord: OpportunityProgram = normalizeOpportunity({
      id: `op_${Date.now()}`,
      ...fullPayload,
      position: targetPosition,
      created_at: new Date().toISOString(),
    });
    const clampedPos = Math.max(1, Math.min(targetPosition, localList.length + 1));
    localList.splice(clampedPos - 1, 0, newRecord);
  }

  invalidateOpportunitiesCache();
  return saveLocalOpportunities(localList);
};

// Reorder position via Backend API
export const reorderOpportunityInApi = async (id: string, newPosition: number): Promise<OpportunityProgram[]> => {
  const targetPos = Math.max(1, Number(newPosition) || 1);

  try {
    await opportunityApi.reorder(id, targetPos);
  } catch (err: any) {
    console.warn('Backend opportunity reorder error. Trying local fallback:', err.message);
  }

  let localList = getLocalOpportunities();
  const targetIndex = localList.findIndex((p) => p.id === id);
  if (targetIndex !== -1) {
    const clampedPos = Math.max(1, Math.min(targetPos, localList.length));
    const [moved] = localList.splice(targetIndex, 1);
    localList.splice(clampedPos - 1, 0, moved);
    localList = saveLocalOpportunities(localList);
  }

  invalidateOpportunitiesCache();
  return getAllOpportunitiesForAdmin(true);
};

// Delete opportunity via Backend API
export const deleteOpportunityFromApi = async (
  id: string,
  options?: { scopedPortal?: boolean }
): Promise<OpportunityProgram[]> => {
  try {
    if (id) {
      const res = await opportunityApi.delete(id);
      invalidateOpportunitiesCache();
      if (options?.scopedPortal) {
        if (Array.isArray(res?.data?.opportunities)) {
          return res.data.opportunities.map(normalizeOpportunity);
        }
        return await getAssignedOpportunitiesList();
      }
    }
  } catch (e: any) {
    if (options?.scopedPortal) {
      throw new Error(e.response?.data?.error || e.message || 'Failed to delete assigned opportunity');
    }
    console.warn('Backend opportunity delete error:', e.message);
  }

  let localList = getLocalOpportunities().filter((p) => p.id !== id);
  localList = saveLocalOpportunities(localList);

  invalidateOpportunitiesCache();
  return getAllOpportunitiesForAdmin(true);
};
