import { Router } from 'express';
import { uploadMedia, getMedia, updateMedia, deleteMedia } from '../controllers/uploadController.js';
import { upload } from '../middleware/upload.js';
import { verifyToken, requireRole } from '../middleware/rbacMiddleware.js';
import {
  isAdminRole,
  getAssignedOpportunityIdsForUser,
  PORTAL_STAFF_ROLES,
} from '../services/opportunityAssignmentService.js';

const router = Router();

const requireAdminOrAssignedProjectManager = async (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ success: false, message: 'Authentication required.' });
  }
  if (isAdminRole(req.user.role)) {
    return next();
  }
  const roleLower = String(req.user.role || '').toLowerCase();
  if (!PORTAL_STAFF_ROLES.includes(roleLower)) {
    return res.status(403).json({ success: false, message: '403 Access Denied.' });
  }
  const assignedIds = await getAssignedOpportunityIdsForUser(req.user);
  if (!Array.isArray(assignedIds) || assignedIds.length === 0) {
    return res.status(403).json({
      success: false,
      message: '403 Access Denied: Media uploads require administrator privileges or an assigned project.',
    });
  }
  return next();
};

// Public Media View
router.get('/', getMedia);

// Admin & Assigned Project Manager Media Upload
router.post('/', verifyToken, requireAdminOrAssignedProjectManager, upload.single('file'), uploadMedia);
router.post('/upload', verifyToken, requireAdminOrAssignedProjectManager, upload.single('file'), uploadMedia);
router.put('/:id', verifyToken, requireRole(['admin']), upload.single('file'), updateMedia);
router.delete('/:id', verifyToken, requireRole(['admin']), deleteMedia);

export default router;
