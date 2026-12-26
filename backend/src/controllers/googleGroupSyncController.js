import { supabase } from '../config/supabase.js';
import { queryAllBatched } from '../services/supabaseService.js';
import { googleAppsScriptService } from '../services/googleAppsScriptService.js';

// Short-lived in-memory cache (2 min) for aggregated eligible community emails (low egress on Free Tier)
let eligibleEmailsCache = {
  fetchedAt: 0,
  result: null,
};
const ELIGIBLE_EMAILS_CACHE_TTL_MS = 2 * 60 * 1000;

export const invalidateEligibleCommunityEmailsCache = () => {
  eligibleEmailsCache = { fetchedAt: 0, result: null };
};

/**
 * Standard RFC-compliant email validation regex
 */
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Normalizes, sanitizes, and validates an email string
 * @param {string|null|undefined} rawEmail
 * @returns {string|null} normalized email or null if invalid
 */
export const normalizeAndValidateEmail = (rawEmail) => {
  if (!rawEmail || typeof rawEmail !== 'string') return null;

  // 1. Trim whitespace and convert to lowercase
  let clean = rawEmail.trim().toLowerCase();

  // 2. Strip enclosing quotes, angle brackets, parentheses, square brackets or trailing punctuation
  clean = clean.replace(/^["'<(\[]+|["'>)\],.]+$/g, '').trim();

  // 3. Minimum length check & RFC Regex validation
  if (!clean || clean.length < 5 || clean.length > 254) return null;
  if (!EMAIL_REGEX.test(clean)) return null;

  // 4. Reject obvious test/placeholder domains
  const parts = clean.split('@');
  if (parts.length !== 2) return null;
  const domain = parts[1];
  if (['example.com', 'test.com', 'localhost', 'invalid'].includes(domain)) {
    return null;
  }

  return clean;
};

/**
 * Safely adds an email value into the accumulator Set
 */
const addEmailToSet = (emailSet, emailValue, sourceName, breakdownCounts) => {
  const normalized = normalizeAndValidateEmail(emailValue);
  if (normalized) {
    const beforeSize = emailSet.size;
    emailSet.add(normalized);
    if (breakdownCounts && breakdownCounts[sourceName] !== undefined) {
      breakdownCounts[sourceName].totalProcessed++;
      if (emailSet.size > beforeSize) {
        breakdownCounts[sourceName].uniqueAdded++;
      }
    }
  }
};

/**
 * Core query engine: Aggregates eligible community emails with explicit column selection only.
 * Guaranteed zero SELECT-ALL full-table wildcards.
 * Restricts eligibility strictly to:
 * 1. subscribers (email)
 * 2. talent_registrations (email)
 * 3. opportunity_applications (applicant_email, referrer_email)
 */
export const fetchEligibleEmailsFromSupabase = async (forceRefresh = false) => {
  const now = Date.now();
  if (!forceRefresh && eligibleEmailsCache.result && now - eligibleEmailsCache.fetchedAt < ELIGIBLE_EMAILS_CACHE_TTL_MS) {
    return eligibleEmailsCache.result;
  }

  const emailSet = new Set();
  const emailSourcesMap = new Map(); // normalized email -> Set<string>
  const sourceBreakdown = {
    subscribers: { totalProcessed: 0, uniqueAdded: 0 },
    talent_registrations: { totalProcessed: 0, uniqueAdded: 0 },
    opportunity_applications: { totalProcessed: 0, uniqueAdded: 0 },
  };

  if (!supabase) {
    return { emailSet, emailSourcesMap, sourceBreakdown, error: 'Supabase client not initialized' };
  }

  const [
    subscribersRes,
    talentRes,
    applicationsRes,
  ] = await Promise.allSettled([
    queryAllBatched((from, to) =>
      supabase.from('subscribers').select('email').neq('status', 'unsubscribed').range(from, to)
    ),
    queryAllBatched((from, to) =>
      supabase
        .from('talent_registrations')
        .select('email')
        .eq('is_archived', false)
        .neq('status', 'banned')
        .neq('status', 'rejected')
        .range(from, to)
    ),
    queryAllBatched((from, to) =>
      supabase
        .from('opportunity_applications')
        .select('applicant_email, referrer_email, referrer_name, referred_by_id, referral_code')
        .neq('status', 'rejected')
        .range(from, to)
    ),
  ]);

  const addEmailWithSource = (emailValue, sourceKey, detailedLabel, meta = {}) => {
    const normalized = normalizeAndValidateEmail(emailValue);
    if (normalized) {
      const beforeSize = emailSet.size;
      emailSet.add(normalized);
      if (sourceBreakdown[sourceKey]) {
        sourceBreakdown[sourceKey].totalProcessed++;
        if (emailSet.size > beforeSize) {
          sourceBreakdown[sourceKey].uniqueAdded++;
        }
      }
      if (!emailSourcesMap.has(normalized)) {
        emailSourcesMap.set(normalized, {
          labels: new Set(),
          types: new Set(),
          vendors: new Set(),
        });
      }
      const item = emailSourcesMap.get(normalized);
      if (detailedLabel) item.labels.add(detailedLabel);
      if (meta.type) item.types.add(meta.type);
      if (meta.vendor) item.vendors.add(meta.vendor);
    }
  };

  if (subscribersRes.status === 'fulfilled' && Array.isArray(subscribersRes.value)) {
    for (const row of subscribersRes.value) {
      addEmailWithSource(row.email, 'subscribers', 'Subscribers', { type: 'subscriber' });
    }
  }
  if (talentRes.status === 'fulfilled' && Array.isArray(talentRes.value)) {
    for (const row of talentRes.value) {
      addEmailWithSource(row.email, 'talent_registrations', 'Talent Network', { type: 'talent' });
    }
  }
  if (applicationsRes.status === 'fulfilled' && Array.isArray(applicationsRes.value)) {
    for (const row of applicationsRes.value) {
      const refName = (row.referrer_name || '').trim();
      const isVendor = Boolean(
        (refName && refName.toLowerCase() !== 'direct' && refName.toLowerCase() !== 'none') ||
        (row.referred_by_id && row.referred_by_id !== 'direct') ||
        (row.referral_code && !row.referral_code.toUpperCase().includes('DIRECT'))
      );
      const cleanVendorName = isVendor ? (refName || row.referral_code || 'Vendor Partner') : null;

      if (row.applicant_email) {
        if (isVendor) {
          addEmailWithSource(
            row.applicant_email,
            'opportunity_applications',
            `Vendor: ${cleanVendorName}`,
            { type: 'vendor', vendor: cleanVendorName }
          );
        } else {
          addEmailWithSource(
            row.applicant_email,
            'opportunity_applications',
            'Direct Applicant',
            { type: 'direct' }
          );
        }
      }
      if (row.referrer_email) {
        addEmailWithSource(
          row.referrer_email,
          'opportunity_applications',
          `Referrer: ${cleanVendorName || 'Partner'}`,
          { type: 'vendor', vendor: cleanVendorName || 'Referrer' }
        );
      }
    }
  }

  const resolved = { emailSet, emailSourcesMap, sourceBreakdown };
  eligibleEmailsCache = { fetchedAt: Date.now(), result: resolved };
  return resolved;
};


/**
 * GET /api/admin/google-group/eligible-emails
 * Simple payload for Google Apps Script pull integration
 */
export const getEligibleCommunityEmails = async (req, res, next) => {
  try {
    const targetGroupEmail = process.env.GOOGLE_GROUP_EMAIL || 'zenemoocommunity@googlegroups.com';
    const { emailSet, sourceBreakdown, error } = await fetchEligibleEmailsFromSupabase();

    if (error) {
      return res.status(503).json({ success: false, message: error });
    }

    const sortedEmails = Array.from(emailSet).sort();

    return res.status(200).json({
      success: true,
      groupEmail: targetGroupEmail,
      totalUnique: sortedEmails.length,
      emails: sortedEmails,
      breakdown: req.query.debug === 'true' ? sourceBreakdown : undefined,
    });
  } catch (err) {
    console.error('getEligibleCommunityEmails error:', err);
    next(err);
  }
};

// In-memory cache for last-known valid Google Group members (Preserves state during read quota limits)
let lastKnownState = {
  members: [],
  memberCount: 148, // Known production base count
  lastFetchedAt: null,
  quotaExceeded: false,
};

/**
 * GET /api/admin/google-group/overview
 * Comprehensive dashboard metrics endpoint for Admin Panel
 */
export const getGoogleGroupOverview = async (req, res, next) => {
  try {
    const targetGroupEmail = process.env.GOOGLE_GROUP_EMAIL || 'zenemoocommunity@googlegroups.com';
    const forceRefresh = req.query.forceRefresh === 'true' || req.query.refresh === 'true';

    // 1. Fetch Supabase eligible emails in parallel with Google Group live members and persistent exclusions
    const [supabaseResult, appsScriptMembersResult, appsScriptExclusionsResult] = await Promise.all([
      fetchEligibleEmailsFromSupabase(),
      googleAppsScriptService.getGoogleGroupMembers(targetGroupEmail, forceRefresh),
      googleAppsScriptService.getGoogleGroupExclusions(),
    ]);

    const eligibleEmailSet = supabaseResult.emailSet || new Set();

    // 2. Handle Google Group member data with Quota Exceeded awareness
    let groupMembers = [];
    let groupMemberCount = lastKnownState.memberCount;
    let connectionStatus = 'ONLINE';
    let appsScriptMessage = appsScriptMembersResult.message || null;

    if (appsScriptMembersResult.code === 'GROUP_READ_QUOTA_EXCEEDED' || appsScriptMembersResult.status === 'QUOTA_EXCEEDED') {
      lastKnownState.quotaExceeded = true;
      connectionStatus = 'QUOTA_EXCEEDED';
      groupMembers = lastKnownState.members;
      groupMemberCount = lastKnownState.members.length > 0 ? lastKnownState.members.length : lastKnownState.memberCount;
      appsScriptMessage = `Google Group read quota temporarily exceeded. Showing last known member count (${groupMemberCount}).`;
    } else if (appsScriptMembersResult.success && Array.isArray(appsScriptMembersResult.members)) {
      lastKnownState.quotaExceeded = false;
      lastKnownState.members = appsScriptMembersResult.members;
      lastKnownState.memberCount = appsScriptMembersResult.members.length;
      lastKnownState.lastFetchedAt = new Date().toISOString();
      groupMembers = appsScriptMembersResult.members;
      groupMemberCount = groupMembers.length;
      connectionStatus = 'ONLINE';
    } else {
      if (lastKnownState.members.length > 0) {
        groupMembers = lastKnownState.members;
        groupMemberCount = lastKnownState.memberCount;
      }
      connectionStatus = appsScriptMembersResult.message?.includes('not configured') ? 'NOT_CONFIGURED' : 'DISCONNECTED';
    }

    const groupMemberEmailSet = new Set(
      groupMembers.map((m) => normalizeAndValidateEmail(typeof m === 'string' ? m : m?.email)).filter(Boolean)
    );

    const exclusions = Array.isArray(appsScriptExclusionsResult.exclusions) ? appsScriptExclusionsResult.exclusions : [];
    const excludedEmailSet = new Set(
      exclusions.map((item) => normalizeAndValidateEmail(typeof item === 'string' ? item : item?.email)).filter(Boolean)
    );

    // 3. Compute intersection (synced), excluded, and diff (pending)
    let syncedCount = 0;
    let eligibleExcludedCount = 0;
    let pendingSyncCount = 0;

    for (const email of eligibleEmailSet) {
      if (groupMemberEmailSet.has(email)) {
        syncedCount++;
      } else if (excludedEmailSet.has(email)) {
        eligibleExcludedCount++;
      } else {
        pendingSyncCount++;
      }
    }

    const totalEligible = eligibleEmailSet.size;
    const excludedCount = excludedEmailSet.size;
    const externalMemberCount = Math.max(0, groupMemberCount - syncedCount);

    return res.status(200).json({
      success: true,
      targetGroupEmail,
      connectionStatus,
      quotaExceeded: lastKnownState.quotaExceeded,
      totalEligible,
      groupMemberCount,
      syncedCount,
      pendingSyncCount,
      excludedCount,
      eligibleExcludedCount,
      externalMemberCount,
      sourceBreakdown: supabaseResult.sourceBreakdown,
      lastCheckTime: new Date().toISOString(),
      appsScriptMessage,
    });
  } catch (err) {
    console.error('getGoogleGroupOverview error:', err);
    next(err);
  }
};

/**
 * GET /api/admin/google-group/pending
 * Server-side paginated list of eligible candidates pending addition into Google Group
 * Returns 10 records per page by default to strictly protect Supabase egress & bandwidth
 */
export const getPendingCommunityEmails = async (req, res, next) => {
  try {
    const targetGroupEmail = process.env.GOOGLE_GROUP_EMAIL || 'zenemoocommunity@googlegroups.com';
    const forceRefresh = req.query.forceRefresh === 'true' || req.query.refresh === 'true';

    // Parse pagination parameters
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const pageSize = Math.min(50, Math.max(1, parseInt(req.query.pageSize, 10) || 10));
    const searchQuery = (req.query.search || '').trim().toLowerCase();

    // 1. Fetch eligible emails (strictly explicit columns) in parallel with group members and exclusions
    const [supabaseResult, appsScriptMembersResult, appsScriptExclusionsResult] = await Promise.all([
      fetchEligibleEmailsFromSupabase(),
      googleAppsScriptService.getGoogleGroupMembers(targetGroupEmail, forceRefresh),
      googleAppsScriptService.getGoogleGroupExclusions(),
    ]);

    const eligibleEmailSet = supabaseResult.emailSet || new Set();
    const emailSourcesMap = supabaseResult.emailSourcesMap || new Map();

    // 2. Resolve live or last known Google Group members
    let groupMembers = [];
    if (appsScriptMembersResult.success && Array.isArray(appsScriptMembersResult.members)) {
      lastKnownState.quotaExceeded = false;
      lastKnownState.members = appsScriptMembersResult.members;
      lastKnownState.memberCount = appsScriptMembersResult.members.length;
      lastKnownState.lastFetchedAt = new Date().toISOString();
      groupMembers = appsScriptMembersResult.members;
    } else if (appsScriptMembersResult.code === 'GROUP_READ_QUOTA_EXCEEDED' || appsScriptMembersResult.status === 'QUOTA_EXCEEDED') {
      lastKnownState.quotaExceeded = true;
      groupMembers = lastKnownState.members;
    } else {
      groupMembers = lastKnownState.members;
    }

    const groupMemberEmailSet = new Set(
      groupMembers.map((m) => normalizeAndValidateEmail(typeof m === 'string' ? m : m?.email)).filter(Boolean)
    );

    const exclusions = Array.isArray(appsScriptExclusionsResult?.exclusions) ? appsScriptExclusionsResult.exclusions : [];
    const excludedEmailSet = new Set(
      exclusions.map((item) => normalizeAndValidateEmail(typeof item === 'string' ? item : item?.email)).filter(Boolean)
    );

    // 3. Compute pending candidates list
    const allPending = [];
    for (const email of eligibleEmailSet) {
      if (!groupMemberEmailSet.has(email) && !excludedEmailSet.has(email)) {
        const itemMeta = emailSourcesMap.get(email);
        const sources = itemMeta ? Array.from(itemMeta.labels || itemMeta) : [];
        const types = itemMeta?.types ? Array.from(itemMeta.types) : [];
        const vendors = itemMeta?.vendors ? Array.from(itemMeta.vendors) : [];

        allPending.push({
          email,
          sources,
          types,
          vendors,
          isDirect: types.includes('direct'),
          isVendor: types.includes('vendor'),
          vendorName: vendors.length > 0 ? vendors[0] : null,
        });
      }
    }

    // Sort alphabetically by email for stable pagination
    allPending.sort((a, b) => a.email.localeCompare(b.email));

    // Calculate source counts and vendor list across all pending candidates
    let directCount = 0;
    let vendorCount = 0;
    let communityCount = 0;
    const vendorCountsMap = new Map();

    for (const p of allPending) {
      if (p.isDirect) directCount++;
      if (p.isVendor) {
        vendorCount++;
        p.vendors.forEach((v) => {
          const vClean = v.trim();
          if (vClean) {
            vendorCountsMap.set(vClean, (vendorCountsMap.get(vClean) || 0) + 1);
          }
        });
      }
      if (p.types.includes('subscriber') || p.types.includes('talent')) {
        communityCount++;
      }
    }

    const vendorList = Array.from(vendorCountsMap.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);

    // 4. Apply category, vendor, and search filters
    const categoryFilter = (req.query.category || req.query.categoryFilter || 'all').trim().toLowerCase();
    const vendorFilter = (req.query.vendor || req.query.vendorFilter || 'all').trim();

    let filteredPending = allPending;

    if (categoryFilter === 'direct') {
      filteredPending = filteredPending.filter((p) => p.isDirect);
    } else if (categoryFilter === 'vendor') {
      filteredPending = filteredPending.filter((p) => p.isVendor);
      if (vendorFilter && vendorFilter.toLowerCase() !== 'all') {
        filteredPending = filteredPending.filter((p) =>
          p.vendors.some((v) => v.toLowerCase() === vendorFilter.toLowerCase())
        );
      }
    } else if (categoryFilter === 'community') {
      filteredPending = filteredPending.filter((p) =>
        p.types.includes('subscriber') || p.types.includes('talent')
      );
    }

    if (searchQuery) {
      filteredPending = filteredPending.filter((item) => {
        return (
          item.email.includes(searchQuery) ||
          item.sources.some((s) => s.toLowerCase().includes(searchQuery)) ||
          item.vendors.some((v) => v.toLowerCase().includes(searchQuery))
        );
      });
    }

    // 5. Server-side pagination slice
    const total = filteredPending.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const clampedPage = Math.min(page, totalPages);
    const startIndex = (clampedPage - 1) * pageSize;
    const paginatedData = filteredPending.slice(startIndex, startIndex + pageSize);

    return res.status(200).json({
      success: true,
      data: paginatedData,
      pagination: {
        page: clampedPage,
        pageSize,
        total,
        totalPages,
        hasNext: clampedPage < totalPages,
        hasPrevious: clampedPage > 1,
      },
      filters: {
        category: categoryFilter,
        vendor: vendorFilter,
        counts: {
          all: allPending.length,
          direct: directCount,
          vendor: vendorCount,
          community: communityCount,
        },
        vendors: vendorList,
      },
      summary: {
        totalEligible: eligibleEmailSet.size,
        alreadyInGroup: groupMemberEmailSet.size,
        excluded: excludedEmailSet.size,
        pending: allPending.length,
      },
      targetGroupEmail,
      quotaExceeded: lastKnownState.quotaExceeded,
    });
  } catch (err) {
    console.error('getPendingCommunityEmails error:', err);
    next(err);
  }
};

/**
 * GET /api/admin/google-group/members
 * Searchable, tagged member list endpoint for Admin Panel with server-side pagination
 */
export const getGoogleGroupMembers = async (req, res, next) => {
  try {
    const targetGroupEmail = process.env.GOOGLE_GROUP_EMAIL || 'zenemoocommunity@googlegroups.com';
    const forceRefresh = req.query.forceRefresh === 'true' || req.query.refresh === 'true';

    // Parse pagination parameters
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const pageSize = Math.min(100, Math.max(1, parseInt(req.query.pageSize, 10) || 10));
    const searchQuery = (req.query.search || '').trim().toLowerCase();
    const originFilter = (req.query.originFilter || req.query.filter || 'all').toLowerCase();

    const [supabaseResult, appsScriptResult, exclusionsResult] = await Promise.all([
      fetchEligibleEmailsFromSupabase(),
      googleAppsScriptService.getGoogleGroupMembers(targetGroupEmail, forceRefresh),
      googleAppsScriptService.getGoogleGroupExclusions(),
    ]);

    const eligibleEmailSet = supabaseResult.emailSet || new Set();
    const emailSourcesMap = supabaseResult.emailSourcesMap || new Map();

    let rawMembers = [];
    let isQuotaExceeded = false;

    if (appsScriptResult.code === 'GROUP_READ_QUOTA_EXCEEDED' || appsScriptResult.status === 'QUOTA_EXCEEDED') {
      isQuotaExceeded = true;
      lastKnownState.quotaExceeded = true;
      rawMembers = lastKnownState.members;
    } else if (appsScriptResult.success && Array.isArray(appsScriptResult.members)) {
      lastKnownState.quotaExceeded = false;
      lastKnownState.members = appsScriptResult.members;
      lastKnownState.memberCount = appsScriptResult.members.length;
      lastKnownState.lastFetchedAt = new Date().toISOString();
      rawMembers = appsScriptResult.members;
    } else {
      rawMembers = lastKnownState.members;
    }

    const rawExclusions = Array.isArray(exclusionsResult?.exclusions) ? exclusionsResult.exclusions : [];
    const exclusionMap = new Map();
    for (const item of rawExclusions) {
      const email = normalizeAndValidateEmail(typeof item === 'string' ? item : item?.email);
      if (email) {
        exclusionMap.set(email, typeof item === 'object' && item.excludedAt ? item.excludedAt : new Date().toISOString());
      }
    }

    // Tag each member with sync origin, approved sources, exclusion state, and metadata
    const enrichedMembers = rawMembers.map((m) => {
      const normEmail = normalizeAndValidateEmail(m.email) || m.email.toLowerCase();
      const sourcesSet = emailSourcesMap.get(normEmail);
      const sources = sourcesSet ? Array.from(sourcesSet.labels || sourcesSet) : [];
      const isExcluded = exclusionMap.has(normEmail);
      const excludedAt = exclusionMap.get(normEmail) || null;

      return {
        id: m.id || null,
        email: m.email,
        role: m.role || 'MEMBER',
        type: m.type || 'USER',
        status: m.status || 'ACTIVE',
        deliverySettings: m.deliverySettings || 'ALL_MAIL',
        isSupabaseEligible: eligibleEmailSet.has(normEmail),
        sources,
        isExcluded,
        excludedAt,
        joinedAt: m.joinedAt || m.createdTime || null,
      };
    });

    // Apply filtering
    let filteredMembers = enrichedMembers;
    if (originFilter === 'synced') {
      filteredMembers = filteredMembers.filter((m) => m.isSupabaseEligible);
    } else if (originFilter === 'external') {
      filteredMembers = filteredMembers.filter((m) => !m.isSupabaseEligible);
    }

    if (searchQuery) {
      filteredMembers = filteredMembers.filter((m) => {
        const matchesEmail = m.email.toLowerCase().includes(searchQuery);
        const matchesRole = (m.role || '').toLowerCase().includes(searchQuery);
        const matchesStatus = (m.status || '').toLowerCase().includes(searchQuery);
        const matchesDelivery = (m.deliverySettings || '').toLowerCase().includes(searchQuery);
        const matchesSources = (m.sources || []).some((s) => s.toLowerCase().includes(searchQuery));
        return matchesEmail || matchesRole || matchesStatus || matchesDelivery || matchesSources;
      });
    }

    // Server-side pagination
    const total = filteredMembers.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const clampedPage = Math.min(page, totalPages);
    const startIndex = (clampedPage - 1) * pageSize;
    const paginatedMembers = filteredMembers.slice(startIndex, startIndex + pageSize);

    return res.status(200).json({
      success: true,
      targetGroupEmail,
      count: total,
      totalCount: enrichedMembers.length || lastKnownState.memberCount,
      members: paginatedMembers,
      pagination: {
        page: clampedPage,
        pageSize,
        total,
        totalPages,
        hasNext: clampedPage < totalPages,
        hasPrevious: clampedPage > 1,
      },
      connected: appsScriptResult.success || isQuotaExceeded,
      quotaExceeded: isQuotaExceeded,
      status: isQuotaExceeded ? 'QUOTA_EXCEEDED' : (appsScriptResult.success ? 'ONLINE' : 'DEGRADED'),
    });
  } catch (err) {
    console.error('getGoogleGroupMembers error:', err);
    next(err);
  }
};

/**
 * GET /api/admin/google-group/exclusions
 * Retrieves all currently excluded emails from Google Group automatic sync
 */
export const getGoogleGroupExclusions = async (req, res, next) => {
  try {
    const result = await googleAppsScriptService.getGoogleGroupExclusions();
    const exclusions = Array.isArray(result.exclusions) ? result.exclusions : [];

    return res.status(200).json({
      success: true,
      count: exclusions.length,
      exclusions: exclusions,
    });
  } catch (err) {
    console.error('getGoogleGroupExclusions error:', err);
    next(err);
  }
};

/**
 * DELETE /api/admin/google-group/exclusions/:email
 * Removes an email from persistent exclusion, restoring automatic sync eligibility
 */
export const restoreGoogleGroupExclusion = async (req, res, next) => {
  try {
    const targetEmail = normalizeAndValidateEmail(req.params.email || req.body.email);

    if (!targetEmail) {
      return res.status(400).json({
        success: false,
        message: 'A valid email address is required to restore sync eligibility.',
      });
    }

    const result = await googleAppsScriptService.removeGoogleGroupExclusion(targetEmail);

    if (!result || result.success === false) {
      return res.status(500).json({
        success: false,
        message: result?.message || `Failed to restore sync eligibility for ${targetEmail}`,
      });
    }

    // Log Admin Audit record
    try {
      if (supabase) {
        await supabase.from('admin_audit_logs').insert([{
          event_type: 'GOOGLE_GROUP_EXCLUSION_RESTORED',
          email: req.user?.email || 'admin@zenemoo.in',
          ip_address: req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '127.0.0.1',
          user_agent: req.headers['user-agent'] || 'admin_dashboard',
          details: {
            restoredEmail: targetEmail,
            timestamp: new Date().toISOString(),
          },
          created_at: new Date().toISOString(),
        }]);
      }
    } catch (auditErr) {
      console.warn('[Google Group Audit Log Warning]:', auditErr.message);
    }

    return res.status(200).json({
      success: true,
      message: `Automatic sync restored for ${targetEmail}. The member will be eligible to be added during subsequent synchronizations.`,
      email: targetEmail,
      restored: true,
    });
  } catch (err) {
    console.error('restoreGoogleGroupExclusion error:', err);
    next(err);
  }
};

// In-memory sync job state tracker for asynchronous background processing
let currentSyncJob = {
  status: 'IDLE', // 'IDLE' | 'RUNNING' | 'COMPLETED' | 'PARTIAL_SUCCESS' | 'FAILED'
  startedAt: null,
  completedAt: null,
  totalEligible: 0,
  alreadyExisting: 0,
  pendingBeforeSync: 0,
  candidatesToProcess: 0,
  totalCandidates: 0,
  processedCount: 0,
  addedCount: 0,
  skippedCount: 0,
  excludedCount: 0,
  failedCount: 0,
  remainingPending: 0,
  errors: [],
  currentBatch: 0,
  totalBatches: 0,
  addedEmails: [],
  message: 'No active synchronization job.',
};

/**
 * Executes asynchronous batch synchronization in the background.
 * ARCHITECTURAL SAFETY:
 * 1. Reads Google Group members ONCE at cycle start.
 * 2. Builds in-memory Set: existingMemberEmails.
 * 3. Never re-reads Google Group during batch loops.
 * 4. Updates existingMemberEmails locally as additions succeed.
 * 5. Aborts safely if initial member read fails.
 * 6. Accurately tracks processed candidates, remaining pending, and failure details.
 */
const executeBackgroundSync = async (user, targetGroupEmail, options = {}) => {
  try {
    // 1. Fetch current eligible database emails, current group members (ONCE), and exclusions
    const [supabaseResult, appsScriptMembersResult, appsScriptExclusionsResult] = await Promise.all([
      fetchEligibleEmailsFromSupabase(),
      googleAppsScriptService.getGoogleGroupMembers(targetGroupEmail),
      googleAppsScriptService.getGoogleGroupExclusions(),
    ]);

    // Safety verification of group membership read
    const hasValidLiveMembers = appsScriptMembersResult && appsScriptMembersResult.success && Array.isArray(appsScriptMembersResult.members);
    const existingGroupMembers = hasValidLiveMembers
      ? appsScriptMembersResult.members
      : (lastKnownState.members.length > 0 ? lastKnownState.members : []);

    if (!hasValidLiveMembers && existingGroupMembers.length === 0) {
      const quotaOrErrorMsg = (appsScriptMembersResult?.code === 'GROUP_READ_QUOTA_EXCEEDED' || appsScriptMembersResult?.status === 'QUOTA_EXCEEDED')
        ? 'Google Group read quota temporarily exceeded.'
        : (appsScriptMembersResult?.message || 'Failed to read current Google Group members.');

      currentSyncJob.status = 'FAILED';
      currentSyncJob.completedAt = new Date().toISOString();
      currentSyncJob.message = `Unable to safely read current Google Group membership (${quotaOrErrorMsg}). Sync aborted for safety.`;
      currentSyncJob.errors.push({ error: currentSyncJob.message });
      return;
    }

    // Populate lastKnownState with the successful members
    if (hasValidLiveMembers) {
      lastKnownState.members = appsScriptMembersResult.members;
      lastKnownState.memberCount = appsScriptMembersResult.members.length;
      lastKnownState.lastFetchedAt = new Date().toISOString();
      lastKnownState.quotaExceeded = false;
    }

    const eligibleEmailSet = supabaseResult.emailSet || new Set();
    const existingMemberEmails = new Set(
      existingGroupMembers.map((m) => normalizeAndValidateEmail(typeof m === 'string' ? m : m?.email)).filter(Boolean)
    );

    const exclusions = Array.isArray(appsScriptExclusionsResult.exclusions) ? appsScriptExclusionsResult.exclusions : [];
    const excludedEmailSet = new Set(
      exclusions.map((item) => normalizeAndValidateEmail(typeof item === 'string' ? item : item?.email)).filter(Boolean)
    );

    // 2. Filter candidate emails (Exclude existing members in Set AND excluded emails)
    const missingCandidates = [];
    let eligibleExcludedCount = 0;

    for (const email of eligibleEmailSet) {
      if (excludedEmailSet.has(email)) {
        eligibleExcludedCount++;
      } else if (!existingMemberEmails.has(email)) {
        missingCandidates.push(email);
      }
    }

    const pendingBeforeSync = missingCandidates.length;
    currentSyncJob.totalEligible = eligibleEmailSet.size;
    currentSyncJob.alreadyExisting = existingMemberEmails.size;
    currentSyncJob.excludedCount = eligibleExcludedCount;
    currentSyncJob.pendingBeforeSync = pendingBeforeSync;

    if (missingCandidates.length === 0) {
      currentSyncJob.status = 'COMPLETED';
      currentSyncJob.completedAt = new Date().toISOString();
      currentSyncJob.processedCount = 0;
      currentSyncJob.candidatesToProcess = 0;
      currentSyncJob.totalCandidates = 0;
      currentSyncJob.remainingPending = 0;
      currentSyncJob.message = 'Google Group is already 100% synchronized (0 pending additions).';
      return;
    }

    // Safety limit per run: safe chunks of 10 candidates per batch
    const candidateLimit = (options && options.limit) ? Math.min(100, Math.max(1, parseInt(options.limit, 10))) : 100;
    let candidatesToProcess = missingCandidates.slice(0, candidateLimit);

    // If explicit emails were supplied in options (e.g. current 10 visible page candidates), prioritize them
    if (options && Array.isArray(options.emails) && options.emails.length > 0) {
      const explicitSet = new Set(options.emails.map((e) => normalizeAndValidateEmail(e)).filter(Boolean));
      const filteredExplicit = missingCandidates.filter((e) => explicitSet.has(e));
      if (filteredExplicit.length > 0) {
        candidatesToProcess = filteredExplicit.slice(0, 10);
      }
    }

    const BATCH_SIZE = 10;
    const totalBatches = Math.ceil(candidatesToProcess.length / BATCH_SIZE);

    currentSyncJob.totalCandidates = candidatesToProcess.length;
    currentSyncJob.candidatesToProcess = candidatesToProcess.length;
    currentSyncJob.totalBatches = totalBatches;
    currentSyncJob.message = `Processing ${candidatesToProcess.length} pending candidate(s) of ${pendingBeforeSync} in ${totalBatches} batch(es)...`;

    for (let b = 0; b < totalBatches; b++) {
      currentSyncJob.currentBatch = b + 1;
      const batchChunk = candidatesToProcess.slice(b * BATCH_SIZE, (b + 1) * BATCH_SIZE);

      // Process batch (Apps Script does 0 GroupsApp reads)
      const syncResult = await googleAppsScriptService.syncGoogleGroupMembers(targetGroupEmail, batchChunk);

      if (syncResult && syncResult.success !== false) {
        currentSyncJob.addedCount += syncResult.addedCount || 0;
        currentSyncJob.skippedCount += syncResult.skippedCount || 0;
        currentSyncJob.failedCount += syncResult.failedCount || 0;
        currentSyncJob.processedCount += batchChunk.length;

        if (Array.isArray(syncResult.addedEmails)) {
          currentSyncJob.addedEmails.push(...syncResult.addedEmails);

          // Update in-memory Set immediately so subsequent batches and states recognize them
          for (const added of syncResult.addedEmails) {
            const cleanAdded = normalizeAndValidateEmail(added);
            if (cleanAdded) {
              existingMemberEmails.add(cleanAdded);
              if (!lastKnownState.members.some((m) => normalizeAndValidateEmail(typeof m === 'string' ? m : m?.email) === cleanAdded)) {
                lastKnownState.members.push({
                  id: null,
                  email: cleanAdded,
                  role: 'MEMBER',
                  type: 'USER',
                  status: 'ACTIVE',
                  deliverySettings: 'ALL_MAIL',
                });
              }
            }
          }
          lastKnownState.memberCount = Math.max(lastKnownState.memberCount, existingMemberEmails.size);
        }

        if (Array.isArray(syncResult.errors) && syncResult.errors.length > 0) {
          currentSyncJob.errors.push(...syncResult.errors);
        }
      } else {
        const errorMsg = syncResult?.message || `Batch ${b + 1} communication timeout or error`;
        currentSyncJob.failedCount += batchChunk.length;
        currentSyncJob.processedCount += batchChunk.length;
        currentSyncJob.errors.push({ batch: b + 1, error: errorMsg });
      }
    }

    currentSyncJob.completedAt = new Date().toISOString();
    currentSyncJob.remainingPending = Math.max(0, pendingBeforeSync - currentSyncJob.addedCount - currentSyncJob.skippedCount);

    if (currentSyncJob.failedCount === 0) {
      currentSyncJob.status = 'COMPLETED';
      currentSyncJob.message = `Sync completed successfully: Added ${currentSyncJob.addedCount} new member(s) (${currentSyncJob.skippedCount} skipped, ${currentSyncJob.excludedCount} excluded, ${currentSyncJob.remainingPending} remaining).`;
    } else if (currentSyncJob.addedCount > 0) {
      currentSyncJob.status = 'PARTIAL_SUCCESS';
      currentSyncJob.message = `Sync partially completed: Added ${currentSyncJob.addedCount} member(s), but ${currentSyncJob.failedCount} failed (${currentSyncJob.remainingPending} remaining).`;
    } else {
      currentSyncJob.status = 'FAILED';
      const firstError = currentSyncJob.errors[0]?.error || currentSyncJob.errors[0]?.message || 'Member addition rejected by Google API.';
      currentSyncJob.message = `Sync failed to add candidate members: ${firstError}`;
    }

    // Log Admin Audit record
    try {
      if (supabase) {
        await supabase.from('admin_audit_logs').insert([{
          event_type: 'GOOGLE_GROUP_SYNC',
          email: user?.email || 'admin@zenemoo.in',
          ip_address: '127.0.0.1',
          user_agent: 'admin_dashboard',
          details: {
            groupEmail: targetGroupEmail,
            totalEligible: currentSyncJob.totalEligible,
            pendingBeforeSync: currentSyncJob.pendingBeforeSync,
            processedCount: currentSyncJob.processedCount,
            excludedCount: currentSyncJob.excludedCount,
            addedCount: currentSyncJob.addedCount,
            skippedCount: currentSyncJob.skippedCount,
            failedCount: currentSyncJob.failedCount,
            remainingPending: currentSyncJob.remainingPending,
            status: currentSyncJob.status,
            timestamp: currentSyncJob.completedAt,
          },
          created_at: new Date().toISOString(),
        }]);
      }
    } catch (auditErr) {
      console.warn('[Google Group Audit Log Warning]:', auditErr.message);
    }
  } catch (err) {
    console.error('executeBackgroundSync error:', err);
    currentSyncJob.status = 'FAILED';
    currentSyncJob.completedAt = new Date().toISOString();
    currentSyncJob.message = `Synchronization failed: ${err.message}`;
    currentSyncJob.errors.push({ error: err.message });
  }
};

/**
 * GET /api/admin/google-group/sync-status
 * Returns the current background synchronization progress and state
 */
export const getGoogleGroupSyncStatus = async (req, res, next) => {
  try {
    return res.status(200).json({
      success: true,
      ...currentSyncJob,
    });
  } catch (err) {
    console.error('getGoogleGroupSyncStatus error:', err);
    next(err);
  }
};

/**
 * POST /api/admin/google-group/sync
 * Triggers interactive differential sync from Admin Panel asynchronously
 */
export const triggerGoogleGroupSync = async (req, res, next) => {
  try {
    const targetGroupEmail = process.env.GOOGLE_GROUP_EMAIL || 'zenemoocommunity@googlegroups.com';

    // 1. Prevent duplicate concurrent sync runs
    if (currentSyncJob.status === 'RUNNING') {
      return res.status(200).json({
        success: true,
        status: 'RUNNING',
        message: 'A Google Group synchronization job is already running in background.',
        progress: currentSyncJob,
      });
    }

    // 2. Initialize new job state
    currentSyncJob = {
      status: 'RUNNING',
      startedAt: new Date().toISOString(),
      completedAt: null,
      totalEligible: 0,
      totalCandidates: 0,
      processedCount: 0,
      addedCount: 0,
      skippedCount: 0,
      excludedCount: 0,
      failedCount: 0,
      errors: [],
      currentBatch: 0,
      totalBatches: 0,
      addedEmails: [],
      message: 'Synchronization started in background...',
    };

    // 3. Kick off background execution asynchronously (non-blocking)
    const syncOptions = {
      limit: req.body?.limit,
      emails: req.body?.emails,
    };
    executeBackgroundSync(req.user, targetGroupEmail, syncOptions);

    return res.status(200).json({
      success: true,
      status: 'RUNNING',
      message: 'Google Group synchronization initiated in background.',
      startedAt: currentSyncJob.startedAt,
    });
  } catch (err) {
    console.error('triggerGoogleGroupSync error:', err);
    next(err);
  }
};

/**
 * DELETE /api/admin/google-group/members/:email
 * Explicitly removes a single member from the Google Group AND persists manual exclusion
 */
export const removeGoogleGroupMember = async (req, res, next) => {
  try {
    const targetGroupEmail = process.env.GOOGLE_GROUP_EMAIL || 'zenemoocommunity@googlegroups.com';
    const targetEmail = normalizeAndValidateEmail(req.params.email || req.body.email);

    if (!targetEmail) {
      return res.status(400).json({
        success: false,
        message: 'A valid email address is required to remove a group member.',
      });
    }

    // Command Google Apps Script to delete member & add exclusion
    const result = await googleAppsScriptService.removeGoogleGroupMember(targetGroupEmail, targetEmail);

    if (!result || result.success === false) {
      return res.status(500).json({
        success: false,
        message: result?.message || `Failed to remove ${targetEmail} from Google Group`,
      });
    }

    // Update in-memory state
    if (lastKnownState.members.length > 0) {
      lastKnownState.members = lastKnownState.members.filter((m) => m.email.toLowerCase() !== targetEmail.toLowerCase());
      lastKnownState.memberCount = lastKnownState.members.length;
    } else {
      lastKnownState.memberCount = Math.max(0, lastKnownState.memberCount - 1);
    }

    // Log Admin Audit record
    try {
      if (supabase) {
        await supabase.from('admin_audit_logs').insert([{
          event_type: 'GOOGLE_GROUP_MEMBER_REMOVED_AND_EXCLUDED',
          email: req.user?.email || 'admin@zenemoo.in',
          ip_address: req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '127.0.0.1',
          user_agent: req.headers['user-agent'] || 'admin_dashboard',
          details: {
            groupEmail: targetGroupEmail,
            removedMemberEmail: targetEmail,
            excludedFromFutureSync: true,
            timestamp: new Date().toISOString(),
          },
          created_at: new Date().toISOString(),
        }]);
      }
    } catch (auditErr) {
      console.warn('[Google Group Audit Log Warning]:', auditErr.message);
    }

    return res.status(200).json({
      success: true,
      message: `Successfully removed ${targetEmail} from ${targetGroupEmail} and excluded from future automatic sync.`,
      email: targetEmail,
      excludedFromFutureSync: true,
    });
  } catch (err) {
    console.error('removeGoogleGroupMember error:', err);
    next(err);
  }
};

