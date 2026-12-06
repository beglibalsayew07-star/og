import express from 'express';
import { authenticateToken, requireSuperAdmin } from '../middleware/auth.js';
import { getDashboardSummary, getStudents } from '../controllers/dashboardController.js';

const router = express.Router();

router.get('/stats', authenticateToken, getDashboardSummary);
router.get('/students', authenticateToken, requireSuperAdmin, getStudents);

export default router;
