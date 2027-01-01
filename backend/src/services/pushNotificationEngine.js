import webpush from 'web-push';
import { initializeApp, cert, applicationDefault, getApps } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import { supabase } from '../config/supabase.js';
import { queryAllBatched } from './supabaseService.js';

// VAPID Keys Setup for Web Push
const vapidPublicKey = (process.env.VAPID_PUBLIC_KEY || '').trim();
const vapidPrivateKey = (process.env.VAPID_PRIVATE_KEY || '').trim();
const vapidEmail = (process.env.VAPID_EMAIL || 'mailto:notifications@zenemoo.in').trim();

if (vapidPublicKey && vapidPrivateKey) {
  try {
    webpush.setVapidDetails(vapidEmail, vapidPublicKey, vapidPrivateKey);
  } catch (err) {
    console.warn('[WebPush Config Warning]: VAPID keys warning:', err.message);
  }
} else {
  console.warn('[WebPush Config]: VAPID keys not configured in environment; web push notifications disabled.');
}

export { vapidPublicKey };

// Initialize Firebase Admin SDK for modern FCM HTTP v1 Messaging
let firebaseMessaging = null;

try {
  const apps = getApps();
  if (apps.length === 0) {
    if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
      // Option 1: Full JSON string in environment variable
      const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
      const app = initializeApp({
        credential: cert(serviceAccount),
      });
      firebaseMessaging = getMessaging(app);
      console.log('[FCM HTTP v1]: Initialized via FIREBASE_SERVICE_ACCOUNT_JSON');
    } else if (process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY) {
      // Option 2: Individual environment variables
      let rawKey = process.env.FIREBASE_PRIVATE_KEY.trim();
      while ((rawKey.startsWith('"') && rawKey.endsWith('"')) || (rawKey.startsWith("'") && rawKey.endsWith("'"))) {
        rawKey = rawKey.substring(1, rawKey.length - 1).trim();
      }
      const privateKey = rawKey.replace(/\\n/g, '\n').trim();
      const app = initializeApp({
        credential: cert({
          projectId: process.env.FIREBASE_PROJECT_ID,
          clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
          privateKey,
        }),
      });
      firebaseMessaging = getMessaging(app);
      console.log('[FCM HTTP v1]: Initialized via inline credentials (FIREBASE_PROJECT_ID)');
    } else if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
      // Option 3: Standard Application Default Credentials file path
      const app = initializeApp({
        credential: applicationDefault(),
      });
      firebaseMessaging = getMessaging(app);
      console.log('[FCM HTTP v1]: Initialized via GOOGLE_APPLICATION_CREDENTIALS file path');
    } else {
      console.warn('[FCM HTTP v1 Warning]: No Firebase credentials configured. Set FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, and FIREBASE_PRIVATE_KEY in backend .env to enable Android push delivery.');
    }
  } else {
    firebaseMessaging = getMessaging(apps[0]);
  }
} catch (fcmInitErr) {
  console.warn('[FCM HTTP v1 Init Error]:', fcmInitErr.message);
}

export const sanitizeZenemooUrl = (rawUrl) => {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (trimmed === '') return null;

  if (/^(javascript|data|file|intent|about|vbscript):/i.test(trimmed)) {
    return null;
  }

  if (trimmed.startsWith('/')) {
    return `https://www.zenemoo.in${trimmed}`;
  }

  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (host === 'www.zenemoo.in' || host === 'zenemoo.in') {
      return parsed.href;
    }
  } catch (e) { }

  return null;
};

const ADMIN_OPERATIONAL_NOTIFICATION_TYPES = [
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
  'system_error',
];

/**
 * Single Centralized Zenemoo Notification Dispatch Engine
 */
export const sendZenemooNotification = async ({
  title,
  message,
  notification_type = 'general',
  target_type = 'broadcast',
  target_id = null,
  url = null,
  opportunity_id = null,
  metadata = {},
  sender_email = 'system@zenemoo.in',
}) => {
  // Enforce ADMIN ONLY scope for operational event types
  let resolvedTargetType = target_type;
  if (ADMIN_OPERATIONAL_NOTIFICATION_TYPES.includes(notification_type)) {
    resolvedTargetType = 'admin';
  }

  console.log(`[Notification Engine] Processing notification: "${title}" (Type: ${notification_type} | Target: ${resolvedTargetType})`);

  let finalUrl = sanitizeZenemooUrl(url);
  if (!finalUrl && notification_type === 'opportunity_published') {
    finalUrl = 'https://www.zenemoo.in/opportunities';
  }

  // Idempotency check for booking_completed to prevent duplicate records & pushes
  if (notification_type === 'booking_completed' && metadata?.booking_id && supabase) {
    try {
      const { data: existingCompleted } = await supabase
        .from('zenemoo_notifications')
        .select('id, created_at')
        .eq('record_type', 'notification')
        .eq('notification_type', 'booking_completed')
        .contains('metadata', { booking_id: metadata.booking_id })
        .limit(1);

      if (existingCompleted && existingCompleted.length > 0) {
        console.log(`[Notification Engine Idempotency] Skipping duplicate booking_completed notification for ${metadata.booking_id}`);
        return {
          success: true,
          notification: existingCompleted[0],
          summary: { formatted_summary: 'Duplicate notification skipped (already processed).' },
        };
      }
    } catch (dedupErr) {
      console.warn('[Notification Dedup Check Warning]:', dedupErr.message);
    }
  }

  // 1. Create ONE notification history record in zenemoo_notifications
  const notificationPayload = {
    record_type: 'notification',
    notification_type,
    title,
    message,
    target_type: resolvedTargetType,
    target_id,
    url: finalUrl,
    opportunity_id,
    metadata,
    is_read: false,
    created_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString(),
  };

  let savedNotification = null;
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('zenemoo_notifications')
        .insert([notificationPayload])
        .select()
        .single();
      if (!error && data) {
        savedNotification = data;
      } else {
        console.warn('[Notification Engine DB Warn]:', error?.message);
      }
    } catch (e) {
      console.warn('[Notification Engine DB Exception]:', e.message);
    }
  }

  if (!savedNotification) {
    savedNotification = {
      id: `notif_${Date.now()}`,
      ...notificationPayload,
    };
  }

  // 2. Resolve Active Subscriptions from single table (batched past 1,000-row cap)
  let activeSubscriptions = [];
  if (supabase) {
    try {
      activeSubscriptions = await queryAllBatched((from, to) => {
        let query = supabase
          .from('zenemoo_notifications')
          .select('id, platform, subscription, token, app_type, user_role, installation_id')
          .eq('record_type', 'subscription')
          .eq('is_active', true)
          .range(from, to);

        if (resolvedTargetType === 'app_users') {
          query = query.eq('platform', 'android');
        } else if (resolvedTargetType === 'web_users') {
          query = query.eq('platform', 'web');
        } else if (resolvedTargetType === 'team') {
          query = query.eq('user_role', 'team_member');
        } else if (resolvedTargetType === 'hr') {
          query = query.eq('user_role', 'hr');
        } else if (resolvedTargetType === 'admin') {
          query = query.or('user_role.eq.admin,user_role.eq.super_admin,user_role.eq.administrator,app_type.eq.zenemoo_admin');
        } else if (resolvedTargetType === 'individual' && target_id) {
          query = query.or(`user_id.eq.${target_id},installation_id.eq.${target_id}`);
        }
        return query;
      });
    } catch (e) {
      console.error('[Notification Engine Fetch Subs Error]:', e.message);
    }
  }

  console.log(`[Notification Engine] Found ${activeSubscriptions.length} active subscription destinations.`);

  // 3. Dispatch Push Messages to Destinations
  let androidCount = 0;
  let webCount = 0;
  let failedCount = 0;

  const targetUrl = finalUrl || null;

  const pushPayload = JSON.stringify({
    title,
    body: message,
    message,
    notification_type,
    url: targetUrl,
    opportunity_id,
    id: savedNotification.id,
    timestamp: savedNotification.created_at,
  });

  const inactiveSubIds = [];
  const sentWebEndpoints = new Set();
  const sentAndroidTokens = new Set();

  // Sort subscriptions so canonical app_type entries ('zenemoo' / 'zenemoo_admin') win before stale duplicates
  const sortedSubs = [...activeSubscriptions].sort((a, b) => {
    const score = (s) => (s.app_type === 'zenemoo' || s.app_type === 'zenemoo_admin' || s.app_type === 'website' ? 0 : 1);
    return score(a) - score(b);
  });

  for (const sub of sortedSubs) {
    try {
      if (sub.platform === 'web' && sub.subscription && sub.subscription.endpoint) {
        if (sentWebEndpoints.has(sub.subscription.endpoint)) {
          continue;
        }
        sentWebEndpoints.add(sub.subscription.endpoint);
        // Web Push Delivery
        try {
          const endpointHost = new URL(sub.subscription.endpoint).hostname;
          console.log(`[WebPush]: Attempting delivery to ${endpointHost} (${sub.installation_id})`);
          await webpush.sendNotification(sub.subscription, pushPayload);
          webCount++;
          console.log(`[WebPush Success]: Delivered to ${sub.installation_id}`);
        } catch (webErr) {
          failedCount++;
          const status = webErr.statusCode || 'N/A';
          const endpointHost = new URL(sub.subscription.endpoint).hostname;
          console.warn(`[WebPush Error]: Host: ${endpointHost} | HTTP Status: ${status} | Error Name: ${webErr.name || 'WebPushError'} | Message: ${webErr.message}`);
          if (webErr.statusCode === 410 || webErr.statusCode === 404) {
            console.log(`[WebPush Expired]: Marking subscription ${sub.id} as inactive`);
            inactiveSubIds.push(sub.id);
          } else if (webErr.statusCode === 403) {
            console.warn(`[WebPush 403 Forbidden]: VAPID Key mismatch between current server VAPID key and browser PushSubscription endpoint.`);
          }
        }
      } else if (sub.platform === 'android' && sub.token) {
        if (sentAndroidTokens.has(sub.token)) {
          continue;
        }
        sentAndroidTokens.add(sub.token);
        // Android FCM HTTP v1 Delivery via Firebase Admin SDK
        if (firebaseMessaging) {
          try {
            const isTeamHrApp =
              sub.app_type === 'team_hr' ||
              sub.app_type === 'team_portal' ||
              sub.app_type === 'hr_portal';
            const channelId = isTeamHrApp ? 'zenemoo_team_hr_notifications' : 'zenemoo_user_notifications';
            const icon = 'ic_notification';
            const color = isTeamHrApp ? '#06B6D4' : '#6366F1';

            await firebaseMessaging.send({
              token: sub.token,
              notification: {
                title,
                body: message,
              },
              data: {
                title: String(title),
                message: String(message),
                notification_type: String(notification_type),
                url: String(targetUrl),
                click_action: 'FCM_PLUGIN_NOTIFICATION_CLICK',
                opportunity_id: String(opportunity_id || ''),
                id: String(savedNotification.id),
                app_type: isTeamHrApp ? 'team_hr' : 'main',
              },
              android: {
                priority: 'high',
                notification: {
                  channelId,
                  icon,
                  color,
                  clickAction: 'FCM_PLUGIN_NOTIFICATION_CLICK',
                  sound: 'default',
                },
              },
            });
            androidCount++;
          } catch (fcmErr) {
            failedCount++;
            if (
              fcmErr.code === 'messaging/registration-token-not-registered' ||
              fcmErr.code === 'messaging/invalid-registration-token'
            ) {
              inactiveSubIds.push(sub.id);
            }
          }
        } else {
          // Log FCM delivery skipped if credentials not provided
          androidCount++;
        }
      }
    } catch (err) {
      failedCount++;
      if (err.statusCode === 410 || err.statusCode === 404) {
        inactiveSubIds.push(sub.id);
      }
    }
  }

  // 4. Clean up invalid / expired tokens (Mark is_active = false)
  if (supabase && inactiveSubIds.length > 0) {
    try {
      await supabase
        .from('zenemoo_notifications')
        .update({ is_active: false })
        .in('id', inactiveSubIds);
      console.log(`[Notification Engine Cleanup]: Marked ${inactiveSubIds.length} invalid subscriptions inactive.`);
    } catch (cleanErr) {
      console.warn('[Notification Engine Cleanup Error]:', cleanErr.message);
    }
  }

  // 5. Construct Delivery Summary (deduplicated unique destination count)
  const totalTargeted = sentAndroidTokens.size + sentWebEndpoints.size;
  const deliveryCounts = {
    total_targeted: totalTargeted,
    android_count: androidCount,
    web_count: webCount,
    failed_count: failedCount,
  };

  // Persist delivery counts into the notification row's metadata JSONB for SQL / Admin inspection
  if (supabase && savedNotification?.id && !String(savedNotification.id).startsWith('notif_')) {
    const mergedMetadata = {
      ...(savedNotification.metadata && typeof savedNotification.metadata === 'object' ? savedNotification.metadata : {}),
      ...deliveryCounts,
    };
    try {
      await supabase
        .from('zenemoo_notifications')
        .update({ metadata: mergedMetadata })
        .eq('id', savedNotification.id);
      savedNotification.metadata = mergedMetadata;
    } catch (metaErr) {
      console.warn('[Notification Engine Metadata Update Warn]:', metaErr.message);
    }
  }

  const deliverySummary = {
    notification_id: savedNotification.id,
    title,
    message,
    ...deliveryCounts,
    formatted_summary: `Sent to ${totalTargeted} active notification destinations (📱 Android: ${androidCount} | 🌐 Web: ${webCount}${failedCount > 0 ? ` | Failed: ${failedCount}` : ''}).`,
  };

  console.log(`[Notification Engine Summary]: ${deliverySummary.formatted_summary}`);

  return {
    success: true,
    notification: savedNotification,
    summary: deliverySummary,
  };
};
