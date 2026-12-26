import { supabase } from '../config/supabase.js';
import { queryAllBatched } from './supabaseService.js';
import { sendMailViaBrevo } from './emailService.js';
import { isMissingDateOfBirthColumnError } from '../utils/dateOfBirthUtils.js';

export const BIRTHDAY_BANNER_URL =
  'https://res.cloudinary.com/rwoe0mm9/image/upload/c_crop,g_north,w_1344,h_490/w_600,q_auto:good/v1797505015/zenemoo/email-assets/birthday_banner_v1.jpg';

export const BIRTHDAY_CUPCAKE_URL =
  'https://res.cloudinary.com/rwoe0mm9/image/upload/c_crop,g_center,w_820,h_780/w_320,q_auto:good/v1797505011/zenemoo/email-assets/birthday_cupcake_v1.jpg';

// Exact official social media URLs matching frontend/src/components/SocialData.ts (Homepage Footer)
export const OFFICIAL_ZENEMOO_SOCIAL_LINKS = [
  {
    id: 'linkedin',
    label: 'in',
    title: 'LinkedIn',
    url: 'https://www.linkedin.com/company/zenemoo/',
    bgColor: '#0A66C2',
    fontSize: '12px',
  },
  {
    id: 'x',
    label: 'X',
    title: 'X (Twitter)',
    url: 'https://x.com/zenemooofficial',
    bgColor: '#111827',
    fontSize: '12px',
  },
  {
    id: 'instagram',
    label: 'IG',
    title: 'Instagram',
    url: 'https://www.instagram.com/zenemooofficial',
    bgColor: '#E4405F',
    fontSize: '11px',
  },
  {
    id: 'youtube',
    label: 'YT',
    title: 'YouTube',
    url: 'https://www.youtube.com/channel/UCj8ryPiPOeM_HrWqkNsFkTg',
    bgColor: '#FF0000',
    fontSize: '11px',
  },
  {
    id: 'whatsapp',
    label: 'WA',
    title: 'WhatsApp Channel',
    url: 'https://whatsapp.com/channel/0029Vb8VOTHGOj9eWQiiPs08',
    bgColor: '#25D366',
    fontSize: '11px',
  },
];

export const DEFAULT_BIRTHDAY_SETTINGS = {
  id: 'default',
  is_enabled: true,
  sender_name: 'Zenemoo Greetings',
  sender_email: 'greetings@zenemoo.in',
  send_window_start_ist: '00:30',
  send_window_end_ist: '01:30',
  feb29_fallback: '02-28',
  subject_template: 'Happy Birthday, {first_name}! Today is your special day 🎂 — Zenemoo',
  message_template:
    'Wishing you a joyful birthday filled with happiness, good health, and wonderful memories! Thank you for being a valued part of the Zenemoo community — we wish you an amazing year ahead.',
  last_processed_ist_date: null,
};

// In-memory state to ensure ZERO extra DB queries outside the send window or after today's run
let cachedSettings = null;
let cachedSettingsLoadedAt = 0;
let inMemoryLastRunIstDate = null;
let isBirthdayBatchRunning = false;

const SETTINGS_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes

export const invalidateBirthdaySettingsCache = () => {
  cachedSettings = null;
  cachedSettingsLoadedAt = 0;
};

export const getIstDateContext = (now = new Date()) => {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  const parts = {};
  for (const p of formatter.formatToParts(now)) {
    if (p.type !== 'literal') parts[p.type] = p.value;
  }

  const year = Number(parts.year);
  const month = Number(parts.month);
  const day = Number(parts.day);
  const hour = Number(parts.hour === '24' ? '0' : parts.hour);
  const minute = Number(parts.minute);
  const istDateStr = `${parts.year}-${parts.month}-${parts.day}`;
  const hhmm = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  const totalMinutes = hour * 60 + minute;
  const isLeapYear = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

  return {
    year,
    month,
    day,
    hour,
    minute,
    totalMinutes,
    istDateStr,
    hhmm,
    isLeapYear,
  };
};

const parseHhmmToMinutes = (hhmm, fallbackMinutes) => {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim());
  if (!match) return fallbackMinutes;
  const h = Math.min(23, Math.max(0, Number(match[1])));
  const m = Math.min(59, Math.max(0, Number(match[2])));
  return h * 60 + m;
};

const isWithinWindowMinutes = (currentMins, startMins, endMins) => {
  if (startMins <= endMins) {
    return currentMins >= startMins && currentMins <= endMins;
  }
  return currentMins >= startMins || currentMins <= endMins;
};

const escapeHtml = (str = '') =>
  String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export const applyBirthdayPlaceholders = (template = '', fullName = '') => {
  const cleanFull = String(fullName || '').trim() || 'Friend';
  const firstName = cleanFull.split(/\s+/)[0] || 'Friend';
  return String(template || '')
    .replace(/\{first_name\}/gi, firstName)
    .replace(/\{full_name\}/gi, cleanFull)
    .replace(/\{name\}/gi, cleanFull);
};

export const buildBirthdayCardEmailHtml = ({
  fullName = 'Friend',
  messageTemplate = DEFAULT_BIRTHDAY_SETTINGS.message_template,
  senderEmail = DEFAULT_BIRTHDAY_SETTINGS.sender_email,
  year = new Date().getFullYear(),
}) => {
  const cleanFullName = String(fullName || '').trim() || 'Valued Member';
  const firstName = cleanFullName.split(/\s+/)[0] || 'Friend';
  const resolvedMessage = applyBirthdayPlaceholders(
    messageTemplate || DEFAULT_BIRTHDAY_SETTINGS.message_template,
    cleanFullName
  );
  const safeMessageHtml = escapeHtml(resolvedMessage).replace(/\r?\n/g, '<br />');
  const safeFullName = escapeHtml(cleanFullName);
  const safeFirstName = escapeHtml(firstName);
  const safeSenderEmail = escapeHtml(senderEmail || 'greetings@zenemoo.in');

  const socialHtml = OFFICIAL_ZENEMOO_SOCIAL_LINKS.map(
    (s) => `
      <td style="padding:0 5px;">
        <a
          href="${s.url}"
          target="_blank"
          rel="noopener noreferrer"
          title="${escapeHtml(s.title)}"
          style="display:inline-block;width:32px;height:32px;line-height:32px;border-radius:999px;background-color:${s.bgColor};color:#ffffff;font-size:${s.fontSize};font-weight:800;text-align:center;text-decoration:none;"
        >${escapeHtml(s.label)}</a>
      </td>`
  ).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Happy Birthday, ${safeFirstName}!</title>
</head>
<body style="margin:0;padding:0;background-color:#eef2f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1e293b;-webkit-font-smoothing:antialiased;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">
    Today is your special day! Happy Birthday, ${safeFirstName} — wishing you a wonderful year ahead from everyone at Zenemoo.
  </div>

  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#eef2f7" style="background-color:#eef2f7;padding:28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#1b3461" style="max-width:560px;width:100%;background-color:#1b3461;border-radius:16px;padding:16px;box-shadow:0 16px 40px rgba(15,23,42,0.18);">
          <tr>
            <td>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#fbfaf5" style="width:100%;background-color:#fbfaf5;border-radius:10px;overflow:hidden;">

                <!-- Festive Watercolor Balloon & Confetti Header -->
                <tr>
                  <td align="center" bgcolor="#fbfaf5" style="background-color:#fbfaf5;padding:0;line-height:0;font-size:0;">
                    <img
                      src="${BIRTHDAY_BANNER_URL}"
                      alt="Festive Birthday Balloons"
                      width="528"
                      style="display:block;width:100%;max-width:528px;height:auto;border:0;outline:none;text-decoration:none;"
                    />
                  </td>
                </tr>

                <!-- Headline Block -->
                <tr>
                  <td align="center" bgcolor="#fbfaf5" style="background-color:#fbfaf5;padding:8px 28px 4px;">
                    <p style="margin:0 0 6px;font-size:13px;font-weight:500;letter-spacing:0.3px;color:#64748b;">
                      Today is your special day!
                    </p>
                    <h1 style="margin:0 0 6px;font-size:32px;line-height:1.18;font-weight:800;color:#1b3461;letter-spacing:-0.4px;">
                      Happy Birthday
                    </h1>
                    <p style="margin:0;font-size:18px;line-height:1.3;font-weight:700;color:#1e3a6e;">
                      ${safeFullName}
                    </p>
                  </td>
                </tr>

                <!-- Custom Watercolor Birthday Cupcake -->
                <tr>
                  <td align="center" bgcolor="#fbfaf5" style="background-color:#fbfaf5;padding:10px 24px 10px;">
                    <img
                      src="${BIRTHDAY_CUPCAKE_URL}"
                      alt="Zenemoo Birthday Cupcake"
                      width="220"
                      style="display:block;width:220px;max-width:70%;height:auto;margin:0 auto;border:0;outline:none;text-decoration:none;"
                    />
                  </td>
                </tr>

                <!-- Personal Birthday Message -->
                <tr>
                  <td align="center" bgcolor="#fbfaf5" style="background-color:#fbfaf5;padding:6px 34px 22px;">
                    <p style="margin:0 0 18px;font-size:14px;line-height:1.75;color:#334155;max-width:430px;">
                      ${safeMessageHtml}
                    </p>
                    <a
                      href="https://www.zenemoo.in/talent-hub"
                      target="_blank"
                      rel="noopener noreferrer"
                      style="display:inline-block;padding:11px 24px;border-radius:999px;background-color:#1b3461;color:#ffffff;font-size:12px;font-weight:700;letter-spacing:0.4px;text-decoration:none;"
                    >
                      Visit Zenemoo Talent Hub
                    </a>
                  </td>
                </tr>

                <!-- Official Zenemoo Footer Social Icons -->
                <tr>
                  <td align="center" bgcolor="#fbfaf5" style="background-color:#fbfaf5;padding:4px 24px 18px;">
                    <table role="presentation" cellspacing="0" cellpadding="0" border="0" align="center">
                      <tr>${socialHtml}</tr>
                    </table>
                  </td>
                </tr>

                <!-- Brand Info & Copyright Footer -->
                <tr>
                  <td align="center" bgcolor="#fbfaf5" style="background-color:#fbfaf5;padding:0 32px 24px;">
                    <p style="margin:0 0 14px;font-size:11px;line-height:1.5;color:#64748b;">
                      Zenemoo AI &amp; Talent Network &bull; India &bull;
                      <a href="mailto:${safeSenderEmail}" style="color:#1b3461;text-decoration:none;font-weight:600;">${safeSenderEmail}</a>
                    </p>
                    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:380px;">
                      <tr>
                        <td height="1" bgcolor="#e2e8f0" style="height:1px;line-height:1px;font-size:0;">&nbsp;</td>
                      </tr>
                    </table>
                    <p style="margin:12px 0 0;font-size:11px;color:#94a3b8;">
                      &copy; ${year} Zenemoo. All Rights Reserved.
                    </p>
                  </td>
                </tr>

              </table>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
};

export const getBirthdaySettings = async (forceRefresh = false) => {
  const nowMs = Date.now();
  if (!forceRefresh && cachedSettings && nowMs - cachedSettingsLoadedAt < SETTINGS_CACHE_TTL_MS) {
    return cachedSettings;
  }

  if (!supabase) {
    return { ...DEFAULT_BIRTHDAY_SETTINGS };
  }

  try {
    const { data, error } = await supabase
      .from('birthday_automation_settings')
      .select('*')
      .eq('id', 'default')
      .maybeSingle();

    if (!error && data) {
      cachedSettings = { ...DEFAULT_BIRTHDAY_SETTINGS, ...data };
      cachedSettingsLoadedAt = nowMs;
      return cachedSettings;
    }
  } catch (err) {
    console.warn('[Birthday Settings Fetch Warning]:', err.message);
  }

  return { ...DEFAULT_BIRTHDAY_SETTINGS };
};

export const fetchSuppressedEmailSetForList = async (emails = []) => {
  const suppressedSet = new Set();
  const cleanEmails = Array.from(
    new Set(
      (emails || [])
        .map((e) => String(e || '').trim().toLowerCase())
        .filter(Boolean)
    )
  );
  if (!supabase || cleanEmails.length === 0) return suppressedSet;

  try {
    for (let i = 0; i < cleanEmails.length; i += 200) {
      const chunk = cleanEmails.slice(i, i + 200);
      const { data, error } = await supabase
        .from('contact_suppressions')
        .select('email')
        .in('email', chunk);

      if (!error && Array.isArray(data)) {
        for (const row of data) {
          if (row.email) suppressedSet.add(String(row.email).trim().toLowerCase());
        }
      }
    }
  } catch (_) {
    // Graceful fallback if contact_suppressions table is not created yet
  }
  return suppressedSet;
};

/**
 * Fetches ONLY today's birthday candidates via ultra-low-egress RPC (with minimal fallback).
 */
export const getTodaysBirthdayCandidates = async (istCtx = getIstDateContext(), feb29Fallback = '02-28') => {
  if (!supabase) return [];

  const includeFeb29OnFeb28 =
    !istCtx.isLeapYear && istCtx.month === 2 && istCtx.day === 28 && feb29Fallback === '02-28';
  const includeFeb29OnMar1 =
    !istCtx.isLeapYear && istCtx.month === 3 && istCtx.day === 1 && feb29Fallback === '03-01';

  let rows = [];

  // Attempt 1: Targeted Postgres RPC (Zero full-table download!)
  try {
    const { data, error } = await supabase.rpc('get_todays_birthday_candidates', {
      p_month: istCtx.month,
      p_day: istCtx.day,
      p_year: istCtx.year,
      p_include_feb29_on_feb28: includeFeb29OnFeb28,
    });

    if (!error && Array.isArray(data)) {
      rows = data;
      // Optional March 1 fallback support if configured instead of Feb 28
      if (includeFeb29OnMar1) {
        const { data: mar1Data } = await supabase.rpc('get_todays_birthday_candidates', {
          p_month: 2,
          p_day: 29,
          p_year: istCtx.year,
          p_include_feb29_on_feb28: false,
        });
        if (Array.isArray(mar1Data) && mar1Data.length > 0) {
          const seen = new Set(rows.map((r) => String(r.id)));
          mar1Data.forEach((r) => {
            if (!seen.has(String(r.id))) rows.push(r);
          });
        }
      }
    } else if (error) {
      throw error;
    }
  } catch (rpcErr) {
    // Attempt 2: Minimal projection batched fallback if SQL migration RPC is pending
    try {
      let fallbackRegs = [];
      try {
        fallbackRegs = await queryAllBatched((from, to) =>
          supabase
            .from('talent_registrations')
            .select('id, full_name, email, date_of_birth, status')
            .eq('is_archived', false)
            .not('date_of_birth', 'is', null)
            .range(from, to)
        );
      } catch (regErr) {
        if (isMissingDateOfBirthColumnError(regErr)) return [];
        throw regErr;
      }

      const matched = (fallbackRegs || []).filter((r) => {
        const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(r.date_of_birth || ''));
        if (!match) return false;
        const m = Number(match[2]);
        const d = Number(match[3]);
        if (m === istCtx.month && d === istCtx.day) return true;
        if (includeFeb29OnFeb28 && m === 2 && d === 29) return true;
        if (includeFeb29OnMar1 && m === 2 && d === 29) return true;
        return false;
      });

      let logMap = new Map();
      if (matched.length > 0) {
        const matchedIds = matched.map((r) => String(r.id));
        for (let i = 0; i < matchedIds.length; i += 200) {
          const idSlice = matchedIds.slice(i, i + 200);
          const { data: logsData } = await supabase
            .from('birthday_email_logs')
            .select('registration_id, status, sent_at, error_message')
            .eq('sent_year', istCtx.year)
            .in('registration_id', idSlice);

          if (Array.isArray(logsData)) {
            logsData.forEach((l) => logMap.set(String(l.registration_id), l));
          }
        }
      }

      rows = matched.map((r) => {
        const log = logMap.get(String(r.id));
        return {
          id: String(r.id),
          full_name: r.full_name,
          email: r.email,
          date_of_birth: r.date_of_birth,
          member_status: r.status,
          sent_status: log?.status || null,
          sent_at: log?.sent_at || null,
          error_message: log?.error_message || null,
        };
      });
    } catch (fallbackErr) {
      if (!isMissingDateOfBirthColumnError(fallbackErr)) {
        console.warn('[Birthday Candidates Fetch Warning]:', fallbackErr.message);
      }
      return [];
    }
  }

  const suppressedSet = await fetchSuppressedEmailSetForList(rows.map((r) => r.email));

  return rows.map((r) => {
    const cleanEmail = String(r.email || '').trim().toLowerCase();
    const dobMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(r.date_of_birth || ''));
    const birthYear = dobMatch ? Number(dobMatch[1]) : null;
    const turningAge = birthYear ? istCtx.year - birthYear : null;
    const isSuppressed = suppressedSet.has(cleanEmail);

    let effectiveStatus = r.sent_status || 'pending';
    if (!r.sent_status && isSuppressed) {
      effectiveStatus = 'skipped_dnc';
    }

    return {
      ...r,
      email: cleanEmail,
      turning_age: turningAge,
      is_suppressed: isSuppressed,
      effective_status: effectiveStatus,
    };
  });
};

const upsertBirthdayLog = async (payload) => {
  if (!supabase) return;
  try {
    await supabase.from('birthday_email_logs').upsert([payload], {
      onConflict: 'registration_id,sent_year',
    });
  } catch (err) {
    console.warn('[Birthday Log Upsert Warning]:', err.message);
  }
};

export const sendWishToCandidate = async ({
  candidate,
  settings,
  istCtx = getIstDateContext(),
  triggerSource = 'cron',
}) => {
  const cleanEmail = String(candidate.email || '').trim().toLowerCase();
  const fullName = String(candidate.full_name || '').trim() || 'Friend';

  if (candidate.is_suppressed) {
    await upsertBirthdayLog({
      registration_id: String(candidate.id),
      full_name: fullName,
      email: cleanEmail,
      sent_year: istCtx.year,
      sent_ist_date: istCtx.istDateStr,
      status: 'skipped_dnc',
      error_message: 'Suppressed in Do-Not-Contact registry',
      trigger_source: triggerSource,
      sent_at: new Date().toISOString(),
    });
    return { status: 'skipped_dnc' };
  }

  const subject = applyBirthdayPlaceholders(
    settings.subject_template || DEFAULT_BIRTHDAY_SETTINGS.subject_template,
    fullName
  );
  const html = buildBirthdayCardEmailHtml({
    fullName,
    messageTemplate: settings.message_template,
    senderEmail: settings.sender_email || DEFAULT_BIRTHDAY_SETTINGS.sender_email,
    year: istCtx.year,
  });

  try {
    const res = await sendMailViaBrevo({
      sender: {
        email: settings.sender_email || DEFAULT_BIRTHDAY_SETTINGS.sender_email,
        name: settings.sender_name || DEFAULT_BIRTHDAY_SETTINGS.sender_name,
      },
      to: cleanEmail,
      subject,
      html,
      headers: {
        'Reply-To': settings.sender_email || DEFAULT_BIRTHDAY_SETTINGS.sender_email,
      },
    });

    await upsertBirthdayLog({
      registration_id: String(candidate.id),
      full_name: fullName,
      email: cleanEmail,
      sent_year: istCtx.year,
      sent_ist_date: istCtx.istDateStr,
      status: 'sent',
      message_id: res?.messageId || '',
      error_message: '',
      trigger_source: triggerSource,
      sent_at: new Date().toISOString(),
    });

    return { status: 'sent', messageId: res?.messageId || '' };
  } catch (sendErr) {
    const errMsg = sendErr?.message || 'Birthday email send failed';
    await upsertBirthdayLog({
      registration_id: String(candidate.id),
      full_name: fullName,
      email: cleanEmail,
      sent_year: istCtx.year,
      sent_ist_date: istCtx.istDateStr,
      status: 'failed',
      error_message: String(errMsg).slice(0, 400),
      trigger_source: triggerSource,
      sent_at: new Date().toISOString(),
    });
    return { status: 'failed', error: errMsg };
  }
};

/**
 * Runs today's birthday batch.
 * When `respectWindow` is true (Cron mode), executes 0 DB queries outside 12:30 AM - 1:30 AM IST
 * and 0 DB queries after today's run succeeds in memory.
 */
export const runBirthdayEmailAutomationTick = async ({
  respectWindow = true,
  triggerSource = 'cron',
} = {}) => {
  if (!supabase || isBirthdayBatchRunning) {
    return { processed: 0, sent: 0, skippedDnc: 0, failed: 0, skipped: true };
  }

  const istCtx = getIstDateContext();

  if (respectWindow) {
    // Fast RAM check using cached/default window BEFORE touching Supabase
    const windowSrc = cachedSettings || DEFAULT_BIRTHDAY_SETTINGS;
    const startMins = parseHhmmToMinutes(windowSrc.send_window_start_ist, 30); // 00:30 IST
    const endMins = parseHhmmToMinutes(windowSrc.send_window_end_ist, 90); // 01:30 IST

    if (!isWithinWindowMinutes(istCtx.totalMinutes, startMins, endMins)) {
      return { processed: 0, sent: 0, skippedDnc: 0, failed: 0, skipped: true, reason: 'outside_window' };
    }

    if (inMemoryLastRunIstDate === istCtx.istDateStr) {
      return { processed: 0, sent: 0, skippedDnc: 0, failed: 0, skipped: true, reason: 'already_ran_today_ram' };
    }
  }

  isBirthdayBatchRunning = true;
  let processed = 0;
  let sent = 0;
  let skippedDnc = 0;
  let failed = 0;

  try {
    const settings = await getBirthdaySettings(true);

    if (respectWindow) {
      if (!settings.is_enabled) {
        inMemoryLastRunIstDate = istCtx.istDateStr;
        return { processed: 0, sent: 0, skippedDnc: 0, failed: 0, skipped: true, reason: 'disabled' };
      }

      const startMins = parseHhmmToMinutes(settings.send_window_start_ist, 30);
      const endMins = parseHhmmToMinutes(settings.send_window_end_ist, 90);
      if (!isWithinWindowMinutes(istCtx.totalMinutes, startMins, endMins)) {
        return { processed: 0, sent: 0, skippedDnc: 0, failed: 0, skipped: true, reason: 'outside_window' };
      }

      if (settings.last_processed_ist_date === istCtx.istDateStr) {
        inMemoryLastRunIstDate = istCtx.istDateStr;
        return { processed: 0, sent: 0, skippedDnc: 0, failed: 0, skipped: true, reason: 'already_ran_today_db' };
      }
    }

    const candidates = await getTodaysBirthdayCandidates(istCtx, settings.feb29_fallback || '02-28');
    // Skip records already 'sent' or 'skipped_dnc' this year (retries 'failed' if any)
    const pendingCandidates = candidates.filter(
      (c) => c.sent_status !== 'sent' && c.sent_status !== 'skipped_dnc'
    );

    processed = pendingCandidates.length;

    for (let i = 0; i < pendingCandidates.length; i += 1) {
      const result = await sendWishToCandidate({
        candidate: pendingCandidates[i],
        settings,
        istCtx,
        triggerSource,
      });

      if (result.status === 'sent') sent += 1;
      else if (result.status === 'skipped_dnc') skippedDnc += 1;
      else failed += 1;

      // Gentle 250ms spacing to protect Brevo rate limits
      if (i < pendingCandidates.length - 1) {
        await new Promise((r) => setTimeout(r, 250));
      }
    }

    if (failed === 0) {
      try {
        await supabase
          .from('birthday_automation_settings')
          .update({
            last_processed_ist_date: istCtx.istDateStr,
            updated_at: new Date().toISOString(),
          })
          .eq('id', 'default');
      } catch (_) {}

      invalidateBirthdaySettingsCache();
      if (respectWindow) {
        inMemoryLastRunIstDate = istCtx.istDateStr;
      }
    }

    if (processed > 0) {
      console.log(
        `🎂 [Birthday Automation] ${istCtx.istDateStr} (${triggerSource}): sent=${sent}, skippedDnc=${skippedDnc}, failed=${failed}`
      );
    }

    return { processed, sent, skippedDnc, failed, skipped: false, istDate: istCtx.istDateStr };
  } catch (err) {
    console.error('[Birthday Automation Tick Error]:', err.message);
    return { processed, sent, skippedDnc, failed, error: err.message };
  } finally {
    isBirthdayBatchRunning = false;
  }
};
