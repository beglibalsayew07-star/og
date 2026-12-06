import express from 'express';
import { authenticateToken, requireSuperAdmin } from '../middleware/auth.js';
import {
  getAttendance,
  getAttendanceCourses,
  getStudentAttendanceHistory,
  saveAttendance,
} from '../controllers/attendanceController.js';

const router = express.Router();

router.use(authenticateToken);
router.get('/courses', getAttendanceCourses);
router.get('/', getAttendance);
router.get('/students/:studentId/history', getStudentAttendanceHistory);
router.post('/', requireSuperAdmin, saveAttendance);

export default router;
