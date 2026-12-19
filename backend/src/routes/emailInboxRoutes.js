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

// Admin Authorized Email Inbox Routes
router.get('/storage-usage', verifyToken, requireRole(['admin']), getEmailStorageUsage);
router.get('/inbox', verifyToken, requireRole(['admin']), getIncomingEmails);
router.get('/sent', verifyToken, requireRole(['admin']), getSentEmails);
router.post('/send', verifyToken, requireRole(['admin']), emailSendRateLimiter, sendInboxEmail);
router.post('/reply', verifyToken, requireRole(['admin']), emailSendRateLimiter, sendInboxEmail);
router.post('/forward', verifyToken, requireRole(['admin']), emailSendRateLimiter, sendInboxEmail);
router.get('/inbox/:id', verifyToken, requireRole(['admin']), getIncomingEmailById);
router.patch('/inbox/:id', verifyToken, requireRole(['admin']), updateIncomingEmailState);
router.delete('/inbox/:id', verifyToken, requireRole(['admin']), deleteIncomingEmail);

// Admin Zenemoo Email Address Management Routes
router.get('/addresses', verifyToken, requireEmailAccess, getEmailAddresses);
router.post('/addresses', verifyToken, requireRole(['admin']), addEmailAddress);
router.delete('/addresses/:id', verifyToken, requireRole(['admin']), deleteEmailAddress);

// Attachment Route Handlers (Inbox, Sent, History)
router.get('/inbox/:id/attachments/:attachmentId/preview', verifyToken, requireRole(['admin']), (req, res, next) => {
  req.query.preview = '1';
  return getAttachmentDownload(req, res, next);
});
router.get('/inbox/:id/attachments/:attachmentId/url', verifyToken, requireRole(['admin']), (req, res) => {
  res.json({
    success: true,
    url: `/api/emails/inbox/${encodeURIComponent(req.params.id)}/attachments/${encodeURIComponent(req.params.attachmentId)}`,
    previewUrl: `/api/emails/inbox/${encodeURIComponent(req.params.id)}/attachments/${encodeURIComponent(req.params.attachmentId)}?preview=1`,
    filename: req.params.attachmentId,
  });
});
router.get('/inbox/:id/attachments/:attachmentId', verifyToken, requireRole(['admin']), getAttachmentDownload);

router.get('/sent/:id/attachments/:attachmentId/preview', verifyToken, requireRole(['admin']), (req, res, next) => {
  req.query.preview = '1';
  return getAttachmentDownload(req, res, next);
});
router.get('/sent/:id/attachments/:attachmentId/url', verifyToken, requireRole(['admin']), (req, res) => {
  res.json({
    success: true,
    url: `/api/emails/sent/${encodeURIComponent(req.params.id)}/attachments/${encodeURIComponent(req.params.attachmentId)}`,
    previewUrl: `/api/emails/sent/${encodeURIComponent(req.params.id)}/attachments/${encodeURIComponent(req.params.attachmentId)}?preview=1`,
    filename: req.params.attachmentId,
  });
});
router.get('/sent/:id/attachments/:attachmentId', verifyToken, requireRole(['admin']), getAttachmentDownload);

router.get('/history/:id/attachments/:attachmentId/preview', verifyToken, requireRole(['admin']), (req, res, next) => {
  req.query.preview = '1';
  return getAttachmentDownload(req, res, next);
});
router.get('/history/:id/attachments/:attachmentId', verifyToken, requireRole(['admin']), getAttachmentDownload);

export default router;
