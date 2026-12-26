import { supabase } from '../config/supabase.js';
import { queryAllBatched } from '../services/supabaseService.js';
import { googleAppsScriptService } from '../services/googleAppsScriptService.js';
import { invoiceD1Service } from '../services/invoiceD1Service.js';

// ============================================================================
// Constants & Source Metadata
// ============================================================================
const SNAPSHOT_TTL_MS = 90 * 1000; // 90s lightweight snapshot cache for non-RPC fallback
let peopleSnapshotCache = {
  builtAt: 0,
  peopleMap: null,
  sourceCounts: null,
};

export const invalidatePeopleDirectoryCache = () => {
  peopleSnapshotCache = { builtAt: 0, peopleMap: null, sourceCounts: null };
};

const SOURCE_META = {
  subscriber: {
    label: 'Newsletter Subscriber',
    shortLabel: 'Subscriber',
    category: 'marketing',
    protected: false,
    removableActions: ['unsubscribe', 'delete'],
  },
  google_group: {
    label: 'Google Group Community',
    shortLabel: 'Google Group',
    category: 'marketing',
    protected: false,
    removableActions: ['exclude'],
  },
  talent_network: {
    label: 'AI Data Network',
    shortLabel: 'Talent Network',
    category: 'talent',
    protected: false,
    removableActions: ['archive', 'delete'],
  },
  talent_team: {
    label: 'Agency Team Roster',
    shortLabel: 'Talent Team',
    category: 'talent',
    protected: false,
    removableActions: ['delete'],
  },
  applicant: {
    label: 'Program Application',
    shortLabel: 'Applicant',
    category: 'opportunity',
    protected: false,
    removableActions: ['anonymize', 'delete'],
  },
  referrer: {
    label: 'Program Referrer',
    shortLabel: 'Referrer',
    category: 'opportunity',
    protected: false,
    removableActions: ['clear_referrer'],
  },
  inquiry: {
    label: 'Contact Inquiry',
    shortLabel: 'Inquiry',
    category: 'lead',
    protected: false,
    removableActions: ['delete'],
  },
  call_booking: {
    label: '30-Min Call Booking',
    shortLabel: 'Call Booking',
    category: 'lead',
    protected: false,
    removableActions: ['anonymize', 'delete'],
  },
  support_ticket: {
    label: 'Support Ticket',
    shortLabel: 'Support Ticket',
    category: 'support',
    protected: false,
    removableActions: ['anonymize', 'delete'],
  },
  admin_event: {
    label: 'Scheduled Meeting / Event',
    shortLabel: 'Meeting / Event',
    category: 'operations',
    protected: false,
    removableActions: ['clear_contact'],
  },
  email_inbox: {
    label: 'Email Inbox Thread',
    shortLabel: 'Email Inbox',
    category: 'communication',
    protected: false,
    removableActions: ['trash'],
  },
  payment: {
    label: 'Payment Transaction',
    shortLabel: 'Payment',
    category: 'financial',
    protected: true,
    removableActions: [],
  },
  invoice_client: {
    label: 'Invoice Billing Client',
    shortLabel: 'Invoice Client',
    category: 'financial',
    protected: true,
    removableActions: [],
  },
  private_doc: {
    label: 'Private Vault / NDA',
    shortLabel: 'Private Vault',
    category: 'legal',
    protected: true,
    removableActions: [],
  },
  team: {
    label: 'Internal Staff Roster',
    shortLabel: 'Team Roster',
    category: 'staff',
    protected: true,
    removableActions: [],
  },
  user_account: {
    label: 'Portal RBAC Account',
    shortLabel: 'User Account',
    category: 'staff',
    protected: true,
    removableActions: [],
  },
  admin_access: {
    label: 'Authorized Admin List',
    shortLabel: 'Admin Access',
    category: 'staff',
    protected: true,
    removableActions: [],
  },
};

const BULK_REMOVABLE_SOURCES = [
  'subscriber',
  'google_group',
  'inquiry',
  'talent_network',
  'talent_team',
  'applicant',
  'referrer',
  'call_booking',
  'support_ticket',
  'admin_event',
];

// ============================================================================
// Pure Helpers
// ============================================================================
const normalizeEmail = (raw) => {
  if (!raw || typeof raw !== 'string') return '';
  const cleaned = raw.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned) ? cleaned : '';
};

const normalizePhone = (raw) => {
  if (!raw || typeof raw !== 'string') return { display: '', digits: '', last10: '' };
  const display = raw.trim();
  const digits = display.replace(/\D/g, '');
  const last10 = digits.length >= 10 ? digits.slice(-10) : digits;
  return { display, digits, last10 };
};

const sanitizePostgrestFilter = (val) => {
  if (!val || typeof val !== 'string') return '';
  return val.replace(/[,()*%]/g, '').trim();
};

const sanitizeExact = (val) => {
  if (!val || typeof val !== 'string') return '';
  return val.replace(/[,()]/g, '').trim();
};

const buildPersonKey = (email, phone) => {
  const cleanEmail = normalizeEmail(email);
  if (cleanEmail) return cleanEmail;
  const { digits, last10 } = normalizePhone(phone);
  if (digits.length >= 7) return `phone:${last10 || digits}`;
  return null;
};

const isPlaceholderName = (name) => {
  const clean = String(name || '').trim().toLowerCase();
  return !clean || clean === 'unknown' || clean === 'n/a' || clean === 'removed user' || clean === 'deleted user';
};

const safeQuery = async (promise) => {
  try {
    const res = await promise;
    if (res?.error) return [];
    return Array.isArray(res?.data) ? res.data : [];
  } catch (_) {
    return [];
  }
};

const safeHeadCount = async (promise) => {
  try {
    const res = await promise;
    if (res?.error) return 0;
    return Number(res?.count || 0);
  } catch (_) {
    return 0;
  }
};

const withTimeout = (promise, ms = 3000, fallback = null) =>
  Promise.race([
    promise.catch(() => fallback),
    new Promise((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]);

const writeAuditLog = async (req, eventType, targetEmail, details = {}) => {
  try {
    if (!supabase) return;
    await supabase.from('admin_audit_logs').insert([
      {
        event_type: eventType,
        email: req.user?.email || 'admin@zenemoo.in',
        ip_address: req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '127.0.0.1',
        user_agent: req.headers['user-agent'] || 'admin_dashboard',
        details: {
          targetEmail: targetEmail || null,
          ...details,
          timestamp: new Date().toISOString(),
        },
        created_at: new Date().toISOString(),
      },
    ]);
  } catch (_) {
    // Non-fatal audit logging
  }
};

// Compact touchpoint extractor descriptor (shared across targeted search & snapshot)
const DIRECTORY_SOURCES = [
  {
    sourceTag: 'subscriber',
    table: 'subscribers',
    columns: 'id, email, status, subscribed_at, unsubscribed_at',
    searchCols: ['email'],
    mapRow: (r) => ({
      email: r.email,
      phone: '',
      name: '',
      eventAt: r.subscribed_at || null,
    }),
  },
  {
    sourceTag: 'talent_network',
    table: 'talent_registrations',
    columns: 'id, full_name, email, phone, primary_role, status, is_archived, created_at',
    searchCols: ['full_name', 'email', 'phone', 'registration_code'],
    mapRow: (r) => ({
      email: r.email,
      phone: r.phone,
      name: r.full_name,
      eventAt: r.created_at || null,
    }),
  },
  {
    sourceTag: 'talent_team',
    table: 'talent_team_members',
    columns: 'id, full_name, email, phone, status, created_at, deleted_at',
    extraFilter: (q) => q.is('deleted_at', null),
    searchCols: ['full_name', 'email', 'phone', 'member_code'],
    mapRow: (r) => ({
      email: r.email,
      phone: r.phone,
      name: r.full_name,
      eventAt: r.created_at || null,
    }),
  },
  {
    sourceTag: 'applicant',
    table: 'opportunity_applications',
    columns: 'id, applicant_name, applicant_email, applicant_phone, referrer_name, referrer_email, status, created_at',
    searchCols: ['applicant_name', 'applicant_email', 'applicant_phone', 'referrer_name', 'referrer_email', 'applicant_id'],
    mapRows: (r) => {
      const items = [];
      if (r.applicant_email || r.applicant_phone) {
        items.push({
          sourceTag: 'applicant',
          email: r.applicant_email,
          phone: r.applicant_phone,
          name: r.applicant_name,
          eventAt: r.created_at || null,
        });
      }
      if (normalizeEmail(r.referrer_email)) {
        items.push({
          sourceTag: 'referrer',
          email: r.referrer_email,
          phone: '',
          name: r.referrer_name || '',
          eventAt: r.created_at || null,
        });
      }
      return items;
    },
  },
  {
    sourceTag: 'inquiry',
    table: 'contacts',
    columns: 'id, name, email, phone, status, created_at',
    searchCols: ['name', 'email', 'phone', 'inquiry_code'],
    mapRow: (r) => ({
      email: r.email,
      phone: r.phone,
      name: r.name,
      eventAt: r.created_at || null,
    }),
  },
  {
    sourceTag: 'call_booking',
    table: 'call_bookings',
    columns: 'id, full_name, email, phone, start_time, status, created_at',
    searchCols: ['full_name', 'email', 'phone', 'booking_id'],
    mapRow: (r) => ({
      email: r.email,
      phone: r.phone,
      name: r.full_name,
      eventAt: r.created_at || r.start_time || null,
    }),
  },
  {
    sourceTag: 'support_ticket',
    table: 'support_tickets',
    columns: 'id, user_name, user_email, status, created_at',
    searchCols: ['user_name', 'user_email', 'ticket_id'],
    mapRow: (r) => {
      if (normalizeEmail(r.user_email) === 'guest@zenemoo.in') return null;
      return { email: r.user_email, phone: '', name: r.user_name, eventAt: r.created_at || null };
    },
  },
  {
    sourceTag: 'payment',
    table: 'support_payments',
    columns: 'id, customer_name, customer_email, customer_phone, status, payment_time, created_at',
    searchCols: ['customer_name', 'customer_email', 'customer_phone', 'order_id'],
    mapRow: (r) => ({
      email: r.customer_email,
      phone: r.customer_phone,
      name: r.customer_name,
      eventAt: r.payment_time || r.created_at || null,
    }),
  },
  {
    sourceTag: 'admin_event',
    table: 'admin_events',
    columns: 'id, client_name, email, phone, start_time, status, created_at',
    searchCols: ['client_name', 'email', 'phone', 'event_id'],
    mapRow: (r) => ({
      email: r.email,
      phone: r.phone,
      name: r.client_name,
      eventAt: r.created_at || r.start_time || null,
    }),
  },
  {
    sourceTag: 'team',
    table: 'team',
    columns: 'id, name, email, phone, status, created_at',
    searchCols: ['name', 'email', 'phone', 'employee_id'],
    mapRow: (r) => ({
      email: r.email,
      phone: r.phone,
      name: r.name,
      eventAt: r.created_at || null,
    }),
  },
  {
    sourceTag: 'admin_access',
    table: 'authorized_admin_emails',
    columns: 'id, email, name, phone, status, created_at',
    searchCols: ['email', 'name', 'phone'],
    mapRow: (r) => ({
      email: r.email,
      phone: r.phone,
      name: r.name,
      eventAt: r.created_at || null,
    }),
  },
  {
    sourceTag: 'email_inbox',
    table: 'incoming_email_messages',
    columns: 'id, sender_name, sender_email, received_at, created_at',
    searchCols: ['sender_name', 'sender_email'],
    mapRow: (r) => {
      const em = normalizeEmail(r.sender_email);
      if (!em || em.endsWith('@zenemoo.in')) return null;
      return { email: em, phone: '', name: r.sender_name, eventAt: r.received_at || r.created_at || null };
    },
  },
];

// Aggregate raw touchpoints into deduplicated Person objects
const aggregateTouchpoints = (touchpoints, suppressedEmailSet = new Set()) => {
  const peopleMap = new Map();

  for (const tp of touchpoints) {
    const pKey = buildPersonKey(tp.email, tp.phone);
    if (!pKey) continue;

    const cleanEmail = normalizeEmail(tp.email);
    const { display: cleanPhone, digits: phoneDigits } = normalizePhone(tp.phone);
    const cleanName = !isPlaceholderName(tp.name) ? String(tp.name).trim() : '';
    const ts = tp.eventAt ? new Date(tp.eventAt).getTime() : 0;
    const validTs = Number.isFinite(ts) && ts > 0 ? ts : 0;

    let entry = peopleMap.get(pKey);
    if (!entry) {
      entry = {
        personKey: pKey,
        primaryName: cleanName || cleanEmail || cleanPhone || pKey,
        _bestNameTs: cleanName ? validTs : -1,
        namesSet: new Set(),
        primaryEmail: cleanEmail || '',
        primaryPhone: cleanPhone || '',
        _bestPhoneTs: cleanPhone ? validTs : -1,
        phonesSet: new Set(),
        phoneDigitsSet: new Set(),
        sourcesSet: new Set(),
        activityCount: 0,
        firstSeenMs: validTs || Number.MAX_SAFE_INTEGER,
        lastSeenMs: validTs || 0,
        isSuppressed: Boolean(cleanEmail && suppressedEmailSet.has(cleanEmail)),
      };
      peopleMap.set(pKey, entry);
    }

    if (cleanName) {
      entry.namesSet.add(cleanName);
      if (validTs >= entry._bestNameTs) {
        entry.primaryName = cleanName;
        entry._bestNameTs = validTs;
      }
    }
    if (cleanEmail && !entry.primaryEmail) {
      entry.primaryEmail = cleanEmail;
    }
    if (cleanEmail && suppressedEmailSet.has(cleanEmail)) {
      entry.isSuppressed = true;
    }
    if (cleanPhone) {
      entry.phonesSet.add(cleanPhone);
      if (phoneDigits) entry.phoneDigitsSet.add(phoneDigits);
      if (validTs >= entry._bestPhoneTs) {
        entry.primaryPhone = cleanPhone;
        entry._bestPhoneTs = validTs;
      }
    }
    entry.sourcesSet.add(tp.sourceTag);
    entry.activityCount += 1;
    if (validTs && validTs < entry.firstSeenMs) entry.firstSeenMs = validTs;
    if (validTs && validTs > entry.lastSeenMs) entry.lastSeenMs = validTs;
  }

  const results = [];
  for (const entry of peopleMap.values()) {
    const altNames = Array.from(entry.namesSet).filter(
      (n) => n.toLowerCase() !== entry.primaryName.toLowerCase()
    );
    results.push({
      personKey: entry.personKey,
      primaryName: entry.primaryName,
      altNames,
      primaryEmail: entry.primaryEmail,
      primaryPhone: entry.primaryPhone,
      allPhones: Array.from(entry.phonesSet),
      _phoneDigits: Array.from(entry.phoneDigitsSet),
      sourceTags: Array.from(entry.sourcesSet).sort(),
      activityCount: entry.activityCount,
      firstSeenAt:
        entry.firstSeenMs && entry.firstSeenMs < Number.MAX_SAFE_INTEGER
          ? new Date(entry.firstSeenMs).toISOString()
          : null,
      lastActivityAt: entry.lastSeenMs ? new Date(entry.lastSeenMs).toISOString() : null,
      isSuppressed: entry.isSuppressed,
    });
  }
  return results;
};

const fetchSuppressedEmailsSet = async () => {
  if (!supabase) return new Set();
  try {
    const rows = await queryAllBatched((from, to) =>
      supabase.from('contact_suppressions').select('email').range(from, to)
    );
    return new Set(rows.map((r) => normalizeEmail(r.email)).filter(Boolean));
  } catch (_) {
    return new Set();
  }
};

const fetchFallbackTouchpoints = async ({ searchQuery = '', sourceFilter = 'all' } = {}) => {
  const cleanQ = sanitizePostgrestFilter(searchQuery);
  const digitsQ = searchQuery.replace(/\D/g, '');
  const searchActive = Boolean(cleanQ || digitsQ.length >= 4);

  const selectedSources = DIRECTORY_SOURCES.filter((src) => {
    if (sourceFilter === 'all' || sourceFilter === 'multi' || sourceFilter === 'suppressed') return true;
    if (sourceFilter === 'referrer' && src.sourceTag === 'applicant') return true;
    return src.sourceTag === sourceFilter;
  });

  const queries = selectedSources.map((src) => {
    return queryAllBatched(
      (from, to) => {
        let q = supabase.from(src.table).select(src.columns).range(from, to);
        if (src.extraFilter) q = src.extraFilter(q);

        if (searchActive) {
          const terms = [];
          const textTerm = cleanQ;
          const phoneNeedle = digitsQ.length >= 4 ? digitsQ.slice(-10) : '';
          for (const col of src.searchCols) {
            if (textTerm) terms.push(`${col}.ilike.%${textTerm}%`);
            if (phoneNeedle && col.includes('phone') && phoneNeedle !== textTerm) {
              terms.push(`${col}.ilike.%${phoneNeedle}%`);
            }
          }
          if (terms.length > 0) q = q.or(terms.join(','));
        }
        return q;
      },
      { batchSize: 1000, maxRows: 25000 }
    )
      .catch(() => [])
      .then((rows) => {
        const mapped = [];
        for (const row of rows) {
          if (src.mapRows) {
            for (const sub of src.mapRows(row)) {
              if (sub) mapped.push(sub);
            }
          } else if (src.mapRow) {
            const single = src.mapRow(row);
            if (single) mapped.push({ sourceTag: src.sourceTag, ...single });
          }
        }
        return mapped;
      });
  });

  const chunks = await Promise.all(queries);
  return chunks.flat();
};

// ============================================================================
// 1. GET /api/admin/people — Server-Side Paginated Unified People Directory
// ============================================================================
export const getPeopleDirectory = async (req, res, next) => {
  try {
    if (!supabase) {
      return res.status(503).json({ success: false, message: 'Database connection unavailable.' });
    }

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const rawSize = parseInt(req.query.pageSize, 10) || 12;
    const pageSize = [10, 12, 15, 25, 50].includes(rawSize) ? rawSize : 12;
    const search = String(req.query.search || '').trim();
    const source = String(req.query.source || 'all').trim().toLowerCase();
    const sort = String(req.query.sort || 'recent').trim().toLowerCase();
    const forceRefresh = req.query.forceRefresh === 'true';

    // Path A: Try high-efficiency Postgres RPC first (0 full-table egress)
    try {
      const { data: rpcRows, error: rpcErr } = await supabase.rpc('get_people_directory_paginated', {
        p_page: page,
        p_page_size: pageSize,
        p_search: search,
        p_source: source,
        p_sort: sort,
      });

      if (!rpcErr && Array.isArray(rpcRows)) {
        const total = rpcRows.length > 0 ? Number(rpcRows[0].total_count || 0) : 0;
        const totalPages = Math.max(1, Math.ceil(total / pageSize));
        const clampedPage = Math.min(page, totalPages);

        const formatted = rpcRows.map((r) => ({
          personKey: r.person_key,
          primaryName: r.primary_name,
          altNames: Array.isArray(r.alt_names) ? r.alt_names : [],
          primaryEmail: r.primary_email || '',
          primaryPhone: r.primary_phone || '',
          allPhones: Array.isArray(r.all_phones) ? r.all_phones : [],
          sourceTags: Array.isArray(r.source_tags) ? r.source_tags : [],
          activityCount: Number(r.activity_count || 0),
          firstSeenAt: r.first_seen_at || null,
          lastActivityAt: r.last_activity_at || null,
          isSuppressed: Boolean(r.is_suppressed),
        }));

        // Lightweight HEAD-only counts for overview KPIs (zero row payload)
        let stats = null;
        if (req.query.includeStats === 'true' || page === 1) {
          const [subCount, talentCount, appCount, contactCount, bookingCount, suppCount] = await Promise.all([
            safeHeadCount(supabase.from('subscribers').select('id', { count: 'exact', head: true })),
            safeHeadCount(supabase.from('talent_registrations').select('id', { count: 'exact', head: true })),
            safeHeadCount(supabase.from('opportunity_applications').select('id', { count: 'exact', head: true })),
            safeHeadCount(supabase.from('contacts').select('id', { count: 'exact', head: true })),
            safeHeadCount(supabase.from('call_bookings').select('id', { count: 'exact', head: true })),
            safeHeadCount(supabase.from('contact_suppressions').select('id', { count: 'exact', head: true })),
          ]);
          stats = {
            totalMatchingPeople: total,
            suppressedCount: suppCount,
            recordsBySource: {
              subscriber: subCount,
              talent_network: talentCount,
              applicant: appCount,
              inquiry: contactCount,
              call_booking: bookingCount,
            },
          };
        }

        return res.json({
          success: true,
          mode: 'postgres_rpc',
          data: formatted,
          pagination: {
            page: clampedPage,
            pageSize,
            total,
            totalPages,
            hasNext: clampedPage < totalPages,
            hasPrevious: clampedPage > 1,
          },
          stats,
          sourceMeta: SOURCE_META,
        });
      }
    } catch (_) {
      // Fall through cleanly to JS fallback
    }

    // Path B: Smart Low-Egress Fallback (Targeted Search pushdown OR 90s compact projection cache)
    const suppressedSet = await fetchSuppressedEmailsSet();
    let peopleList = [];

    if (search.length > 0) {
      // Search pushed directly down to Supabase columns via ILIKE
      const touchpoints = await fetchFallbackTouchpoints({ searchQuery: search, sourceFilter: source });
      peopleList = aggregateTouchpoints(touchpoints, suppressedSet);

      const lowerQ = search.toLowerCase();
      const digitsQ = search.replace(/\D/g, '');
      peopleList = peopleList.filter((p) => {
        const textMatch =
          p.primaryName.toLowerCase().includes(lowerQ) ||
          p.altNames.some((n) => n.toLowerCase().includes(lowerQ)) ||
          p.primaryEmail.toLowerCase().includes(lowerQ) ||
          p.primaryPhone.toLowerCase().includes(lowerQ) ||
          p.allPhones.some((ph) => ph.toLowerCase().includes(lowerQ));
        const phoneDigitMatch =
          digitsQ.length >= 4 && p._phoneDigits.some((dp) => dp.includes(digitsQ));
        return textMatch || phoneDigitMatch;
      });
    } else {
      const now = Date.now();
      if (forceRefresh || !peopleSnapshotCache.peopleList || now - peopleSnapshotCache.builtAt > SNAPSHOT_TTL_MS) {
        const allTouchpoints = await fetchFallbackTouchpoints();
        const aggregated = aggregateTouchpoints(allTouchpoints, suppressedSet);
        const sourceCounts = {};
        for (const p of aggregated) {
          for (const tag of p.sourceTags) {
            sourceCounts[tag] = (sourceCounts[tag] || 0) + 1;
          }
        }
        peopleSnapshotCache = {
          builtAt: Date.now(),
          peopleList: aggregated,
          sourceCounts,
        };
      } else {
        // Refresh suppression flags in memory without re-querying all tables
        for (const p of peopleSnapshotCache.peopleList) {
          p.isSuppressed = Boolean(p.primaryEmail && suppressedSet.has(p.primaryEmail));
        }
      }
      peopleList = [...peopleSnapshotCache.peopleList];
    }

    // Source filtering
    if (source && source !== 'all') {
      if (source === 'suppressed') {
        peopleList = peopleList.filter((p) => p.isSuppressed);
      } else if (source === 'multi') {
        peopleList = peopleList.filter((p) => p.activityCount > 1);
      } else {
        peopleList = peopleList.filter((p) => p.sourceTags.includes(source));
      }
    }

    // Sorting
    peopleList.sort((a, b) => {
      if (sort === 'first_seen') {
        return (new Date(a.firstSeenAt || 0).getTime() || 0) - (new Date(b.firstSeenAt || 0).getTime() || 0);
      }
      if (sort === 'most_active') {
        return b.activityCount - a.activityCount || (new Date(b.lastActivityAt || 0).getTime() - new Date(a.lastActivityAt || 0).getTime());
      }
      if (sort === 'name') {
        return a.primaryName.localeCompare(b.primaryName);
      }
      return (new Date(b.lastActivityAt || 0).getTime() || 0) - (new Date(a.lastActivityAt || 0).getTime() || 0);
    });

    const total = peopleList.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const clampedPage = Math.min(page, totalPages);
    const startIdx = (clampedPage - 1) * pageSize;
    const paginated = peopleList.slice(startIdx, startIdx + pageSize).map(({ _phoneDigits, ...rest }) => rest);

    return res.json({
      success: true,
      mode: search.length > 0 ? 'targeted_search_fallback' : 'cached_projection_fallback',
      data: paginated,
      pagination: {
        page: clampedPage,
        pageSize,
        total,
        totalPages,
        hasNext: clampedPage < totalPages,
        hasPrevious: clampedPage > 1,
      },
      stats: {
        totalMatchingPeople: total,
        suppressedCount: suppressedSet.size,
        recordsBySource: peopleSnapshotCache.sourceCounts || {},
      },
      sourceMeta: SOURCE_META,
    });
  } catch (err) {
    console.error('getPeopleDirectory error:', err);
    next(err);
  }
};

// ============================================================================
// 2. GET /api/admin/people/footprint — Full View Chronological Activity Timeline
// ============================================================================
export const getPersonFootprint = async (req, res, next) => {
  try {
    if (!supabase) {
      return res.status(503).json({ success: false, message: 'Database connection unavailable.' });
    }

    const rawPersonKey = String(req.query.personKey || '').trim();
    const rawEmail = String(req.query.email || (rawPersonKey.includes('@') ? rawPersonKey : '')).trim();
    const rawPhone = String(req.query.phone || (rawPersonKey.startsWith('phone:') ? rawPersonKey.slice(6) : '')).trim();

    const cleanEmail = normalizeEmail(rawEmail);
    const { last10: cleanPhone10, digits: cleanPhoneDigits } = normalizePhone(rawPhone);

    if (!cleanEmail && cleanPhoneDigits.length < 7) {
      return res.status(400).json({
        success: false,
        message: 'A valid email or phone number is required to inspect person activities.',
      });
    }

    const safeEmail = sanitizeExact(cleanEmail);
    const safePhone10 = sanitizePostgrestFilter(cleanPhone10);

    const buildFilter = (emailCols = [], phoneCols = []) => {
      const clauses = [];
      if (safeEmail) {
        for (const col of emailCols) clauses.push(`${col}.ilike.${safeEmail}`);
      }
      if (safePhone10 && safePhone10.length >= 7) {
        for (const col of phoneCols) clauses.push(`${col}.ilike.%${safePhone10}%`);
      }
      return clauses.join(',');
    };

    const queryMatching = (table, cols, emailCols, phoneCols, extra = null) => {
      const orStr = buildFilter(emailCols, phoneCols);
      if (!orStr) return Promise.resolve([]);
      let q = supabase.from(table).select(cols).or(orStr);
      if (extra) q = extra(q);
      return safeQuery(q);
    };

    // Execute targeted per-person queries across all tables in parallel
    const [
      subRows,
      talentRows,
      teamMemberRows,
      oppAppRows,
      contactRows,
      bookingRows,
      ticketRows,
      paymentRows,
      eventRows,
      staffTeamRows,
      userAccountRows,
      adminAccessRows,
      inboxRows,
      privateDocRows,
      suppressionRows,
      googleGroupExclRes,
      googleGroupMembersRes,
      invoiceClientsList,
    ] = await Promise.all([
      queryMatching('subscribers', 'id, email, status, subscribed_at, unsubscribed_at, created_at', ['email'], []),
      queryMatching(
        'talent_registrations',
        'id, registration_code, full_name, email, phone, country_code, state, city_district, primary_role, availability, status, is_archived, created_at',
        ['email'],
        ['phone']
      ),
      queryMatching(
        'talent_team_members',
        'id, vendor_registration_id, member_code, full_name, email, phone, state, city_district, status, source, created_at, deleted_at',
        ['email'],
        ['phone'],
        (q) => q.is('deleted_at', null)
      ),
      queryMatching(
        'opportunity_applications',
        'id, applicant_id, opportunity_id, opportunity_title, applicant_name, applicant_email, applicant_phone, referrer_name, referrer_email, referral_code, status, created_at',
        ['applicant_email', 'referrer_email'],
        ['applicant_phone']
      ),
      queryMatching(
        'contacts',
        'id, inquiry_code, name, email, phone, company, service, language, message, status, created_at',
        ['email'],
        ['phone']
      ),
      queryMatching(
        'call_bookings',
        'id, booking_id, full_name, email, phone, company_name, meeting_type, booking_date, start_time, status, created_at',
        ['email'],
        ['phone']
      ),
      queryMatching(
        'support_tickets',
        'id, ticket_id, user_name, user_email, category, subject, message, status, created_at',
        ['user_email'],
        []
      ),
      queryMatching(
        'support_payments',
        'id, order_id, amount, currency, customer_name, customer_email, customer_phone, payment_method, status, payment_time, created_at',
        ['customer_email'],
        ['customer_phone']
      ),
      queryMatching(
        'admin_events',
        'id, event_id, event_type, title, client_name, company_name, email, phone, event_date, start_time, status, created_at',
        ['email'],
        ['phone']
      ),
      queryMatching(
        'team',
        'id, employee_id, name, email, phone, designation, department, status, created_at',
        ['email'],
        ['phone']
      ),
      queryMatching(
        'user_accounts',
        'id, email, role, status, email_access, last_login, created_at',
        ['email'],
        []
      ),
      queryMatching(
        'authorized_admin_emails',
        'id, email, name, phone, role, department, status, created_at',
        ['email'],
        ['phone']
      ),
      queryMatching(
        'incoming_email_messages',
        'id, message_id, mailbox_email, sender_name, sender_email, recipient_email, subject, category, is_trashed, received_at, created_at',
        ['sender_email', 'recipient_email'],
        []
      ),
      queryMatching(
        'private_documents',
        'id, document_reference, title, document_type, company_name, contact_person, contact_email, contact_phone, signing_status, created_at',
        ['contact_email'],
        ['contact_phone']
      ),
      cleanEmail
        ? safeQuery(supabase.from('contact_suppressions').select('*').ilike('email', safeEmail))
        : Promise.resolve([]),
      cleanEmail && (process.env.GOOGLE_GROUP_APPS_SCRIPT_URL || googleAppsScriptService.isConfigured())
        ? withTimeout(googleAppsScriptService.getGoogleGroupExclusions(), 3000, null)
        : Promise.resolve(null),
      cleanEmail && (process.env.GOOGLE_GROUP_APPS_SCRIPT_URL || googleAppsScriptService.isConfigured())
        ? withTimeout(
            googleAppsScriptService.getGoogleGroupMembers(
              process.env.GOOGLE_GROUP_EMAIL || 'zenemoocommunity@googlegroups.com',
              false
            ),
            3000,
            null
          )
        : Promise.resolve(null),
      withTimeout(invoiceD1Service.getClients(), 2500, []),
    ]);

    const timeline = [];
    const namesSeen = new Set();
    const emailsSeen = new Set();
    const phonesSeen = new Set();

    const recordIdentity = (name, email, phone) => {
      if (!isPlaceholderName(name)) namesSeen.add(String(name).trim());
      const ce = normalizeEmail(email);
      if (ce) emailsSeen.add(ce);
      if (phone && String(phone).trim()) phonesSeen.add(String(phone).trim());
    };

    const pushActivity = (item) => {
      const meta = SOURCE_META[item.source] || {
        label: item.source,
        shortLabel: item.source,
        category: 'other',
        protected: false,
        removableActions: [],
      };
      timeline.push({
        uid: `${item.source}:${item.recordId}`,
        source: item.source,
        sourceLabel: meta.label,
        sourceShortLabel: meta.shortLabel,
        category: meta.category,
        protected: meta.protected,
        removableActions: meta.removableActions,
        recordId: String(item.recordId || ''),
        referenceCode: item.referenceCode || null,
        title: item.title,
        subtitle: item.subtitle || '',
        timestamp: item.timestamp || null,
        status: item.status || 'active',
        usedName: item.usedName || '',
        usedEmail: item.usedEmail || '',
        usedPhone: item.usedPhone || '',
        details: item.details || {},
      });
    };

    // 1. Newsletter Subscribers
    for (const r of subRows) {
      recordIdentity('', r.email, '');
      pushActivity({
        source: 'subscriber',
        recordId: r.id,
        title: 'Subscribed to Zenemoo Newsletter',
        subtitle: r.status === 'unsubscribed' ? 'Currently Unsubscribed' : 'Active Newsletter Dispatch Member',
        timestamp: r.subscribed_at || r.created_at,
        status: r.status || 'active',
        usedEmail: r.email,
        details: {
          subscribedAt: r.subscribed_at,
          unsubscribedAt: r.unsubscribed_at || null,
        },
      });
    }

    // 2. AI Data Network Registrations
    for (const r of talentRows) {
      recordIdentity(r.full_name, r.email, r.phone);
      pushActivity({
        source: 'talent_network',
        recordId: r.id,
        referenceCode: r.registration_code || null,
        title: 'Registered in AI Data Network',
        subtitle: `${r.primary_role || 'Participant'} • ${[r.city_district, r.state].filter(Boolean).join(', ')}`,
        timestamp: r.created_at,
        status: r.is_archived ? 'archived' : r.status || 'pending',
        usedName: r.full_name,
        usedEmail: r.email,
        usedPhone: r.phone ? `${r.country_code || ''} ${r.phone}`.trim() : '',
        details: {
          registrationCode: r.registration_code,
          primaryRole: r.primary_role,
          availability: r.availability,
          location: [r.city_district, r.state].filter(Boolean).join(', '),
          isArchived: Boolean(r.is_archived),
        },
      });
    }

    // 3. Vendor / Agency Talent Team Members
    for (const r of teamMemberRows) {
      recordIdentity(r.full_name, r.email, r.phone);
      pushActivity({
        source: 'talent_team',
        recordId: r.id,
        referenceCode: r.member_code || null,
        title: 'Added to Agency / Vendor Talent Team',
        subtitle: `${r.source === 'share_link' ? 'Joined via Team Invite Link' : 'Added by Vendor'} • ${[r.city_district, r.state].filter(Boolean).join(', ')}`,
        timestamp: r.created_at,
        status: r.status || 'active',
        usedName: r.full_name,
        usedEmail: r.email,
        usedPhone: r.phone,
        details: {
          memberCode: r.member_code,
          vendorRegistrationId: r.vendor_registration_id,
          source: r.source,
        },
      });
    }

    // 4. Program Opportunity Applications (as Applicant AND/OR Referrer)
    for (const r of oppAppRows) {
      const matchedAsApplicant =
        (cleanEmail && normalizeEmail(r.applicant_email) === cleanEmail) ||
        (cleanPhone10 && normalizePhone(r.applicant_phone).last10 === cleanPhone10);

      if (matchedAsApplicant) {
        recordIdentity(r.applicant_name, r.applicant_email, r.applicant_phone);
        pushActivity({
          source: 'applicant',
          recordId: r.id,
          referenceCode: r.applicant_id || null,
          title: `Applied for ${r.opportunity_title || 'Program Opportunity'}`,
          subtitle: `Application ID: ${r.applicant_id || r.opportunity_id}${r.referral_code ? ` • Referral: ${r.referral_code}` : ''}`,
          timestamp: r.created_at,
          status: r.status || 'pending',
          usedName: r.applicant_name,
          usedEmail: r.applicant_email,
          usedPhone: r.applicant_phone,
          details: {
            opportunityId: r.opportunity_id,
            opportunityTitle: r.opportunity_title,
            referralCode: r.referral_code || null,
          },
        });
      }

      if (cleanEmail && normalizeEmail(r.referrer_email) === cleanEmail) {
        recordIdentity(r.referrer_name, r.referrer_email, '');
        pushActivity({
          source: 'referrer',
          recordId: r.id,
          referenceCode: r.referral_code || r.applicant_id || null,
          title: `Referred Applicant to ${r.opportunity_title || 'Program Opportunity'}`,
          subtitle: `Referred: ${r.applicant_name || r.applicant_email} (${r.applicant_id || 'Application'})`,
          timestamp: r.created_at,
          status: r.status || 'recorded',
          usedName: r.referrer_name || '',
          usedEmail: r.referrer_email,
          details: {
            referredApplicantName: r.applicant_name,
            referredApplicantEmail: r.applicant_email,
            referralCode: r.referral_code || null,
          },
        });
      }
    }

    // 5. Contact Inquiries
    for (const r of contactRows) {
      recordIdentity(r.name, r.email, r.phone);
      pushActivity({
        source: 'inquiry',
        recordId: r.id,
        referenceCode: r.inquiry_code || null,
        title: `Submitted Contact Inquiry${r.service ? ` (${r.service})` : ''}`,
        subtitle: r.message ? String(r.message).slice(0, 140) : r.company || 'General Inquiry',
        timestamp: r.created_at,
        status: r.status || 'unread',
        usedName: r.name,
        usedEmail: r.email,
        usedPhone: r.phone,
        details: {
          company: r.company || null,
          service: r.service || null,
          language: r.language || null,
          message: r.message || '',
        },
      });
    }

    // 6. Call Bookings
    for (const r of bookingRows) {
      recordIdentity(r.full_name, r.email, r.phone);
      pushActivity({
        source: 'call_booking',
        recordId: r.id,
        referenceCode: r.booking_id || null,
        title: `Booked ${r.meeting_type || '30 Minute Call'}`,
        subtitle: `Company: ${r.company_name || 'N/A'} • Slot: ${r.booking_date || ''}`,
        timestamp: r.created_at || r.start_time,
        status: r.status || 'confirmed',
        usedName: r.full_name,
        usedEmail: r.email,
        usedPhone: r.phone,
        details: {
          bookingId: r.booking_id,
          bookingDate: r.booking_date,
          startTime: r.start_time,
          companyName: r.company_name,
        },
      });
    }

    // 7. Support Tickets
    for (const r of ticketRows) {
      recordIdentity(r.user_name, r.user_email, '');
      pushActivity({
        source: 'support_ticket',
        recordId: r.id,
        referenceCode: r.ticket_id || null,
        title: `Opened Support Ticket: ${r.subject || r.category || 'Support Request'}`,
        subtitle: `Category: ${r.category || 'General'}`,
        timestamp: r.created_at,
        status: r.status || 'Open',
        usedName: r.user_name,
        usedEmail: r.user_email,
        details: {
          ticketId: r.ticket_id,
          category: r.category,
          subject: r.subject,
        },
      });
    }

    // 8. Support Payments (Protected)
    for (const r of paymentRows) {
      recordIdentity(r.customer_name, r.customer_email, r.customer_phone);
      pushActivity({
        source: 'payment',
        recordId: r.id,
        referenceCode: r.order_id || null,
        title: `Payment / Contribution (${r.currency || 'INR'} ${r.amount})`,
        subtitle: `Order ID: ${r.order_id} • Method: ${r.payment_method || 'Cashfree'}`,
        timestamp: r.payment_time || r.created_at,
        status: r.status || 'PENDING',
        usedName: r.customer_name,
        usedEmail: r.customer_email,
        usedPhone: r.customer_phone,
        details: {
          amount: r.amount,
          currency: r.currency,
          orderId: r.order_id,
        },
      });
    }

    // 9. Admin Events / Client Meetings
    for (const r of eventRows) {
      recordIdentity(r.client_name, r.email, r.phone);
      pushActivity({
        source: 'admin_event',
        recordId: r.id,
        referenceCode: r.event_id || null,
        title: `${r.event_type === 'client_meeting' ? 'Client Meeting' : 'Event'}: ${r.title}`,
        subtitle: `Date: ${r.event_date || ''} • ${r.company_name || 'Zenemoo Schedule'}`,
        timestamp: r.created_at || r.start_time,
        status: r.status || 'scheduled',
        usedName: r.client_name,
        usedEmail: r.email,
        usedPhone: r.phone,
        details: {
          eventId: r.event_id,
          eventDate: r.event_date,
          startTime: r.start_time,
        },
      });
    }

    // 10. Internal Team Roster (Protected)
    for (const r of staffTeamRows) {
      recordIdentity(r.name, r.email, r.phone);
      pushActivity({
        source: 'team',
        recordId: r.id,
        referenceCode: r.employee_id || null,
        title: `Internal Team Member (${r.designation || 'Staff'})`,
        subtitle: `Department: ${r.department || 'Zenemoo'}`,
        timestamp: r.created_at,
        status: r.status || 'active',
        usedName: r.name,
        usedEmail: r.email,
        usedPhone: r.phone,
      });
    }

    // 11. User Accounts & Authorized Admin Access (Protected)
    for (const r of userAccountRows) {
      recordIdentity('', r.email, '');
      pushActivity({
        source: 'user_account',
        recordId: r.id,
        title: `Portal RBAC Login Account (${r.role})`,
        subtitle: `Last login: ${r.last_login ? new Date(r.last_login).toLocaleString() : 'Never'}`,
        timestamp: r.created_at,
        status: r.status || 'active',
        usedEmail: r.email,
      });
    }

    for (const r of adminAccessRows) {
      recordIdentity(r.name, r.email, r.phone);
      pushActivity({
        source: 'admin_access',
        recordId: r.id,
        title: `Authorized Admin Whitelist (${r.role || 'Administrator'})`,
        subtitle: r.department ? `Department: ${r.department}` : 'Admin Portal Access',
        timestamp: r.created_at,
        status: r.status || 'active',
        usedName: r.name,
        usedEmail: r.email,
        usedPhone: r.phone,
      });
    }

    // 12. Incoming Email Messages
    for (const r of inboxRows) {
      if (r.is_trashed) continue;
      recordIdentity(r.sender_name, r.sender_email, '');
      pushActivity({
        source: 'email_inbox',
        recordId: r.id,
        referenceCode: r.mailbox_email || null,
        title: `Email Received: ${r.subject || '(No Subject)'}`,
        subtitle: `From: ${r.sender_email} -> To: ${r.recipient_email || r.mailbox_email || 'Zenemoo'}`,
        timestamp: r.received_at || r.created_at,
        status: r.category || 'inbox',
        usedName: r.sender_name,
        usedEmail: r.sender_email,
      });
    }

    // 13. Private Vault Documents (Protected)
    for (const r of privateDocRows) {
      recordIdentity(r.contact_person, r.contact_email, r.contact_phone);
      pushActivity({
        source: 'private_doc',
        recordId: r.id,
        referenceCode: r.document_reference || null,
        title: `Vault Document: ${r.title}`,
        subtitle: `${String(r.document_type || '').toUpperCase()} • ${r.company_name}`,
        timestamp: r.created_at,
        status: r.signing_status || 'confidential',
        usedName: r.contact_person,
        usedEmail: r.contact_email,
        usedPhone: r.contact_phone,
      });
    }

    // 14. Invoice Clients (Cloudflare D1 - Protected)
    if (Array.isArray(invoiceClientsList)) {
      for (const c of invoiceClientsList) {
        const emMatch = cleanEmail && normalizeEmail(c.billing_email) === cleanEmail;
        const phMatch = cleanPhone10 && normalizePhone(c.phone).last10 === cleanPhone10;
        if (emMatch || phMatch) {
          recordIdentity(c.contact_person || c.company_name, c.billing_email, c.phone);
          pushActivity({
            source: 'invoice_client',
            recordId: c.id,
            title: `Invoice Billing Client: ${c.company_name}`,
            subtitle: c.contact_person ? `Contact: ${c.contact_person}` : 'Cloudflare D1 Billing Record',
            timestamp: c.created_at || null,
            status: 'active',
            usedName: c.contact_person || c.company_name,
            usedEmail: c.billing_email,
            usedPhone: c.phone,
          });
        }
      }
    }

    // 15. Google Group Live Membership / Exclusion Check
    let googleGroupStatus = {
      configured: Boolean(process.env.GOOGLE_GROUP_APPS_SCRIPT_URL || googleAppsScriptService.isConfigured()),
      isMember: false,
      isExcluded: false,
      excludedAt: null,
      joinedAt: null,
      groupEmail: process.env.GOOGLE_GROUP_EMAIL || 'zenemoocommunity@googlegroups.com',
    };

    if (cleanEmail) {
      const exclusions = Array.isArray(googleGroupExclRes?.exclusions) ? googleGroupExclRes.exclusions : [];
      const foundExcl = exclusions.find(
        (ex) => normalizeEmail(typeof ex === 'string' ? ex : ex?.email) === cleanEmail
      );
      if (foundExcl) {
        googleGroupStatus.isExcluded = true;
        googleGroupStatus.excludedAt = typeof foundExcl === 'object' ? foundExcl.excludedAt || null : null;
      }

      const members = Array.isArray(googleGroupMembersRes?.members) ? googleGroupMembersRes.members : [];
      const foundMember = members.find(
        (m) => normalizeEmail(typeof m === 'string' ? m : m?.email) === cleanEmail
      );
      if (foundMember) {
        googleGroupStatus.isMember = true;
        googleGroupStatus.joinedAt = foundMember.joinedAt || foundMember.createdTime || null;
        pushActivity({
          source: 'google_group',
          recordId: cleanEmail,
          title: `Google Group Member (${googleGroupStatus.groupEmail})`,
          subtitle: `Role: ${foundMember.role || 'MEMBER'} • Delivery: ${foundMember.deliverySettings || 'ALL_MAIL'}`,
          timestamp: googleGroupStatus.joinedAt || null,
          status: foundMember.status || 'ACTIVE',
          usedEmail: cleanEmail,
        });
      }
    }

    // Sort Timeline Chronologically: 1st -> 2nd -> 3rd (oldest known timestamp first; null timestamps last)
    timeline.sort((a, b) => {
      const ta = a.timestamp ? new Date(a.timestamp).getTime() : Number.MAX_SAFE_INTEGER;
      const tb = b.timestamp ? new Date(b.timestamp).getTime() : Number.MAX_SAFE_INTEGER;
      return ta - tb;
    });

    const numberedTimeline = timeline.map((item, idx) => ({
      stepNumber: idx + 1,
      ...item,
    }));

    const suppression = suppressionRows[0] || null;
    const validTimestamps = numberedTimeline
      .map((i) => (i.timestamp ? new Date(i.timestamp).getTime() : 0))
      .filter((t) => Number.isFinite(t) && t > 0);

    return res.json({
      success: true,
      person: {
        personKey: cleanEmail || `phone:${cleanPhone10}`,
        primaryName: Array.from(namesSeen)[0] || cleanEmail || rawPhone || 'Unknown Contact',
        allNames: Array.from(namesSeen),
        primaryEmail: cleanEmail || Array.from(emailsSeen)[0] || '',
        allEmails: Array.from(emailsSeen),
        primaryPhone: Array.from(phonesSeen)[0] || rawPhone || '',
        allPhones: Array.from(phonesSeen),
        firstSeenAt: validTimestamps.length > 0 ? new Date(Math.min(...validTimestamps)).toISOString() : null,
        lastActivityAt: validTimestamps.length > 0 ? new Date(Math.max(...validTimestamps)).toISOString() : null,
        totalActivities: numberedTimeline.length,
        removableCount: numberedTimeline.filter((t) => !t.protected).length,
        protectedCount: numberedTimeline.filter((t) => t.protected).length,
        isSuppressed: Boolean(suppression),
        suppression,
        googleGroupStatus,
      },
      timeline: numberedTimeline,
    });
  } catch (err) {
    console.error('getPersonFootprint error:', err);
    next(err);
  }
};

// ============================================================================
// Helper: Remove or Anonymize a single source record safely
// ============================================================================
const removeSingleSourceRecord = async ({ source, recordId, email, action }) => {
  const cleanEmail = normalizeEmail(email);

  switch (source) {
    case 'subscriber': {
      if (action === 'unsubscribe') {
        const nowIso = new Date().toISOString();
        const q = recordId
          ? supabase.from('subscribers').update({ status: 'unsubscribed', unsubscribed_at: nowIso }).eq('id', recordId)
          : supabase.from('subscribers').update({ status: 'unsubscribed', unsubscribed_at: nowIso }).ilike('email', cleanEmail);
        const { error } = await q;
        if (error) throw new Error(error.message);
        return 'Unsubscribed from Newsletter';
      }
      const q = recordId
        ? supabase.from('subscribers').delete().eq('id', recordId)
        : supabase.from('subscribers').delete().ilike('email', cleanEmail);
      const { error } = await q;
      if (error) throw new Error(error.message);
      return 'Deleted from Newsletter Subscribers';
    }

    case 'google_group': {
      if (!cleanEmail) return 'Skipped Google Group (no email)';
      const groupEmail = process.env.GOOGLE_GROUP_EMAIL || 'zenemoocommunity@googlegroups.com';
      const gasRes = await withTimeout(googleAppsScriptService.removeGoogleGroupMember(groupEmail, cleanEmail), 8000, null);
      if (gasRes && gasRes.success === false) {
        throw new Error(gasRes.message || 'Google Apps Script rejected member removal');
      }
      return 'Removed & Excluded from Google Group';
    }

    case 'talent_network': {
      if (action === 'archive') {
        const q = recordId
          ? supabase.from('talent_registrations').update({ is_archived: true, status: 'archived', updated_at: new Date().toISOString() }).eq('id', recordId)
          : supabase.from('talent_registrations').update({ is_archived: true, status: 'archived', updated_at: new Date().toISOString() }).ilike('email', cleanEmail);
        const { error } = await q;
        if (error) throw new Error(error.message);
        return 'Archived from AI Data Network';
      }
      // Hard delete child rows + parent row cleanly
      let targetIds = [];
      if (recordId) {
        targetIds = [recordId];
      } else if (cleanEmail) {
        const rows = await safeQuery(supabase.from('talent_registrations').select('id').ilike('email', cleanEmail));
        targetIds = rows.map((r) => r.id);
      }
      for (const tid of targetIds) {
        await supabase.from('talent_languages').delete().eq('registration_id', tid);
        await supabase.from('talent_experiences').delete().eq('registration_id', tid);
        await supabase.from('talent_admin_notes').delete().eq('registration_id', tid);
        const { error } = await supabase.from('talent_registrations').delete().eq('id', tid);
        if (error) throw new Error(error.message);
      }
      return 'Deleted from AI Data Network';
    }

    case 'talent_team': {
      const q = recordId
        ? supabase.from('talent_team_members').delete().eq('id', recordId)
        : supabase.from('talent_team_members').delete().ilike('email', cleanEmail);
      const { error } = await q;
      if (error) throw new Error(error.message);
      return 'Removed from Agency Talent Team';
    }

    case 'applicant': {
      if (action === 'anonymize') {
        const payload = {
          applicant_name: 'Removed User',
          applicant_email: 'removed@redacted.invalid',
          applicant_phone: '0000000000',
          updated_at: new Date().toISOString(),
        };
        const q = recordId
          ? supabase.from('opportunity_applications').update(payload).eq('id', recordId)
          : supabase.from('opportunity_applications').update(payload).ilike('applicant_email', cleanEmail);
        const { error } = await q;
        if (error) throw new Error(error.message);
        return 'Anonymized in Program Applications';
      }
      const q = recordId
        ? supabase.from('opportunity_applications').delete().eq('id', recordId)
        : supabase.from('opportunity_applications').delete().ilike('applicant_email', cleanEmail);
      const { error } = await q;
      if (error) throw new Error(error.message);
      return 'Deleted from Program Applications';
    }

    case 'referrer': {
      const payload = { referrer_email: null, referrer_name: null, updated_at: new Date().toISOString() };
      const q = recordId
        ? supabase.from('opportunity_applications').update(payload).eq('id', recordId)
        : supabase.from('opportunity_applications').update(payload).ilike('referrer_email', cleanEmail);
      const { error } = await q;
      if (error) throw new Error(error.message);
      return 'Cleared referrer info from Application';
    }

    case 'inquiry': {
      const q = recordId
        ? supabase.from('contacts').delete().eq('id', recordId)
        : supabase.from('contacts').delete().ilike('email', cleanEmail);
      const { error } = await q;
      if (error) throw new Error(error.message);
      return 'Deleted from Contact Inquiries';
    }

    case 'call_booking': {
      if (action === 'anonymize') {
        const payload = {
          full_name: 'Removed User',
          email: 'removed@redacted.invalid',
          phone: '0000000000',
          updated_at: new Date().toISOString(),
        };
        const q = recordId
          ? supabase.from('call_bookings').update(payload).eq('id', recordId)
          : supabase.from('call_bookings').update(payload).ilike('email', cleanEmail);
        const { error } = await q;
        if (error) throw new Error(error.message);
        return 'Anonymized in Call Bookings';
      }
      const q = recordId
        ? supabase.from('call_bookings').delete().eq('id', recordId)
        : supabase.from('call_bookings').delete().ilike('email', cleanEmail);
      const { error } = await q;
      if (error) throw new Error(error.message);
      return 'Deleted from Call Bookings';
    }

    case 'support_ticket': {
      if (action === 'anonymize') {
        const payload = {
          user_name: 'Removed User',
          user_email: 'removed@redacted.invalid',
          updated_at: new Date().toISOString(),
        };
        const q = recordId
          ? supabase.from('support_tickets').update(payload).eq('id', recordId)
          : supabase.from('support_tickets').update(payload).ilike('user_email', cleanEmail);
        const { error } = await q;
        if (error) throw new Error(error.message);
        return 'Anonymized in Support Tickets';
      }
      const q = recordId
        ? supabase.from('support_tickets').delete().eq('id', recordId)
        : supabase.from('support_tickets').delete().ilike('user_email', cleanEmail);
      const { error } = await q;
      if (error) throw new Error(error.message);
      return 'Deleted from Support Tickets';
    }

    case 'admin_event': {
      const payload = {
        email: null,
        phone: null,
        client_name: 'Removed Contact',
        updated_at: new Date().toISOString(),
      };
      const q = recordId
        ? supabase.from('admin_events').update(payload).eq('id', recordId)
        : supabase.from('admin_events').update(payload).ilike('email', cleanEmail);
      const { error } = await q;
      if (error) throw new Error(error.message);
      return 'Cleared contact details from Scheduled Event';
    }

    case 'email_inbox': {
      const q = recordId
        ? supabase.from('incoming_email_messages').update({ is_trashed: true }).eq('id', recordId)
        : supabase.from('incoming_email_messages').update({ is_trashed: true }).ilike('sender_email', cleanEmail);
      const { error } = await q;
      if (error) throw new Error(error.message);
      return 'Moved Email Thread to Trash';
    }

    default:
      throw new Error(`Source "${source}" is protected or does not support removal here.`);
  }
};

// ============================================================================
// 3. POST /api/admin/people/remove — Remove Single Record or Bulk Remove Safe Sources
// ============================================================================
export const removePersonData = async (req, res, next) => {
  try {
    if (!supabase) {
      return res.status(503).json({ success: false, message: 'Database connection unavailable.' });
    }

    const {
      mode = 'single',
      source,
      recordId,
      email = '',
      phone = '',
      fullName = '',
      action = 'delete',
      items = [], // Optional array of { source, recordId, email, action }
      excludeGoogleGroup = true,
      addSuppression = false,
      reason = 'Removed on request via Admin People Directory',
    } = req.body || {};

    const cleanEmail = normalizeEmail(email);
    const results = [];
    const errors = [];

    if (mode === 'single') {
      if (!source || (!recordId && !cleanEmail)) {
        return res.status(400).json({
          success: false,
          message: 'Source and recordId (or email) are required for single removal.',
        });
      }
      if (SOURCE_META[source]?.protected) {
        return res.status(403).json({
          success: false,
          message: `${SOURCE_META[source].label} records are protected (financial/staff/legal) and cannot be wiped from People Directory.`,
        });
      }

      const msg = await removeSingleSourceRecord({ source, recordId, email: cleanEmail, action });
      results.push({ source, recordId, message: msg });
    } else {
      // Bulk removal mode
      const targets =
        Array.isArray(items) && items.length > 0
          ? items.filter((i) => i?.source && !SOURCE_META[i.source]?.protected && BULK_REMOVABLE_SOURCES.includes(i.source))
          : [];

      if (targets.length === 0 && !cleanEmail) {
        return res.status(400).json({
          success: false,
          message: 'No removable items or email selected.',
        });
      }

      for (const item of targets) {
        try {
          const itemAction =
            item.action ||
            (item.source === 'subscriber'
              ? 'unsubscribe'
              : item.source === 'applicant' || item.source === 'call_booking' || item.source === 'support_ticket'
              ? action === 'anonymize'
                ? 'anonymize'
                : 'delete'
              : 'delete');
          const msg = await removeSingleSourceRecord({
            source: item.source,
            recordId: item.recordId,
            email: item.email || cleanEmail,
            action: itemAction,
          });
          results.push({ source: item.source, recordId: item.recordId, message: msg });
        } catch (err) {
          errors.push({ source: item.source, recordId: item.recordId, error: err.message });
        }
      }

      // Always exclude from Google Group if requested and email exists (even if not currently listed)
      if (
        excludeGoogleGroup &&
        cleanEmail &&
        !targets.some((t) => t.source === 'google_group') &&
        (process.env.GOOGLE_GROUP_APPS_SCRIPT_URL || googleAppsScriptService.isConfigured())
      ) {
        try {
          const gMsg = await removeSingleSourceRecord({ source: 'google_group', email: cleanEmail });
          results.push({ source: 'google_group', message: gMsg });
        } catch (gErr) {
          errors.push({ source: 'google_group', error: gErr.message });
        }
      }
    }

    // Optional: Record into contact_suppressions ("Do Not Contact" Registry)
    let suppressionRecorded = false;
    if (addSuppression && cleanEmail) {
      try {
        const removedSourceTags = Array.from(new Set(results.map((r) => r.source)));
        const { error: suppErr } = await supabase.from('contact_suppressions').upsert(
          [
            {
              email: cleanEmail,
              phone: phone ? String(phone).trim() : null,
              full_name: fullName ? String(fullName).trim() : null,
              reason: String(reason).slice(0, 300),
              removed_sources: removedSourceTags,
              suppressed_by: req.user?.email || 'admin',
              updated_at: new Date().toISOString(),
            },
          ],
          { onConflict: 'email' }
        );
        if (!suppErr) suppressionRecorded = true;
      } catch (_) {
        // Table may not exist yet before migration runs
      }
    }

    invalidatePeopleDirectoryCache();

    await writeAuditLog(req, 'PEOPLE_DIRECTORY_DATA_REMOVAL', cleanEmail || phone, {
      mode,
      action,
      removedCount: results.length,
      removedSources: results.map((r) => r.source),
      suppressionRecorded,
      errors,
    });

    return res.json({
      success: errors.length === 0 || results.length > 0,
      message:
        results.length > 0
          ? `Completed ${results.length} removal action(s)${errors.length > 0 ? ` (${errors.length} warning)` : ''}.`
          : errors[0]?.error || 'No changes applied.',
      results,
      errors,
      suppressionRecorded,
    });
  } catch (err) {
    console.error('removePersonData error:', err);
    next(err);
  }
};

// ============================================================================
// 4. POST / DELETE /api/admin/people/suppression — Toggle Do-Not-Contact Status
// ============================================================================
export const upsertPersonSuppression = async (req, res, next) => {
  try {
    if (!supabase) {
      return res.status(503).json({ success: false, message: 'Database connection unavailable.' });
    }
    const cleanEmail = normalizeEmail(req.body?.email);
    if (!cleanEmail) {
      return res.status(400).json({ success: false, message: 'A valid email is required for suppression.' });
    }

    const { error } = await supabase.from('contact_suppressions').upsert(
      [
        {
          email: cleanEmail,
          phone: req.body?.phone ? String(req.body.phone).trim() : null,
          full_name: req.body?.fullName ? String(req.body.fullName).trim() : null,
          reason: String(req.body?.reason || 'Marked Do-Not-Contact via Admin People Directory').slice(0, 300),
          suppressed_by: req.user?.email || 'admin',
          updated_at: new Date().toISOString(),
        },
      ],
      { onConflict: 'email' }
    );

    if (error) {
      return res.status(500).json({
        success: false,
        message: `Suppression failed (ensure 20261211_people_directory.sql migration is applied): ${error.message}`,
      });
    }

    invalidatePeopleDirectoryCache();
    await writeAuditLog(req, 'PEOPLE_DIRECTORY_SUPPRESSED', cleanEmail, { reason: req.body?.reason });

    return res.json({
      success: true,
      message: `${cleanEmail} marked as Do-Not-Contact / Suppressed.`,
    });
  } catch (err) {
    next(err);
  }
};

export const removePersonSuppression = async (req, res, next) => {
  try {
    if (!supabase) {
      return res.status(503).json({ success: false, message: 'Database connection unavailable.' });
    }
    const cleanEmail = normalizeEmail(req.params.email || req.query.email || req.body?.email);
    if (!cleanEmail) {
      return res.status(400).json({ success: false, message: 'Valid email is required.' });
    }

    const { error } = await supabase
      .from('contact_suppressions')
      .delete()
      .ilike('email', sanitizeExact(cleanEmail));

    if (error) {
      return res.status(500).json({ success: false, message: error.message });
    }

    invalidatePeopleDirectoryCache();
    await writeAuditLog(req, 'PEOPLE_DIRECTORY_UNSUPPRESSED', cleanEmail);

    return res.json({
      success: true,
      message: `Removed Do-Not-Contact flag for ${cleanEmail}.`,
    });
  } catch (err) {
    next(err);
  }
};
