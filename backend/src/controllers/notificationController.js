import { supabase } from '../config/supabase.js';
import { sendZenemooNotification, vapidPublicKey } from '../services/pushNotificationEngine.js';

// In-memory fallback stores
const memorySubscriptions = new Map(); // key: installation_id, value: subscription object
const memoryNotifications = [
  {
    id: 'notif_welcome_1',
    record_type: 'notification',
    notification_type: 'general',
    title: 'Welcome to Zenemoo Enterprise Platform',
    message: 'Your portal account is active. Explore your dashboard, update your profile skills, and check opportunities.',
    target_type: 'broadcast',
    url: '/',
    created_at: new Date().toISOString(),
  },
  {
    id: 'notif_opp_sample',
    record_type: 'notification',
    notification_type: 'opportunity_published',
    title: '🎯 New Opportunity Available',
    message: 'A new opportunity "AI Speech Data Annotator" is now available. Check the opportunity details and apply now.',
    target_type: 'broadcast',
    url: '/opportunities',
    created_at: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
  },
];

const memoryReadNotifications = new Map(); // key: userId/installationId, value: Set of read notification IDs

/**
 * 1. GET /api/notifications/vapid-key
 * Returns Web Push VAPID Public Key for browser client registration
 */
export const getVapidPublicKey = async (req, res) => {
  return res.json({
    success: true,
    publicKey: vapidPublicKey,
  });
};

/**
 * 2. POST /api/notifications/subscribe
 * Register or update push notification subscription (UPSERT logic — No duplicates!)
 */
export const registerSubscription = async (req, res, next) => {
  try {
    const {
      platform = 'web', // 'android' or 'web'
      app_type = 'zenemoo', // 'zenemoo', 'zenemoo_admin', 'website', 'team_portal', 'hr_portal'
      installation_id,
      token, // FCM Token or null
      subscription, // Web Push subscription object { endpoint, keys: { p256dh, auth } }
      user_id,
      user_role,
      app_version = '1.0.0',
      permission_status = 'granted',
    } = req.body;

    if (!installation_id) {
      return res.status(400).json({
        success: false,
        message: 'installation_id is required for notification subscription.',
      });
    }

    let finalAppType = app_type || 'zenemoo';
    const detectedRole = user_role || req.user?.role || '';
    if (
      finalAppType === 'team_portal' ||
      finalAppType === 'hr_portal' ||
      finalAppType === 'team_hr' ||
      detectedRole === 'team_member' ||
      detectedRole === 'hr'
    ) {
      finalAppType = 'team_hr';
    }

    const subRecord = {
      record_type: 'subscription',
      platform,
      app_type: finalAppType,
      installation_id,
      token: token || null,
      subscription: subscription || {},
      user_id: user_id || req.user?.id || null,
      user_role: user_role || req.user?.role || null,
      app_version,
      permission_status,
      is_active: true,
      last_seen_at: new Date().toISOString(),
    };

    let resultRecord = null;

    if (supabase) {
      try {
        // Deduplicate across same platform by installation_id OR matching device token/endpoint
        // so one physical app install can NEVER accumulate two active rows (e.g. zenemoo + team_hr).
        const candidateIds = new Set();
        const orderedExisting = [];

        const { data: byInst } = await supabase
          .from('zenemoo_notifications')
          .select('id, app_type, created_at')
          .eq('record_type', 'subscription')
          .eq('platform', platform)
          .eq('installation_id', installation_id)
          .order('created_at', { ascending: false });

        for (const r of byInst || []) {
          if (r?.id && !candidateIds.has(r.id)) {
            candidateIds.add(r.id);
            orderedExisting.push(r);
          }
        }

        if (token) {
          const { data: byToken } = await supabase
            .from('zenemoo_notifications')
            .select('id, app_type, created_at')
            .eq('record_type', 'subscription')
            .eq('platform', platform)
            .eq('token', token)
            .order('created_at', { ascending: false });

          for (const r of byToken || []) {
            if (r?.id && !candidateIds.has(r.id)) {
              candidateIds.add(r.id);
              orderedExisting.push(r);
            }
          }
        }

        if (orderedExisting.length > 0) {
          const primaryId = orderedExisting[0].id;

          // UPDATE single authoritative primary row (updating app_type too) — ZERO DUPLICATES!
          const { data: updated } = await supabase
            .from('zenemoo_notifications')
            .update({
              app_type: subRecord.app_type,
              installation_id: subRecord.installation_id,
              token: subRecord.token,
              subscription: subRecord.subscription,
              user_id: subRecord.user_id,
              user_role: subRecord.user_role,
              app_version: subRecord.app_version,
              permission_status: subRecord.permission_status,
              is_active: true,
              last_seen_at: subRecord.last_seen_at,
            })
            .eq('id', primaryId)
            .select()
            .single();

          resultRecord = updated;

          // Clean up any redundant duplicate rows sharing this installation_id or token
          if (orderedExisting.length > 1) {
            const redundantIds = orderedExisting.slice(1).map((r) => r.id);
            await supabase
              .from('zenemoo_notifications')
              .delete()
              .in('id', redundantIds);
          }
        } else {
          // INSERT new row
          const { data: inserted } = await supabase
            .from('zenemoo_notifications')
            .insert([subRecord])
            .select()
            .single();

          resultRecord = inserted;
        }
      } catch (dbErr) {
        console.warn('[Subscription Upsert Warn]:', dbErr.message);
      }
    }

    if (!resultRecord) {
      memorySubscriptions.set(`${platform}_${installation_id}`, subRecord);
      resultRecord = subRecord;
    }

    return res.status(200).json({
      success: true,
      message: 'Notification subscription saved successfully.',
      data: resultRecord,
    });
  } catch (err) {
    next(err);
  }
};

// Operational notification types that are strictly ADMIN ONLY and must NEVER leak to public
export const ADMIN_OPERATIONAL_TYPES = [
  'booking_created',
  'google_meet_generated',
  'google_meet_failed',
  'booking_completed',
  'booking_reminder',
  'email_failed',
  'admin_alert',
  'inquiry_received',
  'application_received',
  'security_alert',
];

// In-memory cache for public broadcast notifications to prevent redundant Supabase egress
let publicNotifsCache = {
  data: null,
  timestamp: 0,
};
const PUBLIC_NOTIFS_CACHE_TTL_MS = 60 * 1000; // 60 seconds

// In-memory cache for admin operational notifications to prevent redundant Supabase egress during dashboard polling
let adminNotifsCache = {
  data: null,
  timestamp: 0,
};
const ADMIN_NOTIFS_CACHE_TTL_MS = 30 * 1000; // 30 seconds

export const invalidatePublicNotifsCache = () => {
  publicNotifsCache = { data: null, timestamp: 0 };
  adminNotifsCache = { data: null, timestamp: 0 };
};

/**
 * 3. GET /api/notifications
 * Fetch notification history strictly scoped for public website / app visitors
 * Internal/admin operational notifications are filtered out at the data level.
 * Employs a 60-second server cache for public broadcast records to eliminate egress.
 */
export const getUserNotifications = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.query.installation_id || 'guest_user';
    const days = parseInt(req.query.days, 10) || 7;
    const sevenDaysAgo = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
    const now = Date.now();

    let allNotifs = [];

    // Check if valid in-memory cache exists
    if (publicNotifsCache.data && now - publicNotifsCache.timestamp < PUBLIC_NOTIFS_CACHE_TTL_MS) {
      allNotifs = publicNotifsCache.data;
    } else if (supabase) {
      try {
        const { data, error } = await supabase
          .from('zenemoo_notifications')
          .select('id, record_type, title, message, notification_type, target_type, target_id, url, opportunity_id, created_at, is_read')
          .eq('record_type', 'notification')
          .neq('target_type', 'admin')
          .gte('created_at', sevenDaysAgo)
          .order('created_at', { ascending: false })
          .limit(50);

        if (!error && Array.isArray(data)) {
          allNotifs = data;
          publicNotifsCache = { data, timestamp: now };
        }
      } catch (e) {
        allNotifs = memoryNotifications.filter((n) => !n.created_at || new Date(n.created_at) >= new Date(sevenDaysAgo));
      }
    }

    if (!Array.isArray(allNotifs) || allNotifs.length === 0) {
      allNotifs = memoryNotifications.filter((n) => !n.created_at || new Date(n.created_at) >= new Date(sevenDaysAgo));
    }

    const readSet = memoryReadNotifications.get(userId) || new Set();

    // Strict Data-Level Filter for Public Users:
    // Exclude any admin-targeted records and any internal operational notification types
    const filtered = allNotifs.filter((n) => {
      const target = (n.target_type || 'broadcast').toLowerCase();
      const nType = (n.notification_type || n.type || '').toLowerCase();

      // Rule 1: Never allow target_type === 'admin'
      if (target === 'admin' || target === 'system_internal') return false;

      // Rule 2: Never allow admin operational types
      if (ADMIN_OPERATIONAL_TYPES.includes(nType)) return false;

      // Rule 3: Only allow genuine public target types
      if (['broadcast', 'app_users', 'web_users', 'public'].includes(target)) return true;

      // Rule 4: Explicit individual target for current user (if logged in non-admin)
      if (target === 'individual' && n.target_id === userId) return true;

      return false;
    });

    const formatted = filtered.map((n) => ({
      id: n.id,
      title: n.title,
      message: n.message,
      type: n.notification_type || 'general',
      notification_type: n.notification_type || 'general',
      target_type: n.target_type || 'broadcast',
      url: n.url || null,
      opportunity_id: n.opportunity_id || null,
      created_at: n.created_at || new Date().toISOString(),
      is_read: n.is_read || readSet.has(n.id),
    }));

    const unreadCount = formatted.filter((n) => !n.is_read).length;

    return res.json({
      success: true,
      count: formatted.length,
      unread_count: unreadCount,
      data: formatted,
    });
  } catch (err) {
    next(err);
  }
};

/**
 * 3b. GET /api/notifications/admin
 * Authenticated Admin Notifications Endpoint with Server-Side Pagination & Filtering
 * Supports page sizes (10, 25, 50, default 25), full database search, and minimal payload projection.
 */
export const getAdminNotifications = async (req, res, next) => {
  try {
    const rawPage = parseInt(req.query.page, 10);
    const page = isNaN(rawPage) || rawPage < 1 ? 1 : rawPage;

    const rawSize = parseInt(req.query.pageSize || req.query.limit, 10);
    const pageSize = [10, 25, 50].includes(rawSize) ? rawSize : 25;

    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;

    const search = req.query.search ? String(req.query.search).trim() : '';
    const category = req.query.category ? String(req.query.category).trim().toLowerCase() : 'all';
    const type = req.query.type ? String(req.query.type).trim() : 'all';
    const status = req.query.status ? String(req.query.status).trim().toLowerCase() : 'all';
    const targetType = req.query.target_type ? String(req.query.target_type).trim().toLowerCase() : 'all';
    const dateRange = req.query.dateRange ? String(req.query.dateRange).trim().toLowerCase() : 'all';

    let notifsList = [];
    let totalCount = 0;
    let unreadCount = 0;

    if (supabase) {
      try {
        // 1. Base Query with explicit column projection (NO SELECT *)
        let query = supabase
          .from('zenemoo_notifications')
          .select('id, record_type, title, message, notification_type, target_type, target_id, url, opportunity_id, metadata, is_read, created_at', { count: 'exact' })
          .eq('record_type', 'notification');

        // Status Filter
        if (status === 'unread') {
          query = query.eq('is_read', false);
        } else if (status === 'read') {
          query = query.eq('is_read', true);
        }

        // Type Filter
        if (type !== 'all') {
          query = query.eq('notification_type', type);
        } else if (category !== 'all') {
          if (category === 'booking') {
            query = query.ilike('notification_type', '%booking%');
          } else if (category === 'email') {
            query = query.ilike('notification_type', '%email%');
          } else if (category === 'system') {
            query = query.in('notification_type', ['system', 'security', 'login', 'app_update', 'cloudinary']);
          }
        }

        // Target Audience Filter
        if (targetType !== 'all') {
          if (targetType === 'broadcast') {
            query = query.eq('target_type', 'broadcast');
          } else if (targetType === 'individual') {
            query = query.eq('target_type', 'individual');
          } else if (targetType === 'admin') {
            query = query.eq('target_type', 'admin');
          } else if (targetType === 'team_member' || targetType === 'team') {
            query = query.in('target_type', ['team', 'team_member', 'role']);
          } else if (targetType === 'hr') {
            query = query.in('target_type', ['hr', 'role']);
          }
        }

        // Date Range Filter (IST UTC+5:30 boundaries converted to UTC ISO)
        if (dateRange !== 'all') {
          const istOffsetMs = 5.5 * 60 * 60 * 1000;
          const nowIst = new Date(Date.now() + istOffsetMs);
          const todayStartIstUtcMs =
            Date.UTC(nowIst.getUTCFullYear(), nowIst.getUTCMonth(), nowIst.getUTCDate()) - istOffsetMs;

          if (dateRange === 'today') {
            query = query.gte('created_at', new Date(todayStartIstUtcMs).toISOString());
          } else if (dateRange === 'yesterday') {
            query = query
              .gte('created_at', new Date(todayStartIstUtcMs - 86400000).toISOString())
              .lt('created_at', new Date(todayStartIstUtcMs).toISOString());
          } else if (dateRange === 'last7days') {
            query = query.gte('created_at', new Date(todayStartIstUtcMs - 7 * 86400000).toISOString());
          } else if (dateRange === 'thismonth') {
            const monthStartUtcMs =
              Date.UTC(nowIst.getUTCFullYear(), nowIst.getUTCMonth(), 1) - istOffsetMs;
            query = query.gte('created_at', new Date(monthStartUtcMs).toISOString());
          }
        }

        // Full Database Search across title and message
        if (search) {
          const safeQ = search.replace(/[%_,()]/g, ' ').trim();
          if (safeQ) {
            query = query.or(`title.ilike.%${safeQ}%,message.ilike.%${safeQ}%`);
          }
        }

        // Order newest first with stable secondary order, and apply pagination range
        query = query
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(from, to);

        const { data, error, count } = await query;
        if (!error && Array.isArray(data)) {
          notifsList = data;
          totalCount = count !== null ? count : data.length;
        }

        // 2. Efficient unread count query (head-only count)
        const { count: exactUnread, error: unreadErr } = await supabase
          .from('zenemoo_notifications')
          .select('id', { count: 'exact', head: true })
          .eq('record_type', 'notification')
          .eq('is_read', false);

        if (!unreadErr && exactUnread !== null) {
          unreadCount = exactUnread;
        }
      } catch (e) {
        console.warn('[Admin Notifications DB Error]:', e.message);
      }
    }

    // In-memory fallback if database query returned empty or during offline testing
    if (notifsList.length === 0 && totalCount === 0 && memoryNotifications.length > 0) {
      let filtered = memoryNotifications.filter((n) => n.record_type === 'notification');
      if (status === 'unread') filtered = filtered.filter((n) => !n.is_read);
      if (status === 'read') filtered = filtered.filter((n) => n.is_read);
      if (search) {
        const q = search.toLowerCase();
        filtered = filtered.filter((n) => (n.title && n.title.toLowerCase().includes(q)) || (n.message && n.message.toLowerCase().includes(q)));
      }
      totalCount = filtered.length;
      unreadCount = memoryNotifications.filter((n) => !n.is_read).length;
      notifsList = filtered.slice(from, to + 1);
    }

    const formatted = notifsList.map((n) => ({
      id: n.id,
      title: n.title,
      message: n.message,
      description: n.message,
      type: n.notification_type || 'general',
      notification_type: n.notification_type || 'general',
      target_type: n.target_type || 'admin',
      url: n.url || null,
      opportunity_id: n.opportunity_id || null,
      metadata: n.metadata || {},
      created_at: n.created_at || new Date().toISOString(),
      timestamp: n.created_at || new Date().toISOString(),
      is_read: Boolean(n.is_read),
      read: Boolean(n.is_read),
    }));

    const totalPages = Math.ceil(totalCount / pageSize) || 1;

    return res.json({
      success: true,
      notifications: formatted,
      data: formatted,
      page,
      pageSize,
      total: totalCount,
      totalPages,
      unreadCount,
      count: formatted.length,
      unread_count: unreadCount,
    });
  } catch (err) {
    next(err);
  }
};

/**
 * 4. PUT /api/notifications/admin/:id/read or PUT /api/notifications/:id/read
 * Mark notification as read or unread
 */
export const markNotificationAsRead = async (req, res, next) => {
  try {
    const { id } = req.params;
    const isRead = req.body?.isRead !== undefined ? Boolean(req.body.isRead) : true;
    const userId = req.user?.id || req.body.installation_id || 'guest_user';

    const userReads = memoryReadNotifications.get(userId) || new Set();
    if (isRead) {
      userReads.add(id);
    } else {
      userReads.delete(id);
    }
    memoryReadNotifications.set(userId, userReads);

    if (supabase) {
      try {
        await supabase
          .from('zenemoo_notifications')
          .update({ is_read: isRead })
          .eq('id', id)
          .eq('record_type', 'notification');
      } catch (e) {}
    }

    const mem = memoryNotifications.find((n) => n.id === id);
    if (mem) mem.is_read = isRead;

    invalidatePublicNotifsCache();

    return res.json({
      success: true,
      message: `Notification marked as ${isRead ? 'read' : 'unread'}.`,
    });
  } catch (err) {
    next(err);
  }
};

/**
 * 5. PUT /api/notifications/admin/read-all or PUT /api/notifications/read-all
 * Mark all notifications as read in a single bulk server-side operation
 */
export const markAllNotificationsAsRead = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.body.installation_id || 'guest_user';
    let updatedCount = 0;

    if (supabase) {
      try {
        const { count, error } = await supabase
          .from('zenemoo_notifications')
          .update({ is_read: true }, { count: 'exact' })
          .eq('record_type', 'notification')
          .eq('is_read', false);

        if (!error && count !== null) {
          updatedCount = count;
        }
      } catch (e) {}
    }

    const userReads = memoryReadNotifications.get(userId) || new Set();
    memoryNotifications.forEach((n) => {
      n.is_read = true;
      userReads.add(n.id);
    });
    memoryReadNotifications.set(userId, userReads);

    invalidatePublicNotifsCache();

    return res.json({
      success: true,
      message: 'All notifications marked as read.',
      updatedCount,
    });
  } catch (err) {
    next(err);
  }
};

/**
 * 5b. POST /api/notifications/admin/delete-older (or DELETE /api/notifications/admin/cleanup)
 * Admin Safe Permanent Deletion of Old Notifications
 * Strictly restricted to 7, 15, or 30 days retention.
 * Executes a single filtered server-side DELETE with no deleted rows returned to the frontend.
 */
export const deleteOlderNotifications = async (req, res, next) => {
  try {
    const rawDays = req.body?.retentionDays ?? req.query?.retentionDays;
    const retentionDays = parseInt(rawDays, 10);

    // Strict validation: Only explicitly supported retention options allowed
    if (![7, 15, 30].includes(retentionDays)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid retention days. Explicitly supported options are 7, 15, or 30 days.',
      });
    }

    // Precise server-side UTC timestamp cutoff
    const cutoffDate = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000).toISOString();
    let deletedCount = 0;

    if (supabase) {
      try {
        const { count, error } = await supabase
          .from('zenemoo_notifications')
          .delete({ count: 'exact' })
          .eq('record_type', 'notification')
          .lt('created_at', cutoffDate);

        if (error) {
          console.error('[Delete Older Notifications Supabase Error]:', error.message);
          return res.status(500).json({
            success: false,
            message: 'Failed to delete older notifications from database.',
          });
        }

        deletedCount = count !== null ? count : 0;
      } catch (dbErr) {
        console.error('[Delete Older Notifications Exception]:', dbErr);
        return res.status(500).json({
          success: false,
          message: 'Database error occurred during notification cleanup.',
        });
      }
    }

    // Clean memory backup
    for (let i = memoryNotifications.length - 1; i >= 0; i--) {
      if (memoryNotifications[i].created_at && new Date(memoryNotifications[i].created_at) < new Date(cutoffDate)) {
        memoryNotifications.splice(i, 1);
      }
    }

    invalidatePublicNotifsCache();

    return res.json({
      success: true,
      deletedCount,
      retentionDays,
      cutoffDate,
      message: `${deletedCount} notification${deletedCount === 1 ? '' : 's'} older than ${retentionDays} days permanently deleted.`,
    });
  } catch (err) {
    next(err);
  }
};

/**
 * 6. DELETE /api/notifications/:id
 * Delete / hide notification for logged-in user or guest
 */
export const deleteUserNotification = async (req, res, next) => {
  try {
    const { id } = req.params;
    const userId = req.user?.id || 'guest_user';

    const userReads = memoryReadNotifications.get(userId) || new Set();
    userReads.add(id);
    memoryReadNotifications.set(userId, userReads);

    res.json({
      success: true,
      message: 'Notification removed.',
    });
  } catch (err) {
    next(err);
  }
};

/**
 * 7. POST /api/notifications/dispatch (or POST /api/notifications)
 * Central Manual Admin Dispatcher Endpoint
 */
export const createAdminNotification = async (req, res, next) => {
  try {
    const {
      title,
      message,
      notification_type,
      notificationType = 'general',
      target_type,
      targetType = 'broadcast',
      target_id,
      targetId,
      url,
      link,
      notification_url,
      opportunity_id,
    } = req.body;

    const notifTitle = title;
    const notifMsg = message;
    const notifType = notification_type || notificationType || 'general';
    const notifTargetType = target_type || targetType || 'broadcast';
    const notifTargetId = target_id || targetId || null;
    const rawUrl = url || link || notification_url || null;

    if (!notifTitle || !notifMsg) {
      return res.status(400).json({
        success: false,
        message: 'Notification title and message body are required.',
      });
    }

    let finalUrl = null;
    if (rawUrl && typeof rawUrl === 'string' && rawUrl.trim().length > 0) {
      const trimmed = rawUrl.trim();
      // Check dangerous protocols
      if (/^(javascript|data|file|intent|about|vbscript):/i.test(trimmed)) {
        return res.status(400).json({
          success: false,
          message: 'Please enter a valid Zenemoo URL.',
        });
      }

      if (trimmed.startsWith('/')) {
        finalUrl = `https://www.zenemoo.in${trimmed}`;
      } else {
        try {
          const parsed = new URL(trimmed);
          const host = parsed.hostname.toLowerCase();
          if (host === 'www.zenemoo.in' || host === 'zenemoo.in') {
            finalUrl = parsed.href;
          } else {
            return res.status(400).json({
              success: false,
              message: 'Please enter a valid Zenemoo URL.',
            });
          }
        } catch (e) {
          return res.status(400).json({
            success: false,
            message: 'Please enter a valid Zenemoo URL.',
          });
        }
      }
    }

    const dispatchResult = await sendZenemooNotification({
      title: notifTitle,
      message: notifMsg,
      notification_type: notifType,
      target_type: notifTargetType,
      target_id: notifTargetId,
      url: finalUrl,
      opportunity_id,
      sender_email: req.user?.email || 'admin@zenemoo.in',
    });

    invalidatePublicNotifsCache();

    return res.status(201).json({
      success: true,
      message: dispatchResult.summary.formatted_summary,
      notification: dispatchResult.notification,
      summary: dispatchResult.summary,
    });
  } catch (err) {
    next(err);
  }
};

/**
 * 8. DELETE /api/notifications/admin/:id
 * Admin delete global notification entry
 */
export const deleteAdminNotification = async (req, res, next) => {
  try {
    const { id } = req.params;

    if (supabase) {
      try {
        await supabase
          .from('zenemoo_notifications')
          .delete()
          .eq('id', id);
      } catch (e) {}
    }

    const idx = memoryNotifications.findIndex((n) => n.id === id);
    if (idx !== -1) memoryNotifications.splice(idx, 1);

    invalidatePublicNotifsCache();

    res.json({
      success: true,
      message: 'Notification deleted successfully from history.',
    });
  } catch (err) {
    next(err);
  }
};

/**
 * 9. GET /api/notifications/app-version
 * Dynamic App Version & Update Metadata Endpoint
 */
export const getAppVersionInfo = async (req, res, next) => {
  try {
    const platform = req.query.platform || 'android';
    const appType = req.query.app_type || 'zenemoo';

    let manifest = null;
    try {
      const fs = await import('fs');
      const path = await import('path');
      const manifestPath = path.resolve(process.cwd(), '../frontend/public/app/android-release.json');
      const directPath = path.resolve(process.cwd(), 'public/app/android-release.json');
      
      if (fs.existsSync(manifestPath)) {
        manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      } else if (fs.existsSync(directPath)) {
        manifest = JSON.parse(fs.readFileSync(directPath, 'utf8'));
      }
    } catch (e) {}

    const latestVersion = manifest?.version || '2.0.6';
    const latestVersionCode = manifest?.versionCode || 6;
    const releaseNotes = Array.isArray(manifest?.releaseNotes) ? manifest.releaseNotes.join('\n') : (manifest?.releaseNotes || 'Includes new Zenemoo Notification Center with internal scrolling, live alerts, and performance enhancements.');
    const updateUrl = manifest?.apkUrl ? (manifest.apkUrl.startsWith('http') ? manifest.apkUrl : `https://www.zenemoo.in${manifest.apkUrl}`) : 'https://www.zenemoo.in/app/android';

    return res.json({
      success: true,
      data: {
        latest_version: latestVersion,
        latest_version_code: latestVersionCode,
        min_version: manifest?.minimumAndroid || '2.0.0',
        min_version_code: 1,
        release_notes: releaseNotes,
        update_url: updateUrl,
        sha256: manifest?.sha256 || '',
        apk_size: manifest?.apkSize || '17.2 MB',
        release_date: manifest?.releaseDate || '2026-08-21',
        force_update: manifest?.forceUpdate || false,
        platform,
        app_type: appType,
      },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * 10. GET /api/notifications/subscription-status
 * Query if a device installation has an active push notification subscription
 */
export const getSubscriptionStatus = async (req, res, next) => {
  try {
    const { installation_id, platform, app_type } = req.query;

    if (!installation_id) {
      return res.json({
        success: true,
        is_subscribed: false,
        permission_status: 'none',
      });
    }

    let isSubscribed = false;
    let permissionStatus = 'none';

    if (supabase) {
      try {
        let query = supabase
          .from('zenemoo_notifications')
          .select('id, permission_status, is_active, updated_at, created_at')
          .eq('record_type', 'subscription')
          .eq('installation_id', installation_id);

        if (platform) {
          query = query.eq('platform', platform);
        }

        const { data, error } = await query.order('created_at', { ascending: false }).limit(1);

        if (!error && data && data.length > 0) {
          const sub = data[0];
          isSubscribed = sub.is_active === true && sub.permission_status === 'granted';
          permissionStatus = sub.permission_status || (isSubscribed ? 'granted' : 'none');
        }
      } catch (dbErr) {
        console.warn('[getSubscriptionStatus DB error]:', dbErr.message);
      }
    }

    if (!isSubscribed) {
      const memorySub = memorySubscriptions.get(`${platform || 'web'}_${installation_id}`);
      if (memorySub) {
        isSubscribed = memorySub.is_active === true && memorySub.permission_status === 'granted';
        permissionStatus = memorySub.permission_status || (isSubscribed ? 'granted' : 'none');
      }
    }

    return res.json({
      success: true,
      is_subscribed: isSubscribed,
      permission_status: permissionStatus,
    });
  } catch (err) {
    next(err);
  }
};

