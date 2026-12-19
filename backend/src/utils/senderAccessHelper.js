import { supabase } from '../config/supabase.js';
import { validateEmail } from '../services/emailService.js';

export const CORE_COMPANY_SENDERS = [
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
    description: 'Automated birthday wishes and community celebration greetings',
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

// Additional operational aliases accepted as company defaults
const LEGACY_COMPANY_ALIAS_EMAILS = ['hr@zenemoo.in', 'careers@zenemoo.in'];

let cachedCompanySenders = null;
let cacheTimestamp = 0;
const SENDER_CACHE_TTL_MS = 60 * 1000;

export const invalidateCompanySenderCache = () => {
  cachedCompanySenders = null;
  cacheTimestamp = 0;
};

/**
 * Parse comma/semicolon/whitespace separated sender email list into clean lowercase array
 */
export const parseAllowedSendersList = (raw) => {
  if (!raw) return [];
  const items = Array.isArray(raw) ? raw : String(raw).split(/[,;\s]+/);
  const result = new Set();
  for (const item of items) {
    const clean = String(item || '').trim().toLowerCase();
    if (clean && validateEmail(clean)) {
      result.add(clean);
    }
  }
  return Array.from(result);
};

/**
 * Fetch and cache registered company sender records from zenemoo_email_addresses
 */
export const getRegisteredCompanySenderRecords = async (inMemoryAddresses = CORE_COMPANY_SENDERS) => {
  const now = Date.now();
  if (cachedCompanySenders && now - cacheTimestamp < SENDER_CACHE_TTL_MS) {
    return cachedCompanySenders;
  }

  let rows = null;
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('zenemoo_email_addresses')
        .select('*')
        .order('created_at', { ascending: true });
      if (!error && Array.isArray(data) && data.length > 0) {
        rows = data;
      }
    } catch (err) {
      console.warn('[SenderRegistry] Supabase read fallback:', err.message);
    }
  }

  const finalRows = rows || inMemoryAddresses;
  cachedCompanySenders = finalRows;
  cacheTimestamp = now;
  return finalRows;
};

/**
 * Return lowercase array of active company sender email strings
 */
export const getActiveCompanySenderEmails = async (inMemoryAddresses = CORE_COMPANY_SENDERS) => {
  const records = await getRegisteredCompanySenderRecords(inMemoryAddresses);
  const emailSet = new Set(LEGACY_COMPANY_ALIAS_EMAILS);

  for (const r of records) {
    const clean = String(r?.email || '').trim().toLowerCase();
    const status = String(r?.status || 'verified').toLowerCase();
    const outgoing = r?.outgoing_enabled !== false;
    if (clean && status !== 'disabled' && outgoing) {
      emailSet.add(clean);
    }
  }

  return Array.from(emailSet);
};

/**
 * Resolve true caller email permissions from database (checks authorized_admin_emails for Admin Portal and user_accounts for Team/HR Portal)
 */
export const resolveCallerSenderPermissions = async (req) => {
  const jwtRole = String(req.user?.role || '').toLowerCase().trim().replace(/\s+/g, '_');
  const userEmail = String(req.user?.email || '').toLowerCase().trim();
  const isTeamPortalUser = Boolean(req.user?.team_member_id);

  let effectiveRole = jwtRole;
  let assignedSenders = parseAllowedSendersList(req.user?.allowed_senders || req.user?.allowedSenders);

  if (supabase) {
    try {
      if (isTeamPortalUser || !['admin', 'super_admin', 'administrator', 'superadmin', 'root'].includes(jwtRole)) {
        // Team / HR portal user -> check user_accounts
        const userId = req.user?.id;
        let query = supabase.from('user_accounts').select('role, allowed_senders, status');
        query = userId && !String(userId).startsWith('admin_')
          ? query.eq('id', userId)
          : query.eq('email', userEmail);

        const { data, error } = await query.maybeSingle();
        if (!error && data) {
          if (data.role) {
            effectiveRole = String(data.role).toLowerCase().trim().replace(/\s+/g, '_');
          }
          assignedSenders = parseAllowedSendersList(data.allowed_senders);
        }
      } else if (userEmail) {
        // Admin portal user -> check authorized_admin_emails for exact RBAC role (Super Admin / Administrator / Manager) & allowed_senders
        let data = null;
        const primaryRes = await supabase
          .from('authorized_admin_emails')
          .select('role, allowed_senders, status')
          .eq('email', userEmail)
          .maybeSingle();

        if (!primaryRes.error) {
          data = primaryRes.data;
        } else {
          // Graceful fallback if allowed_senders column has not been migrated yet
          const fallbackRes = await supabase
            .from('authorized_admin_emails')
            .select('role, status')
            .eq('email', userEmail)
            .maybeSingle();
          if (!fallbackRes.error) {
            data = fallbackRes.data;
          }
        }

        if (data) {
          if (data.role) {
            effectiveRole = String(data.role).toLowerCase().trim().replace(/\s+/g, '_');
          }
          if (data.allowed_senders !== undefined) {
            assignedSenders = parseAllowedSendersList(data.allowed_senders);
          }
        }
      }
    } catch (err) {
      console.warn('[SenderPermissions] Lookup fallback:', err.message);
    }
  }

  const isManager = effectiveRole === 'manager';
  const isStaffOrHrRole = [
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
  ].includes(effectiveRole);
  const isOwnerFallback =
    !isTeamPortalUser &&
    !isStaffOrHrRole &&
    !isManager &&
    (!effectiveRole || ['admin', 'super_admin', 'administrator', 'superadmin', 'root'].includes(effectiveRole)) &&
    ['mr.prem2006@gmail.com', 'zenemootech@gmail.com', 'contact@zenemoo.in'].includes(userEmail);
  const isFullAdmin =
    !isTeamPortalUser &&
    !isStaffOrHrRole &&
    !isManager &&
    (['admin', 'super_admin', 'administrator', 'superadmin', 'root'].includes(effectiveRole) || isOwnerFallback);

  return {
    effectiveRole,
    userEmail,
    isManager,
    isFullAdmin,
    assignedSenders,
  };
};
