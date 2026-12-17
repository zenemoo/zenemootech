import { Router } from 'express';
import { verifyToken, requireRole } from '../middleware/rbacMiddleware.js';
import { emailSendRateLimiter } from '../middleware/rateLimiter.js';
import {
  getBirthdayOverview,
  updateBirthdaySettings,
  getBirthdayEmailLogs,
  sendTestBirthdayEmail,
  sendIndividualBirthdayWish,
  runBirthdayBatchNow,
} from '../controllers/birthdayController.js';

const router = Router();

router.use(verifyToken, requireRole(['admin']));

router.get('/overview', getBirthdayOverview);
router.put('/settings', updateBirthdaySettings);
router.get('/logs', getBirthdayEmailLogs);
router.post('/send-test', emailSendRateLimiter, sendTestBirthdayEmail);
router.post('/send-individual', emailSendRateLimiter, sendIndividualBirthdayWish);
router.post('/run-now', runBirthdayBatchNow);

export default router;
