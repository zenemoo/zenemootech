import { supabaseService } from '../services/supabaseService.js';
import { supabase } from '../config/supabase.js';
import {
  sendMailViaBrevo,
  parseRecipients,
  validateEmail,
  sanitizeHtml,
  extractAttachmentMetadata,
  runFullEmailDiagnostics,
} from '../services/emailService.js';
import { encrypt, decrypt } from '../services/encryptionService.js';
import { sanitizePostgrestExact, sanitizePostgrestFilter } from '../utils/postgrestSanitizer.js';
import { emailR2Service } from '../services/emailR2Service.js';
import {
  resolveCallerSenderPermissions,
  getActiveCompanySenderEmails,
} from '../utils/senderAccessHelper.js';

// Helper for non-hanging async queries with timeout
const withTimeout = (promise, ms = 8000) => {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('Query timed out')), ms)),
  ]);
};

// In-Memory Backup Caches (Fallback if Supabase table is pending creation)
const memoryHistory = [];
const memoryDrafts = [];

const getEmailRoleFlags = (req) => {
  const normalizedRole = String(req.user?.role || '').toLowerCase().trim().replace(/\s+/g, '_');
  const userEmail = String(req.user?.email || '').toLowerCase().trim();
  const isSuperAdmin =
    ['admin', 'super_admin', 'administrator', 'superadmin', 'root'].includes(normalizedRole) ||
    ['mr.prem2006@gmail.com', 'zenemootech@gmail.com', 'contact@zenemoo.in'].includes(userEmail);
  const hasEmailAccess = Boolean(req.user?.email_access || isSuperAdmin || normalizedRole === 'hr' || normalizedRole === 'manager');
  return { normalizedRole, userEmail, isSuperAdmin, hasEmailAccess };
};

// POST /api/email/send - Send email via Brevo SMTP and store AES-256 encrypted log in Supabase
export const sendEmail = async (req, res, next) => {
  try {
    const { sender, from, recipients, to, cc, bcc, subject, html, text, attachments = [] } = req.body;

    const targetRecipients = recipients || to;
    const permissions = await resolveCallerSenderPermissions(req);
    const activeCompanySenders = await getActiveCompanySenderEmails();

    let fromSender = String(sender || from || '').trim().toLowerCase();

    if (permissions.isManager) {
      if (!fromSender) {
        fromSender = permissions.assignedSenders[0] || '';
      }
      if (!fromSender || !permissions.assignedSenders.includes(fromSender)) {
        return res.status(403).json({
          success: false,
          message:
            permissions.assignedSenders.length === 0
              ? 'No sender email addresses have been assigned to your Manager account yet. Contact a Super Admin or Administrator.'
              : `Unauthorized sender email (${fromSender}). You can only send from your assigned company emails.`,
        });
      }
    } else if (permissions.isFullAdmin) {
      if (!fromSender) {
        fromSender = 'contact@zenemoo.in';
      }
      const allowedSet = new Set([
        ...activeCompanySenders,
        'zenemootech@gmail.com',
        ...(permissions.userEmail ? [permissions.userEmail] : []),
      ]);
      if (!allowedSet.has(fromSender)) {
        return res.status(400).json({
          success: false,
          message: `Sender email (${fromSender}) is not registered under Manage Sender Emails.`,
        });
      }
    } else {
      if (!fromSender) {
        fromSender = permissions.assignedSenders[0] || '';
      }
      if (!fromSender || !permissions.assignedSenders.includes(fromSender)) {
        return res.status(403).json({
          success: false,
          message:
            permissions.assignedSenders.length === 0
              ? 'No sender email addresses have been assigned to your account yet. Contact your Administrator.'
              : `Unauthorized sender email (${fromSender}). You can only send from your assigned company emails.`,
        });
      }
    }

    let safeHtml = html ? sanitizeHtml(html) : '';
    if (!safeHtml && text) {
      const escapedText = String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      safeHtml = `<div style="font-family: system-ui, -apple-system, sans-serif; white-space: pre-wrap; line-height: 1.6; color: #1e293b;">${escapedText}</div>`;
    }

    if (!targetRecipients || !subject || !safeHtml) {
      return res.status(400).json({
        success: false,
        message: 'Recipients, subject, and email message content are required.',
      });
    }

    const parsedTo = parseRecipients(targetRecipients);

    if (parsedTo.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Please specify at least one valid recipient email address (e.g. user1@company.com, user2@org.io).',
      });
    }

    const attachmentsMeta = extractAttachmentMetadata(attachments);

    let sendResult;
    try {
      sendResult = await sendMailViaBrevo({
        sender: fromSender,
        recipients: parsedTo,
        cc,
        bcc,
        subject,
        html: safeHtml,
        attachments,
      });

      const currentUserEmail = (req.user?.email || fromSender).toLowerCase();
      const currentUserId = req.user?.id || req.user?.team_member_id || null;

      // Embed account identity inside attachments_meta so it is ALWAYS persisted in Supabase DB
      const safeMeta = Array.isArray(attachmentsMeta) ? [...attachmentsMeta] : [];
      safeMeta.push({
        _sender_account_email: currentUserEmail,
        _sender_account_id: currentUserId,
      });

      // Encrypt sensitive fields before saving to Supabase
      const payload = {
        user_id: currentUserId,
        user_email: currentUserEmail,
        sender: fromSender,
        recipients: encrypt(parsedTo),
        cc: encrypt(parseRecipients(cc)),
        bcc: encrypt(parseRecipients(bcc)),
        subject: encrypt(subject),
        html: encrypt(safeHtml),
        attachments_meta: safeMeta, // Metadata + embedded sender account info
        status: 'sent',
        message_id: sendResult.messageId || `msg_${Date.now()}`,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      let insertedRecord = null;
      try {
        insertedRecord = await supabaseService.insert('email_history', payload);
      } catch (dbErr) {
        console.warn('Supabase email_history insert warning:', dbErr.message);
        if (dbErr.message?.includes('PGRST204') || dbErr.message?.includes('column')) {
          delete payload.user_id;
          delete payload.user_email;
          try {
            insertedRecord = await supabaseService.insert('email_history', payload);
          } catch (_) {}
        }
        if (!insertedRecord) {
          payload.id = `temp_${Date.now()}`;
          insertedRecord = payload;
        }
      }
      memoryHistory.unshift(payload);

      const historyId = String(insertedRecord?.id || sendResult.messageId || `sent_${Date.now()}`);

      // Upload sent body and attachments to private R2
      (async () => {
        try {
          const r2SentBody = await emailR2Service.uploadEmailBody({
            emailId: historyId,
            html: safeHtml,
            text: text || safeHtml.replace(/<[^>]+>/g, ' ').trim(),
            type: 'sent',
          });

          const sentAttachmentsMeta = [];
          if (Array.isArray(attachments) && attachments.length > 0) {
            for (const a of attachments) {
              if (a.content || a.data || a.base64) {
                try {
                  const up = await emailR2Service.uploadAttachment({
                    emailId: historyId,
                    filename: a.filename || a.name,
                    content: a.content || a.data || a.base64,
                    contentType: a.contentType || a.type,
                    type: 'sent',
                  });
                  sentAttachmentsMeta.push({
                    id: a.id || `att_${Date.now()}`,
                    filename: up.filename,
                    contentType: up.contentType,
                    size: up.size,
                    r2_key: up.r2_key,
                  });
                } catch (attErr) {
                  console.warn('[sendEmail R2 Attachment Warning]:', attErr.message);
                }
              }
            }
          }

          if (insertedRecord?.id && supabase) {
            await supabase
              .from('email_history')
              .update({
                storage_provider: 'cloudflare_r2',
                body_html_r2_key: r2SentBody.htmlKey,
                body_text_r2_key: r2SentBody.textKey,
                attachments_r2_prefix: `sent/${emailR2Service.sanitizeId(historyId)}/attachments/`,
                has_attachments: sentAttachmentsMeta.length > 0,
                attachments_meta: sentAttachmentsMeta.length > 0 ? sentAttachmentsMeta : undefined,
                storage_migration_status: 'migrated',
                storage_migrated_at: new Date().toISOString(),
              })
              .eq('id', insertedRecord.id);
          }
        } catch (r2SentErr) {
          console.warn('[sendEmail R2 Upload Warning - Email sent & DB active]:', r2SentErr.message);
        }
      })();

      // Return decrypted response to user UI
      return res.json({
        success: true,
        message: 'Email sent successfully via Brevo SMTP.',
        messageId: sendResult.messageId,
        entry: {
          id: insertedRecord?.id || Date.now(),
          sender: fromSender,
          recipients: parsedTo,
          cc: parseRecipients(cc),
          bcc: parseRecipients(bcc),
          subject,
          html: safeHtml,
          attachments_meta: attachmentsMeta,
          status: 'sent',
          createdAt: new Date().toISOString(),
        },
      });
    } catch (sendErr) {
      console.error('Brevo SMTP Send Error:', sendErr.message);

      const currentUserEmail = (req.user?.email || fromSender).toLowerCase();
      const currentUserId = req.user?.id || req.user?.team_member_id || null;

      const safeMeta = Array.isArray(attachmentsMeta) ? [...attachmentsMeta] : [];
      safeMeta.push({
        _sender_account_email: currentUserEmail,
        _sender_account_id: currentUserId,
      });

      const failedPayload = {
        user_id: currentUserId,
        user_email: currentUserEmail,
        sender: fromSender,
        recipients: encrypt(parsedTo),
        cc: encrypt(parseRecipients(cc)),
        bcc: encrypt(parseRecipients(bcc)),
        subject: encrypt(subject),
        html: encrypt(safeHtml),
        attachments_meta: safeMeta,
        status: 'failed',
        error_message: sendErr.message || 'SMTP Handshake Failed',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      try {
        await supabaseService.insert('email_history', failedPayload);
      } catch (e) {
        failedPayload.id = `temp_${Date.now()}`;
      }
      memoryHistory.unshift(failedPayload);

      return res.status(500).json({
        success: false,
        stage: sendErr.stage || 'SMTP Delivery',
        code: sendErr.code || 'ESMTPFAILED',
        message: sendErr.message || sendErr.error || 'Brevo SMTP delivery failed',
        error: sendErr.error || sendErr.message || 'Brevo SMTP delivery failed',
        response: sendErr.response,
        responseCode: sendErr.responseCode,
        command: sendErr.command,
        suggestion: sendErr.suggestion || 'Verify BREVO_SMTP_KEY in environment variables and sender authorization.',
      });
    }
  } catch (err) {
    next(err);
  }
};

// Helper to clean attachment metadata
const sanitizeAttachmentMeta = (attachmentsMeta) => {
  if (!Array.isArray(attachmentsMeta)) return [];
  return attachmentsMeta
    .filter((a) => a && typeof a === 'object' && !a._sender_account_email && (a.name || a.filename || a.type || a.content || a.size))
    .map((a) => ({
      name: a.name || a.filename || 'attachment',
      filename: a.filename || a.name || 'attachment',
      type: a.type || a.contentType || 'application/octet-stream',
      size: typeof a.size === 'number' ? a.size : 0,
      image: a.image || (a.type?.startsWith('image/') ? 'yes' : 'no'),
      pdf: a.pdf || (a.type === 'application/pdf' ? 'yes' : 'no'),
    }));
};

// GET /api/email/history - Server-side paginated & egress-optimized email history
export const getEmailHistory = async (req, res, next) => {
  try {
    const permissions = await resolveCallerSenderPermissions(req);
    const { userEmail, hasEmailAccess } = getEmailRoleFlags(req);
    const isSuperAdmin = permissions.isFullAdmin;
    const userId = req.user?.id || req.user?.team_member_id;

    if (!hasEmailAccess && !permissions.isManager) {
      return res.json({
        success: true,
        count: 0,
        total: 0,
        page: 1,
        pageSize: 20,
        totalPages: 1,
        hasNext: false,
        hasPrevious: false,
        totalCount: 0,
        sentCount: 0,
        failedCount: 0,
        data: [],
      });
    }

    if (!isSuperAdmin && permissions.assignedSenders.length === 0) {
      return res.json({
        success: true,
        count: 0,
        total: 0,
        page: 1,
        pageSize: 20,
        totalPages: 1,
        hasNext: false,
        hasPrevious: false,
        totalCount: 0,
        sentCount: 0,
        failedCount: 0,
        data: [],
      });
    }

    const {
      page = 1,
      pageSize = 20,
      limit = 20,
      status = 'all',
      search = '',
      dateRange = 'all',
      startDate,
      endDate,
    } = req.query;

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.max(1, Math.min(100, parseInt(pageSize || limit, 10) || 20));
    const from = (pageNum - 1) * limitNum;
    const to = from + limitNum - 1;

    // Lightweight columns for list rows - EXCLUDES heavy 'html' body to optimize Supabase egress
    const LIST_COLUMNS = 'id, user_id, user_email, sender, recipients, cc, bcc, subject, attachments_meta, status, message_id, error_message, created_at, updated_at';

    // Fast Path: Direct Database Range Pagination when no recipient/subject text search is active
    const trimmedSearch = search ? search.trim() : '';

    if (supabase && !trimmedSearch) {
      try {
        let query = supabase.from('email_history').select(LIST_COLUMNS, { count: 'exact' });

        // Role isolation at database level
        if (!isSuperAdmin) {
          query = query.in('sender', permissions.assignedSenders);
        }

        // Status filter at database level
        if (status && status !== 'all') {
          query = query.eq('status', status.toLowerCase());
        }

        // Date range filter at database level
        if (dateRange === 'today') {
          const startOfToday = new Date();
          startOfToday.setHours(0, 0, 0, 0);
          query = query.gte('created_at', startOfToday.toISOString());
        } else if (dateRange === '7days') {
          const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
          query = query.gte('created_at', sevenDaysAgo.toISOString());
        } else if (dateRange === '30days') {
          const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
          query = query.gte('created_at', thirtyDaysAgo.toISOString());
        } else if (dateRange === '90days') {
          const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
          query = query.gte('created_at', ninetyDaysAgo.toISOString());
        } else if (startDate || endDate) {
          if (startDate) query = query.gte('created_at', new Date(startDate).toISOString());
          if (endDate) {
            const endD = new Date(endDate);
            endD.setHours(23, 59, 59, 999);
            query = query.lte('created_at', endD.toISOString());
          }
        }

        // Apply ordering & database range limits (executes in milliseconds)
        query = query.order('created_at', { ascending: false }).range(from, to);

        const { data: dbRows, count: totalCountExact, error } = await withTimeout(query, 5000);

        if (!error && Array.isArray(dbRows)) {
          const total = totalCountExact !== null && totalCountExact !== undefined ? totalCountExact : dbRows.length;
          const totalPages = Math.max(1, Math.ceil(total / limitNum));

          // Decrypt ONLY the 20 rows on the current page
          const paginatedLogs = dbRows.map((log) => {
            const recipients = decrypt(log.recipients, true);
            const cc = decrypt(log.cc, true);
            const bcc = decrypt(log.bcc, true);
            const subject = decrypt(log.subject);
            const realAttachments = sanitizeAttachmentMeta(log.attachments_meta);

            return {
              id: log.id || log.message_id,
              sender: log.sender || 'contact@zenemoo.in',
              recipients: Array.isArray(recipients) ? recipients : [recipients].filter(Boolean),
              cc: Array.isArray(cc) ? cc : [],
              bcc: Array.isArray(bcc) ? bcc : [],
              subject: subject || '(No Subject)',
              attachments_meta: realAttachments,
              hasAttachments: realAttachments.length > 0,
              attachmentsCount: realAttachments.length,
              status: (log.status || 'sent').toLowerCase(),
              messageId: log.message_id || (log.id ? String(log.id) : ''),
              errorMessage: log.error_message || null,
              createdAt: log.created_at || new Date().toISOString(),
            };
          });

          return res.json({
            success: true,
            count: paginatedLogs.length,
            total,
            page: pageNum,
            pageSize: limitNum,
            totalPages,
            hasNext: pageNum < totalPages,
            hasPrevious: pageNum > 1,
            totalCount: total,
            sentCount: total,
            failedCount: 0,
            data: paginatedLogs,
          });
        }
      } catch (dbErr) {
        console.warn('Supabase fast range query note:', dbErr.message);
      }
    }

    // Search Path: Bounded search (capped at 150 rows) only executed when text search is specified
    let dbLogs = [];
    if (supabase && trimmedSearch) {
      try {
        let query = supabase.from('email_history').select(LIST_COLUMNS);
        if (!isSuperAdmin) {
          query = query.in('sender', permissions.assignedSenders);
        }
        if (status && status !== 'all') {
          query = query.eq('status', status.toLowerCase());
        }
        query = query.order('created_at', { ascending: false }).limit(150);
        const { data, error } = await withTimeout(query, 5000);
        if (!error && Array.isArray(data)) {
          dbLogs = data;
        }
      } catch (e) {
        dbLogs = [];
      }
    }

    // Merge with memory history
    const combined = [...dbLogs, ...memoryHistory];
    const seenKeys = new Set();
    const uniqueLogs = [];
    for (const log of combined) {
      const key = log.message_id || (log.id ? String(log.id) : null) || `${log.sender}_${log.created_at}`;
      if (key && !seenKeys.has(key)) {
        seenKeys.add(key);
        uniqueLogs.push(log);
      }
    }

    const accessibleLogs = uniqueLogs.filter((log) => {
      if (isSuperAdmin) return true;
      const logSender = String(log.sender || '').trim().toLowerCase();
      return Boolean(logSender && permissions.assignedSenders.includes(logSender));
    });

    // Decrypt lightweight fields for the bounded list
    let filteredLogs = accessibleLogs.map((log) => {
      const recipients = decrypt(log.recipients, true);
      const cc = decrypt(log.cc, true);
      const bcc = decrypt(log.bcc, true);
      const subject = decrypt(log.subject);
      const realAttachments = sanitizeAttachmentMeta(log.attachments_meta);

      return {
        id: log.id || log.message_id,
        sender: log.sender || 'contact@zenemoo.in',
        recipients: Array.isArray(recipients) ? recipients : [recipients].filter(Boolean),
        cc: Array.isArray(cc) ? cc : [],
        bcc: Array.isArray(bcc) ? bcc : [],
        subject: subject || '(No Subject)',
        attachments_meta: realAttachments,
        hasAttachments: realAttachments.length > 0,
        attachmentsCount: realAttachments.length,
        status: (log.status || 'sent').toLowerCase(),
        messageId: log.message_id || (log.id ? String(log.id) : ''),
        errorMessage: log.error_message || null,
        createdAt: log.created_at || new Date().toISOString(),
      };
    });

    if (status && status !== 'all') {
      filteredLogs = filteredLogs.filter((l) => l.status === status.toLowerCase());
    }

    if (trimmedSearch) {
      const q = trimmedSearch.toLowerCase();
      filteredLogs = filteredLogs.filter((l) => {
        const recsStr = Array.isArray(l.recipients) ? l.recipients.join(' ').toLowerCase() : String(l.recipients || '').toLowerCase();
        const subjStr = String(l.subject || '').toLowerCase();
        const senderStr = String(l.sender || '').toLowerCase();
        const msgIdStr = String(l.messageId || '').toLowerCase();
        return recsStr.includes(q) || subjStr.includes(q) || senderStr.includes(q) || msgIdStr.includes(q);
      });
    }

    const total = filteredLogs.length;
    const totalPages = Math.max(1, Math.ceil(total / limitNum));
    const safePageNum = Math.min(pageNum, totalPages);
    const paginatedData = filteredLogs.slice((safePageNum - 1) * limitNum, safePageNum * limitNum);

    return res.json({
      success: true,
      count: paginatedData.length,
      total,
      page: safePageNum,
      pageSize: limitNum,
      totalPages,
      hasNext: safePageNum < totalPages,
      hasPrevious: safePageNum > 1,
      totalCount: total,
      sentCount: filteredLogs.filter((l) => l.status === 'sent').length,
      failedCount: filteredLogs.filter((l) => l.status === 'failed').length,
      data: paginatedData,
    });
  } catch (err) {
    next(err);
  }
};

// GET /api/email/history/:id - Fetch single decrypted email details with HTML body on demand
export const getEmailHistoryById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const permissions = await resolveCallerSenderPermissions(req);
    const { userEmail, hasEmailAccess } = getEmailRoleFlags(req);
    const isSuperAdmin = permissions.isFullAdmin;
    const userId = req.user?.id || req.user?.team_member_id;

    if (!hasEmailAccess && !permissions.isManager) {
      return res.status(403).json({
        success: false,
        message: 'Access denied: You do not have permission to view email logs.',
      });
    }

    let record = null;

    if (supabase) {
      try {
        const cleanId = sanitizePostgrestExact(id);
        if (cleanId) {
          const { data, error } = await withTimeout(
            supabase
              .from('email_history')
              .select('*')
              .or(`id.eq.${cleanId},message_id.eq.${cleanId}`)
              .maybeSingle(),
            6000
          );
          if (!error && data) {
            record = data;
          }
        }
      } catch (dbErr) {
        console.warn('Supabase fetch email detail note:', dbErr.message);
      }
    }

    if (!record) {
      try {
        record = await withTimeout(supabaseService.selectById('email_history', id), 6000);
      } catch (e) {
        record = null;
      }
    }

    if (!record) {
      record = memoryHistory.find((m) => String(m.id) === String(id) || String(m.message_id) === String(id));
    }

    if (!record) {
      return res.status(404).json({
        success: false,
        message: 'Email history record not found.',
      });
    }

    // Role & Ownership Access Isolation check
    if (!isSuperAdmin) {
      const embeddedMeta = Array.isArray(record.attachments_meta)
        ? record.attachments_meta.find((m) => m && typeof m === 'object' && m._sender_account_email)
        : null;

      const logUserEmail = (record.user_email || embeddedMeta?._sender_account_email || '').toLowerCase();
      const logUserId = String(record.user_id || embeddedMeta?._sender_account_id || '');
      const logSender = String(record.sender || '').trim().toLowerCase();
      const currentUserId = String(userId || '');
      const currentUserEmail = userEmail.toLowerCase();

      const hasAssignedSenderAccess = Boolean(logSender && permissions.assignedSenders.includes(logSender));
      const isOwner =
        (currentUserEmail && logUserEmail === currentUserEmail && permissions.assignedSenders.length === 0) ||
        (currentUserId && currentUserId !== 'null' && logUserId === currentUserId && permissions.assignedSenders.length === 0);

      if (!hasAssignedSenderAccess && !isOwner) {
        return res.status(403).json({
          success: false,
          message: 'Access denied: You are not authorized to view this email log.',
        });
      }
    }

    const recipients = decrypt(record.recipients, true);
    const cc = decrypt(record.cc, true);
    const bcc = decrypt(record.bcc, true);
    const subject = decrypt(record.subject);
    let html = decrypt(record.html) || '';

    // Dual-Read Body: If R2 key exists or storage_provider is cloudflare_r2, read from R2 with fallback
    const r2HtmlKey = record.body_html_r2_key || (record.storage_provider === 'cloudflare_r2' ? `sent/${record.id}/body.html` : null);
    if (r2HtmlKey) {
      try {
        const { body_html } = await emailR2Service.getEmailBodyWithFallback({
          htmlKey: r2HtmlKey,
          fallbackHtml: html,
        });
        if (body_html) html = body_html;
      } catch (r2Err) {
        console.warn('[getEmailHistoryById] Dual-read fallback to Supabase:', r2Err.message);
      }
    }

    const realAttachments = sanitizeAttachmentMeta(record.attachments_meta);

    const decryptedRecord = {
      id: record.id || record.message_id,
      sender: record.sender || 'contact@zenemoo.in',
      recipients: Array.isArray(recipients) ? recipients : [recipients].filter(Boolean),
      cc: Array.isArray(cc) ? cc : [],
      bcc: Array.isArray(bcc) ? bcc : [],
      subject: subject || '(No Subject)',
      html: html || '',
      attachments_meta: realAttachments,
      hasAttachments: realAttachments.length > 0,
      storage_provider: record.storage_provider || 'supabase',
      storage_migration_status: record.storage_migration_status || 'pending',
      status: record.status || 'sent',
      messageId: record.message_id || String(record.id || ''),
      errorMessage: record.error_message || null,
      createdAt: record.created_at || new Date().toISOString(),
      updatedAt: record.updated_at || record.created_at || new Date().toISOString(),
    };

    return res.json({
      success: true,
      data: decryptedRecord,
    });
  } catch (err) {
    next(err);
  }
};

// DELETE /api/email/history/:id - Permanent deletion from R2 storage and Supabase database
export const deleteEmailHistory = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { userEmail, isSuperAdmin } = getEmailRoleFlags(req);
    const userId = req.user?.id || req.user?.team_member_id;

    // 1. Fetch record first to check authorization and retrieve R2 keys
    let record = null;
    if (supabase) {
      try {
        const cleanId = sanitizePostgrestExact(id);
        if (cleanId) {
          const { data } = await supabase.from('email_history').select('*').or(`id.eq.${cleanId},message_id.eq.${cleanId}`).maybeSingle();
          if (data) record = data;
        }
      } catch (_) {}
    }
    if (!record) {
      record = memoryHistory.find((m) => String(m.id) === String(id) || String(m.message_id) === String(id));
    }

    if (!record) {
      return res.status(404).json({ success: false, message: 'Email history record not found.' });
    }

    // 2. Authorization check
    if (!isSuperAdmin) {
      const logUserEmail = (record.user_email || '').toLowerCase();
      const logUserId = String(record.user_id || '');
      const currentUserId = String(userId || '');
      const currentUserEmail = userEmail.toLowerCase();
      const isOwner =
        (currentUserEmail && logUserEmail === currentUserEmail) ||
        (currentUserId && currentUserId !== 'null' && logUserId === currentUserId);
      if (!isOwner) {
        return res.status(403).json({ success: false, message: 'Access denied: You are not authorized to delete this email history record.' });
      }
    }

    // 3. Collect extra attachment keys
    const extraKeys = [];
    if (Array.isArray(record.attachments_meta)) {
      record.attachments_meta.forEach((a) => {
        if (a && a.r2_key) extraKeys.push(a.r2_key);
      });
    }

    const cleanId = emailR2Service.sanitizeId(record.id || id);

    // 4. Delete all R2 objects first & verify cleanup
    try {
      const r2Cleaned = await emailR2Service.deleteEmailObjects({
        emailId: cleanId,
        type: 'sent',
        extraPrefixes: [`scheduled/${cleanId}/`],
        extraKeys,
      });

      if (!r2Cleaned) {
        return res.status(500).json({
          success: false,
          message: 'Failed to clean up Cloudflare R2 storage objects. Supabase sent email record was preserved for retry.',
        });
      }
    } catch (r2Err) {
      console.error('[Delete Sent Email R2 Error]:', r2Err.message);
      return res.status(500).json({
        success: false,
        message: `R2 cleanup error: ${r2Err.message}. Supabase sent record was preserved.`,
      });
    }

    // 5. Delete from Supabase only after R2 cleanup succeeds
    if (supabase && record.id) {
      try {
        await supabase.from('email_history').delete().eq('id', record.id);
      } catch (dbErr) {
        console.error('[Delete Sent Email Supabase Error]:', dbErr.message);
        return res.status(500).json({
          success: false,
          message: `Failed to delete Supabase record: ${dbErr.message}`,
        });
      }
    }

    const idx = memoryHistory.findIndex((m) => String(m.id) === String(id) || String(m.message_id) === String(id));
    if (idx !== -1) memoryHistory.splice(idx, 1);

    return res.json({
      success: true,
      message: 'Sent email and all associated R2 objects permanently deleted.',
    });
  } catch (err) {
    next(err);
  }
};

// GET /api/email/drafts - Fetch encrypted drafts belonging strictly to the current user
export const getEmailDrafts = async (req, res, next) => {
  try {
    const userRole = (req.user?.role || '').toLowerCase();
    const userEmail = (req.user?.email || '').toLowerCase();
    const userId = req.user?.id || req.user?.team_member_id;

    let dbDrafts = [];
    try {
      dbDrafts = await supabaseService.selectAll('email_drafts', 'created_at', false);
    } catch (e) {
      dbDrafts = memoryDrafts;
    }

    if (!Array.isArray(dbDrafts)) dbDrafts = memoryDrafts;

    // Filter drafts strictly by owner
    const userDrafts = dbDrafts.filter((draft) => {
      if (userRole === 'admin') return true;
      const draftEmail = (draft.sender || draft.user_email || '').toLowerCase();
      const draftUserId = draft.user_id || draft.user_email;
      return (
        draftEmail === userEmail ||
        draftUserId === userId ||
        draftUserId === userEmail
      );
    });

    const decryptedDrafts = userDrafts.map((draft) => {
      const recipients = decrypt(draft.recipients, true);
      const cc = decrypt(draft.cc, true);
      const bcc = decrypt(draft.bcc, true);
      const subject = decrypt(draft.subject);
      const html = decrypt(draft.html);

      return {
        id: draft.id,
        sender: draft.sender || 'contact@zenemoo.in',
        recipients: Array.isArray(recipients) ? recipients : [],
        cc: Array.isArray(cc) ? cc : [],
        bcc: Array.isArray(bcc) ? bcc : [],
        subject: subject || '',
        html: html || '',
        attachments_meta: draft.attachments_meta || [],
        createdAt: draft.created_at || new Date().toISOString(),
        updatedAt: draft.updated_at || new Date().toISOString(),
      };
    });

    res.json({
      success: true,
      count: decryptedDrafts.length,
      data: decryptedDrafts,
    });
  } catch (err) {
    next(err);
  }
};

// POST /api/email/drafts - Encrypt and save draft to Supabase
export const saveEmailDraft = async (req, res, next) => {
  try {
    const { id, sender, recipients, cc, bcc, subject, html, attachments = [] } = req.body;
    const userId = req.user?.id || req.user?.team_member_id || null;
    const userEmail = (req.user?.email || sender || 'contact@zenemoo.in').toLowerCase();

    const payload = {
      user_id: userId,
      user_email: userEmail,
      sender: sender || 'contact@zenemoo.in',
      recipients: encrypt(parseRecipients(recipients)),
      cc: encrypt(parseRecipients(cc)),
      bcc: encrypt(parseRecipients(bcc)),
      subject: encrypt(subject || ''),
      html: encrypt(html || ''),
      attachments_meta: extractAttachmentMetadata(attachments),
      updated_at: new Date().toISOString(),
    };

    let draftRecord = null;
    if (id && !String(id).startsWith('temp_')) {
      try {
        draftRecord = await supabaseService.update('email_drafts', id, payload);
      } catch (e) {}
    }

    if (!draftRecord) {
      payload.created_at = new Date().toISOString();
      try {
        draftRecord = await supabaseService.insert('email_drafts', payload);
      } catch (e) {
        payload.id = `temp_${Date.now()}`;
        memoryDrafts.unshift(payload);
        draftRecord = payload;
      }
    }

    res.json({
      success: true,
      message: 'Draft saved successfully to Supabase.',
      draft: {
        id: draftRecord?.id || Date.now(),
        sender: sender || 'contact@zenemoo.in',
        recipients: parseRecipients(recipients),
        cc: parseRecipients(cc),
        bcc: parseRecipients(bcc),
        subject: subject || '',
        html: html || '',
        attachments_meta: extractAttachmentMetadata(attachments),
        updatedAt: new Date().toISOString(),
      },
    });
  } catch (err) {
    next(err);
  }
};

// DELETE /api/email/drafts/:id - Delete draft from Supabase
export const deleteEmailDraft = async (req, res, next) => {
  try {
    const { id } = req.params;
    try {
      await supabaseService.delete('email_drafts', id);
    } catch (e) {
      const idx = memoryDrafts.findIndex((d) => d.id === id);
      if (idx !== -1) memoryDrafts.splice(idx, 1);
    }

    res.json({
      success: true,
      message: 'Draft deleted successfully.',
    });
  } catch (err) {
    next(err);
  }
};

// GET /api/email/diagnose - Production Live Diagnostic Suite
export const runEmailDiagnostics = async (req, res, next) => {
  try {
    const results = await runFullEmailDiagnostics();
    res.json({
      success: true,
      diagnostics: results,
    });
  } catch (err) {
    next(err);
  }
};
