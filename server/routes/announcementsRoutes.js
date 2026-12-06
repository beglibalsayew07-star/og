import express from 'express';
import { authenticateToken, requireSuperAdmin } from '../middleware/auth.js';
import {
  createAnnouncement,
  deleteAnnouncement,
  getAnnouncement,
  getAnnouncementReads,
  listAnnouncements,
  markAnnouncementRead,
  updateAnnouncement,
} from '../controllers/announcementsController.js';

const router = express.Router();

router.use(authenticateToken);
router.get('/', listAnnouncements);
router.post('/', requireSuperAdmin, createAnnouncement);
router.get('/:id/reads', requireSuperAdmin, getAnnouncementReads);
router.get('/:id', getAnnouncement);
router.post('/:id/read', markAnnouncementRead);
router.put('/:id', requireSuperAdmin, updateAnnouncement);
router.delete('/:id', requireSuperAdmin, deleteAnnouncement);

export default router;
