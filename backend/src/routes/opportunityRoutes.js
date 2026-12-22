import express from 'express';
import {
  getOpportunities,
  getAdminOpportunities,
  getAssignedOpportunities,
  getOpportunityAssignments,
  updateOpportunityAssignments,
  getAdminOpportunityById,
  createOpportunity,
  updateOpportunity,
  reorderOpportunity,
  deleteOpportunity,
  getNextProjectCodePreview,
  getOpportunityOgImage,
  getOpportunityShareCard,
  getOpportunityWorkGuide,
} from '../controllers/opportunityController.js';
import { verifyToken, requireRole } from '../middleware/rbacMiddleware.js';
import { PORTAL_STAFF_ROLES } from '../services/opportunityAssignmentService.js';

const router = express.Router();

const ASSIGNED_PROJECT_ROLES = ['admin', ...PORTAL_STAFF_ROLES];

// Public opportunity listing (only active & coming_soon)
router.get('/', getOpportunities);

// Scoped assigned opportunities for logged-in Team/HR/Portal users
router.get('/assigned', verifyToken, requireRole(ASSIGNED_PROJECT_ROLES), getAssignedOpportunities);

// Auto-generated next Project ID preview helper
router.get('/next-code', verifyToken, requireRole(['admin']), getNextProjectCodePreview);

// Public Social Share & Open Graph Card Image generator (Design 2 Minimalist Obsidian)
router.get('/:id/og-image', getOpportunityOgImage);
router.get('/:id/share-card', getOpportunityShareCard);

// Unlisted Project Work Guide (low-egress on-demand endpoint; hidden from public listing & drafts)
router.get('/:id/guide', getOpportunityWorkGuide);

// Admin project assignments endpoints
router.get('/:id/assignments', verifyToken, requireRole(['admin']), getOpportunityAssignments);
router.put('/:id/assignments', verifyToken, requireRole(['admin']), updateOpportunityAssignments);

// Admin & Assigned-Member management endpoints (strictly scoped by opportunity_assignments for non-admins)
router.get('/admin/all', verifyToken, requireRole(['admin']), getAdminOpportunities);
router.get('/admin/:id', verifyToken, requireRole(ASSIGNED_PROJECT_ROLES), getAdminOpportunityById);
router.post('/', verifyToken, requireRole(['admin']), createOpportunity);
router.put('/:id', verifyToken, requireRole(ASSIGNED_PROJECT_ROLES), updateOpportunity);
router.put('/:id/reorder', verifyToken, requireRole(['admin']), reorderOpportunity);
router.delete('/:id', verifyToken, requireRole(ASSIGNED_PROJECT_ROLES), deleteOpportunity);

export default router;
