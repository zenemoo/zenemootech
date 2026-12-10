import express from 'express';
import {
  getPeopleDirectory,
  getPersonFootprint,
  removePersonData,
  upsertPersonSuppression,
  removePersonSuppression,
} from '../controllers/peopleDirectoryController.js';
import { verifyToken, requireRole } from '../middleware/rbacMiddleware.js';

const router = express.Router();

const adminRoles = ['admin', 'super_admin', 'administrator'];
router.use(verifyToken, requireRole(adminRoles));

// Paginated deduplicated directory (Name / Email / Phone search)
router.get('/', getPeopleDirectory);

// On-demand chronological Full View activity timeline for one person
router.get('/footprint', getPersonFootprint);

// Single-record or bulk safe removal / unsubscribe / anonymization
router.post('/remove', removePersonData);

// Do-Not-Contact suppression toggle
router.post('/suppression', upsertPersonSuppression);
router.delete('/suppression/:email', removePersonSuppression);

export default router;
