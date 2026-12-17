import { supabase } from '../config/supabase.js';
import { sendMailViaBrevo } from '../services/emailService.js';
import {
  DEFAULT_BIRTHDAY_SETTINGS,
  getBirthdaySettings,
  invalidateBirthdaySettingsCache,
  getIstDateContext,
  getTodaysBirthdayCandidates,
  sendWishToCandidate,
  runBirthdayEmailAutomationTick,
  buildBirthdayCardEmailHtml,
  applyBirthdayPlaceholders,
  fetchSuppressedEmailSetForList,
} from '../services/birthdayEmailService.js';

const isMissingTableError = (err) => {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return code === '42P01' || code === 'PGRST205' || msg.includes('does not exist') || msg.includes('schema cache');
};

/**
 * GET /api/admin/birthdays/overview
 * Lightweight overview: settings (1 row), today's birthdays (0-5 rows), and head-only year count.
 */
export const getBirthdayOverview = async (req, res) => {
  try {
    const istCtx = getIstDateContext();
    let migrationPending = false;
    let settings = { ...DEFAULT_BIRTHDAY_SETTINGS };

    if (supabase) {
      const { data: settingsData, error: settingsErr } = await supabase
        .from('birthday_automation_settings')
        .select('*')
        .eq('id', 'default')
        .maybeSingle();

      if (settingsErr) {
        if (isMissingTableError(settingsErr)) {
          migrationPending = true;
        }
      } else if (settingsData) {
        settings = { ...DEFAULT_BIRTHDAY_SETTINGS, ...settingsData };
      }
    }

    const todayCandidates = await getTodaysBirthdayCandidates(
      istCtx,
      settings.feb29_fallback || '02-28'
    );

    let sentThisYearCount = 0;
    if (supabase && !migrationPending) {
      try {
        const { count } = await supabase
          .from('birthday_email_logs')
          .select('id', { count: 'exact', head: true })
          .eq('sent_year', istCtx.year)
          .eq('status', 'sent');
        sentThisYearCount = count || 0;
      } catch (_) {}
    }

    const sentTodayCount = todayCandidates.filter((c) => c.effective_status === 'sent').length;
    const pendingTodayCount = todayCandidates.filter((c) => c.effective_status === 'pending').length;
    const suppressedTodayCount = todayCandidates.filter((c) => c.effective_status === 'skipped_dnc').length;

    return res.json({
      success: true,
      migrationPending,
      todayIstDate: istCtx.istDateStr,
      currentIstTime: istCtx.hhmm,
      settings,
      todayCandidates,
      stats: {
        todayCount: todayCandidates.length,
        sentTodayCount,
        pendingTodayCount,
        suppressedTodayCount,
        sentThisYearCount,
      },
    });
  } catch (err) {
    console.error('[getBirthdayOverview Error]:', err.message);
    return res.status(500).json({ success: false, message: 'Failed to load birthday overview.' });
  }
};

/**
 * PUT /api/admin/birthdays/settings
 */
export const updateBirthdaySettings = async (req, res) => {
  try {
    if (!supabase) {
      return res.status(500).json({ success: false, message: 'Database connection unavailable.' });
    }

    const body = req.body || {};
    const updates = {
      id: 'default',
      updated_at: new Date().toISOString(),
    };

    if (body.is_enabled !== undefined) updates.is_enabled = Boolean(body.is_enabled);
    if (body.sender_name !== undefined) updates.sender_name = String(body.sender_name).trim() || 'Zenemoo Greetings';
    if (body.sender_email !== undefined) updates.sender_email = String(body.sender_email).trim().toLowerCase() || 'greetings@zenemoo.in';
    if (body.send_window_start_ist !== undefined) {
      if (!/^\d{2}:\d{2}$/.test(String(body.send_window_start_ist).trim())) {
        return res.status(400).json({ success: false, message: 'Start window must be HH:MM format (e.g. 00:30).' });
      }
      updates.send_window_start_ist = String(body.send_window_start_ist).trim();
    }
    if (body.send_window_end_ist !== undefined) {
      if (!/^\d{2}:\d{2}$/.test(String(body.send_window_end_ist).trim())) {
        return res.status(400).json({ success: false, message: 'End window must be HH:MM format (e.g. 01:30).' });
      }
      updates.send_window_end_ist = String(body.send_window_end_ist).trim();
    }
    if (body.feb29_fallback !== undefined) {
      updates.feb29_fallback = body.feb29_fallback === '03-01' ? '03-01' : '02-28';
    }
    if (body.subject_template !== undefined) {
      updates.subject_template = String(body.subject_template).trim() || DEFAULT_BIRTHDAY_SETTINGS.subject_template;
    }
    if (body.message_template !== undefined) {
      updates.message_template = String(body.message_template).trim() || DEFAULT_BIRTHDAY_SETTINGS.message_template;
    }

    const { data, error } = await supabase
      .from('birthday_automation_settings')
      .upsert([updates], { onConflict: 'id' })
      .select()
      .maybeSingle();

    if (error) {
      if (isMissingTableError(error)) {
        return res.status(503).json({
          success: false,
          message: 'Please run 20261217_birthday_automation.sql in Supabase SQL Editor first.',
        });
      }
      throw error;
    }

    invalidateBirthdaySettingsCache();

    return res.json({
      success: true,
      message: 'Birthday automation settings saved.',
      settings: { ...DEFAULT_BIRTHDAY_SETTINGS, ...(data || updates) },
    });
  } catch (err) {
    console.error('[updateBirthdaySettings Error]:', err.message);
    return res.status(500).json({ success: false, message: 'Failed to save birthday settings.' });
  }
};

/**
 * GET /api/admin/birthdays/logs?page=1&pageSize=10
 * Server-side paginated delivery log (ultra-low egress).
 */
export const getBirthdayEmailLogs = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const pageSize = Math.max(1, Math.min(50, parseInt(req.query.pageSize, 10) || 10));
    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;

    if (!supabase) {
      return res.json({ success: true, data: [], page, pageSize, total: 0, totalPages: 1 });
    }

    const { data, count, error } = await supabase
      .from('birthday_email_logs')
      .select('id, registration_id, full_name, email, sent_year, sent_ist_date, status, message_id, error_message, trigger_source, sent_at', {
        count: 'exact',
      })
      .order('sent_at', { ascending: false })
      .range(from, to);

    if (error) {
      if (isMissingTableError(error)) {
        return res.json({
          success: true,
          migrationPending: true,
          data: [],
          page,
          pageSize,
          total: 0,
          totalPages: 1,
        });
      }
      throw error;
    }

    const total = count || 0;
    return res.json({
      success: true,
      data: data || [],
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    });
  } catch (err) {
    console.error('[getBirthdayEmailLogs Error]:', err.message);
    return res.status(500).json({ success: false, message: 'Failed to load birthday email history.' });
  }
};

/**
 * POST /api/admin/birthdays/send-test
 */
export const sendTestBirthdayEmail = async (req, res) => {
  try {
    const settings = await getBirthdaySettings(false);
    const body = req.body || {};

    const toEmail = String(body.testEmail || req.user?.email || '').trim().toLowerCase();
    if (!toEmail || !toEmail.includes('@')) {
      return res.status(400).json({ success: false, message: 'Please provide a valid recipient email for the test.' });
    }

    const sampleName = String(body.sampleName || 'Prem Prasad Pradhan').trim();
    const subjectTemplate = body.subject_template || settings.subject_template;
    const messageTemplate = body.message_template || settings.message_template;
    const senderName = body.sender_name || settings.sender_name || 'Zenemoo Greetings';
    const senderEmail = body.sender_email || settings.sender_email || 'greetings@zenemoo.in';

    const istCtx = getIstDateContext();
    const subject = applyBirthdayPlaceholders(subjectTemplate, sampleName);
    const html = buildBirthdayCardEmailHtml({
      fullName: sampleName,
      messageTemplate,
      senderEmail,
      year: istCtx.year,
    });

    const mailRes = await sendMailViaBrevo({
      sender: { email: senderEmail, name: senderName },
      to: toEmail,
      subject,
      html,
      headers: { 'Reply-To': senderEmail },
    });

    return res.json({
      success: true,
      message: `Test birthday greeting sent to ${toEmail}.`,
      messageId: mailRes?.messageId || '',
    });
  } catch (err) {
    console.error('[sendTestBirthdayEmail Error]:', err.message);
    return res.status(500).json({ success: false, message: err.message || 'Failed to send test birthday email.' });
  }
};

/**
 * POST /api/admin/birthdays/send-individual
 */
export const sendIndividualBirthdayWish = async (req, res) => {
  try {
    if (!supabase) {
      return res.status(500).json({ success: false, message: 'Database connection unavailable.' });
    }

    const { registrationId } = req.body || {};
    if (!registrationId) {
      return res.status(400).json({ success: false, message: 'registrationId is required.' });
    }

    const { data: candidate, error } = await supabase
      .from('talent_registrations')
      .select('id, full_name, email, date_of_birth, status')
      .eq('id', registrationId)
      .maybeSingle();

    if (error || !candidate) {
      return res.status(404).json({ success: false, message: 'Member registration not found.' });
    }

    const suppressedSet = await fetchSuppressedEmailSetForList([candidate.email]);
    const isSuppressed = suppressedSet.has(String(candidate.email || '').trim().toLowerCase());
    if (isSuppressed) {
      return res.status(400).json({
        success: false,
        message: 'This email is marked Do-Not-Contact in People Directory.',
      });
    }

    const settings = await getBirthdaySettings(false);
    const istCtx = getIstDateContext();

    const result = await sendWishToCandidate({
      candidate: { ...candidate, is_suppressed: false },
      settings,
      istCtx,
      triggerSource: 'manual',
    });

    if (result.status !== 'sent') {
      return res.status(500).json({
        success: false,
        message: result.error || 'Failed to deliver birthday wish.',
      });
    }

    return res.json({
      success: true,
      message: `Birthday wish sent to ${candidate.full_name} (${candidate.email}).`,
      messageId: result.messageId || '',
    });
  } catch (err) {
    console.error('[sendIndividualBirthdayWish Error]:', err.message);
    return res.status(500).json({ success: false, message: 'Failed to send birthday wish.' });
  }
};

/**
 * POST /api/admin/birthdays/run-now
 */
export const runBirthdayBatchNow = async (req, res) => {
  try {
    const result = await runBirthdayEmailAutomationTick({
      respectWindow: false,
      triggerSource: 'manual',
    });

    return res.json({
      success: true,
      message:
        result.processed === 0
          ? 'No pending birthdays remaining for today.'
          : `Processed ${result.processed} birthday(s): ${result.sent} sent, ${result.skippedDnc} skipped (DNC), ${result.failed} failed.`,
      ...result,
    });
  } catch (err) {
    console.error('[runBirthdayBatchNow Error]:', err.message);
    return res.status(500).json({ success: false, message: 'Failed to process today’s birthday batch.' });
  }
};
