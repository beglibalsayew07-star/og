import express from 'express';
import { authenticateToken, requireSuperAdmin } from '../middleware/auth.js';
import {
  createConversation,
  getAdminStats,
  getConversation,
  getConversations,
  getStudents,
  markMessageRead,
  sendMessage,
  updateStudentPresence,
} from '../controllers/messagesController.js';

const router = express.Router();

router.use(authenticateToken);
router.get('/conversations', getConversations);
router.get('/conversations/:id', getConversation);
router.post('/conversations', createConversation);
router.post('/send', sendMessage);
router.put('/:id/read', markMessageRead);
router.get('/students', getStudents);
router.put('/presence', updateStudentPresence);
router.get('/admin/stats', requireSuperAdmin, getAdminStats);

export default router;
