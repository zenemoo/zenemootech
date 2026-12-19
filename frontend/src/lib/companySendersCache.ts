import { emailInboxApi } from '../services/api';

export interface CompanySenderRecord {
  id: string;
  display_name: string;
  email: string;
  domain: string;
  description?: string;
  mailbox_type: string;
  status: 'verified' | 'pending' | 'disabled';
  spf_status?: boolean;
  dkim_status?: boolean;
  dmarc_status?: boolean;
  domain_verified?: boolean;
  incoming_enabled?: boolean;
  outgoing_enabled?: boolean;
  created_at?: string;
}

export const FALLBACK_COMPANY_SENDERS: CompanySenderRecord[] = [
  {
    id: 'addr_contact',
    display_name: 'Zenemoo Business Team',
    email: 'contact@zenemoo.in',
    domain: 'zenemoo.in',
    description: 'Primary corporate business inquiries, partnerships, and client communications',
    mailbox_type: 'general',
    status: 'verified',
    spf_status: true,
    dkim_status: true,
    dmarc_status: true,
    domain_verified: true,
    incoming_enabled: true,
    outgoing_enabled: true,
  },
  {
    id: 'addr_support',
    display_name: 'Zenemoo Customer Support',
    email: 'support@zenemoo.in',
    domain: 'zenemoo.in',
    description: 'Customer helpdesk, technical assistance, platform onboarding, and tickets',
    mailbox_type: 'support',
    status: 'verified',
    spf_status: true,
    dkim_status: true,
    dmarc_status: true,
    domain_verified: true,
    incoming_enabled: true,
    outgoing_enabled: true,
  },
  {
    id: 'addr_info',
    display_name: 'Zenemoo Information Desk',
    email: 'info@zenemoo.in',
    domain: 'zenemoo.in',
    description: 'General public queries, media inquiries, press releases, and announcements',
    mailbox_type: 'info',
    status: 'verified',
    spf_status: true,
    dkim_status: true,
    dmarc_status: true,
    domain_verified: true,
    incoming_enabled: true,
    outgoing_enabled: true,
  },
  {
    id: 'addr_prem',
    display_name: 'Prem Founder',
    email: 'prem@zenemoo.in',
    domain: 'zenemoo.in',
    description: 'Executive founder desk for strategic partnerships and core operations',
    mailbox_type: 'executive',
    status: 'verified',
    spf_status: true,
    dkim_status: true,
    dmarc_status: true,
    domain_verified: true,
    incoming_enabled: true,
    outgoing_enabled: true,
  },
  {
    id: 'addr_hemanta',
    display_name: 'Hemanta Kumar Sahu',
    email: 'hemanta@zenemoo.in',
    domain: 'zenemoo.in',
    description: 'Engineering and data operations desk',
    mailbox_type: 'executive',
    status: 'verified',
    spf_status: true,
    dkim_status: true,
    dmarc_status: true,
    domain_verified: true,
    incoming_enabled: true,
    outgoing_enabled: true,
  },
  {
    id: 'addr_sangita',
    display_name: 'Sangita HR',
    email: 'sangita@zenemoo.in',
    domain: 'zenemoo.in',
    description: 'Human resources, contributor hiring, careers, and team onboarding',
    mailbox_type: 'hr',
    status: 'verified',
    spf_status: true,
    dkim_status: true,
    dmarc_status: true,
    domain_verified: true,
    incoming_enabled: true,
    outgoing_enabled: true,
  },
  {
    id: 'addr_noreply',
    display_name: 'Zenemoo System',
    email: 'noreply@zenemoo.in',
    domain: 'zenemoo.in',
    description: 'Automated system notifications, meeting confirmations, and reminders',
    mailbox_type: 'system',
    status: 'verified',
    spf_status: true,
    dkim_status: true,
    dmarc_status: true,
    domain_verified: true,
    incoming_enabled: false,
    outgoing_enabled: true,
  },
  {
    id: 'addr_greetings',
    display_name: 'Zenemoo Greetings',
    email: 'greetings@zenemoo.in',
    domain: 'zenemoo.in',
    description: 'Automated birthday wishes and celebration emails',
    mailbox_type: 'greetings',
    status: 'verified',
    spf_status: true,
    dkim_status: true,
    dmarc_status: true,
    domain_verified: true,
    incoming_enabled: true,
    outgoing_enabled: true,
  },
];

const SESSION_CACHE_KEY = 'zenemoo_company_senders_cache_v1';
const CACHE_TTL_MS = 5 * 60 * 1000;

let memoryCache: { data: CompanySenderRecord[]; fetchedAt: number } | null = null;
let inFlightPromise: Promise<CompanySenderRecord[]> | null = null;

/** Parse comma/semicolon/whitespace separated sender email string or array */
export const parseAllowedSenders = (raw?: string | string[] | null): string[] => {
  if (!raw) return [];
  const items = Array.isArray(raw) ? raw : String(raw).split(/[,;\s]+/);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const clean = String(item || '').trim().toLowerCase();
    if (clean && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean) && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
};

/** Helper to check if a userProfile object represents a Super Admin / Administrator (never Team/HR/Manager) */
export const resolveUserEmailRoleFlags = (userProfile?: any) => {
  const normalizedRole = String(userProfile?.role || '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '_');
  const userEmail = String(userProfile?.email || '').toLowerCase().trim();
  const isManager = normalizedRole === 'manager';
  const isTeamPortalUser =
    Boolean(userProfile?.team_member_id) ||
    [
      'hr',
      'team_member',
      'team',
      'project_manager',
      'marketing_lead',
      'tech_lead',
      'ai_specialist',
      'qa_lead',
      'lead',
      'core',
      'user',
    ].includes(normalizedRole);

  const isExplicitAdminRole = ['admin', 'super_admin', 'administrator', 'superadmin', 'root'].includes(normalizedRole);
  const isOwnerFallbackEmail =
    !isTeamPortalUser &&
    !isManager &&
    (!normalizedRole || isExplicitAdminRole) &&
    ['mr.prem2006@gmail.com', 'zenemootech@gmail.com', 'contact@zenemoo.in'].includes(userEmail);

  const isFullAdmin =
    !isTeamPortalUser &&
    !isManager &&
    (isExplicitAdminRole || Boolean(userProfile?.isSuperAdmin) || isOwnerFallbackEmail);

  return { normalizedRole, userEmail, isManager, isTeamPortalUser, isFullAdmin };
};

export const invalidateCompanySendersCache = () => {
  memoryCache = null;
  inFlightPromise = null;
  try {
    sessionStorage.removeItem(SESSION_CACHE_KEY);
  } catch (_) {}
};

/** Fetch registered company sender emails with memory + sessionStorage caching for low egress */
export const getCachedCompanySenders = async (forceRefresh = false): Promise<CompanySenderRecord[]> => {
  const now = Date.now();

  if (!forceRefresh && memoryCache && now - memoryCache.fetchedAt < CACHE_TTL_MS) {
    return memoryCache.data;
  }

  if (!forceRefresh && typeof sessionStorage !== 'undefined') {
    try {
      const raw = sessionStorage.getItem(SESSION_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.data) && now - parsed.fetchedAt < CACHE_TTL_MS) {
          memoryCache = parsed;
          return parsed.data;
        }
      }
    } catch (_) {}
  }

  if (inFlightPromise && !forceRefresh) {
    return inFlightPromise;
  }

  inFlightPromise = (async () => {
    try {
      const res = await emailInboxApi.getEmailAddresses();
      const rows = res.data?.success && Array.isArray(res.data.addresses) && res.data.addresses.length > 0
        ? (res.data.addresses as CompanySenderRecord[])
        : FALLBACK_COMPANY_SENDERS;
      const entry = { data: rows, fetchedAt: Date.now() };
      memoryCache = entry;
      try {
        sessionStorage.setItem(SESSION_CACHE_KEY, JSON.stringify(entry));
      } catch (_) {}
      return rows;
    } catch (_) {
      return memoryCache?.data || FALLBACK_COMPANY_SENDERS;
    } finally {
      inFlightPromise = null;
    }
  })();

  return inFlightPromise;
};
