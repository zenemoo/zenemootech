import express from 'express';
import {
  getApplications,
  getApplicationById,
  checkDuplicateApplication,
  submitApplication,
  updateApplication,
  updateApplicationAnswers,
  deleteApplication,
  resyncApplication,
  resyncOpportunityApplications,
  sendConfirmationEmailEndpoint,
  resendAcceptanceEmailEndpoint,
  getSheetsDiagnostics,
} from '../controllers/opportunityApplicationController.js';
import { applicationRateLimiter } from '../middleware/rateLimiter.js';
import { verifyToken, requireRole } from '../middleware/rbacMiddleware.js';
import { PORTAL_STAFF_ROLES } from '../services/opportunityAssignmentService.js';

const router = express.Router();
const ASSIGNED_PROJECT_ROLES = ['admin', ...PORTAL_STAFF_ROLES];

// Diagnostic Endpoint
router.get('/sheets-diagnostics', verifyToken, requireRole(['admin']), getSheetsDiagnostics);

// Public Applicant Endpoints
router.post('/', applicationRateLimiter, submitApplication);
router.get('/check-duplicate', checkDuplicateApplication);
router.post('/send-confirmation', sendConfirmationEmailEndpoint);

// Protected Admin / Assigned Team & HR Project Review Endpoints
// Non-admins are strictly scoped by opportunity_assignments inside the controller.
router.get('/', verifyToken, requireRole(ASSIGNED_PROJECT_ROLES), getApplications);
router.get('/:id', verifyToken, requireRole(ASSIGNED_PROJECT_ROLES), getApplicationById);
router.put('/:id', verifyToken, requireRole(ASSIGNED_PROJECT_ROLES), updateApplication);
router.patch('/:id/answers', verifyToken, requireRole(ASSIGNED_PROJECT_ROLES), updateApplicationAnswers);
router.post('/:id/resend-acceptance', verifyToken, requireRole(ASSIGNED_PROJECT_ROLES), resendAcceptanceEmailEndpoint);

// Administrative & Assigned Project Deletion and Sheet Resync
router.delete('/:id', verifyToken, requireRole(ASSIGNED_PROJECT_ROLES), deleteApplication);
router.post('/:id/resync', verifyToken, requireRole(ASSIGNED_PROJECT_ROLES), resyncApplication);
router.post('/opportunity/:opportunity_id/resync-all', verifyToken, requireRole(ASSIGNED_PROJECT_ROLES), resyncOpportunityApplications);

export default router;
