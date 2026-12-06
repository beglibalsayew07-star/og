import express from 'express';
import { authenticateToken, requireSuperAdmin } from '../middleware/auth.js';
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  broadcastAdminNotification,
  getNotificationDelivery,
} from '../services/materialsNotificationsService.js';

const router = express.Router();

router.use(authenticateToken);
router.get('/', listNotifications);
router.put('/read-all', markAllNotificationsRead);
router.post('/broadcast', requireSuperAdmin, broadcastAdminNotification);
router.get('/delivery', requireSuperAdmin, getNotificationDelivery);
router.put('/:id/read', markNotificationRead);

export default router;
