import { Router } from 'express';
import {
  getActiveLogo,
  uploadOrReplaceLogo,
  uploadOrReplaceWordmark,
  deleteLogo,
  deleteWordmark,
  getLogoSchedules,
  createLogoSchedule,
  updateLogoSchedule,
  deleteLogoSchedule,
} from '../controllers/brandingController.js';
import { upload } from '../middleware/upload.js';
import { verifyToken, requireRole } from '../middleware/rbacMiddleware.js';

const router = Router();

// Public routes to fetch currently active site logo & optional navbar wordmark banner (NEVER 404)
router.get('/active', getActiveLogo);
router.get('/logo', getActiveLogo);
router.get('/', getActiveLogo);

// Protected Admin Routes for scheduled festival/campaign logos & side wordmarks (Zero extra table!)
router.get('/schedules', verifyToken, requireRole(['admin']), getLogoSchedules);
router.post('/schedules', verifyToken, requireRole(['admin']), upload.single('file'), createLogoSchedule);
router.patch('/schedules/:id', verifyToken, requireRole(['admin']), updateLogoSchedule);
router.delete('/schedules/:id', verifyToken, requireRole(['admin']), deleteLogoSchedule);

// Protected Admin Routes for immediate base circular logo
router.post('/logo', verifyToken, requireRole(['admin']), upload.single('file'), uploadOrReplaceLogo);
router.post('/active', verifyToken, requireRole(['admin']), upload.single('file'), uploadOrReplaceLogo);
router.post('/', verifyToken, requireRole(['admin']), upload.single('file'), uploadOrReplaceLogo);

router.put('/logo', verifyToken, requireRole(['admin']), upload.single('file'), uploadOrReplaceLogo);
router.put('/active', verifyToken, requireRole(['admin']), upload.single('file'), uploadOrReplaceLogo);
router.put('/', verifyToken, requireRole(['admin']), upload.single('file'), uploadOrReplaceLogo);

router.delete('/logo', verifyToken, requireRole(['admin']), deleteLogo);
router.delete('/active', verifyToken, requireRole(['admin']), deleteLogo);
router.delete('/', verifyToken, requireRole(['admin']), deleteLogo);

// Protected Admin Routes for Option 1 Side Wordmark Banner (replaces ZENEMOO navbar text cleanly)
router.post('/wordmark', verifyToken, requireRole(['admin']), upload.single('file'), uploadOrReplaceWordmark);
router.put('/wordmark', verifyToken, requireRole(['admin']), upload.single('file'), uploadOrReplaceWordmark);
router.delete('/wordmark', verifyToken, requireRole(['admin']), deleteWordmark);

export default router;
