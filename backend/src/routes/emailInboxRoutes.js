import express from 'express';
import {
  getEmailAddresses,
  addEmailAddress,
  deleteEmailAddress,
  getIncomingEmails,
  getSentEmails,
  getIncomingEmailById,
  updateIncomingEmailState,
  deleteIncomingEmail,
  ingestCloudflareEmail,
  getEmailStorageUsage,
  sendInboxEmail,
  getAttachmentDownload,
  getGlobalContactsDirectory,
} from '../controllers/emailInboxController.js';
import { verifyToken, requireRole, requireEmailAccess } from '../middleware/rbacMiddleware.js';
import { emailSendRateLimiter } from '../middleware/rateLimiter.js';

const router = express.Router();

// Cloudflare Email Routing Worker Ingestion Webhook (Secret Auth Header)
router.post('/webhook/cloudflare', ingestCloudflareEmail);

// Global Contacts Directory (Once-a-day background device cache)
router.get('/directory', verifyToken, requireRole(['admin']), getGlobalContactsDirectory);

// Admin & Authorized Email Inbox Routes (Strictly scoped by assigned_senders in controller)
router.get('/storage-usage', verifyToken, requireEmailAccess, getEmailStorageUsage);
router.get('/inbox', verifyToken, requireEmailAccess, getIncomingEmails);
router.get('/sent', verifyToken, requireEmailAccess, getSentEmails);
router.post('/send', verifyToken, requireEmailAccess, emailSendRateLimiter, sendInboxEmail);
router.post('/reply', verifyToken, requireEmailAccess, emailSendRateLimiter, sendInboxEmail);
router.post('/forward', verifyToken, requireEmailAccess, emailSendRateLimiter, sendInboxEmail);
router.get('/inbox/:id', verifyToken, requireEmailAccess, getIncomingEmailById);
router.patch('/inbox/:id', verifyToken, requireEmailAccess, updateIncomingEmailState);
router.delete('/inbox/:id', verifyToken, requireRole(['admin']), deleteIncomingEmail);

// Admin Zenemoo Email Address Management Routes
router.get('/addresses', verifyToken, requireEmailAccess, getEmailAddresses);
router.post('/addresses', verifyToken, requireRole(['admin']), addEmailAddress);
router.delete('/addresses/:id', verifyToken, requireRole(['admin']), deleteEmailAddress);

// Attachment Route Handlers (Inbox, Sent, History)
router.get('/inbox/:id/attachments/:attachmentId/preview', verifyToken, requireEmailAccess, (req, res, next) => {
  req.query.preview = '1';
  return getAttachmentDownload(req, res, next);
});
router.get('/inbox/:id/attachments/:attachmentId/url', verifyToken, requireEmailAccess, (req, res) => {
  res.json({
    success: true,
    url: `/api/emails/inbox/${encodeURIComponent(req.params.id)}/attachments/${encodeURIComponent(req.params.attachmentId)}`,
    previewUrl: `/api/emails/inbox/${encodeURIComponent(req.params.id)}/attachments/${encodeURIComponent(req.params.attachmentId)}?preview=1`,
    filename: req.params.attachmentId,
  });
});
router.get('/inbox/:id/attachments/:attachmentId', verifyToken, requireEmailAccess, getAttachmentDownload);

router.get('/sent/:id/attachments/:attachmentId/preview', verifyToken, requireEmailAccess, (req, res, next) => {
  req.query.preview = '1';
  return getAttachmentDownload(req, res, next);
});
router.get('/sent/:id/attachments/:attachmentId/url', verifyToken, requireEmailAccess, (req, res) => {
  res.json({
    success: true,
    url: `/api/emails/sent/${encodeURIComponent(req.params.id)}/attachments/${encodeURIComponent(req.params.attachmentId)}`,
    previewUrl: `/api/emails/sent/${encodeURIComponent(req.params.id)}/attachments/${encodeURIComponent(req.params.attachmentId)}?preview=1`,
    filename: req.params.attachmentId,
  });
});
router.get('/sent/:id/attachments/:attachmentId', verifyToken, requireEmailAccess, getAttachmentDownload);

router.get('/history/:id/attachments/:attachmentId/preview', verifyToken, requireEmailAccess, (req, res, next) => {
  req.query.preview = '1';
  return getAttachmentDownload(req, res, next);
});
router.get('/history/:id/attachments/:attachmentId', verifyToken, requireEmailAccess, getAttachmentDownload);

export default router;
