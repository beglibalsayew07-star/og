import express from 'express';
import { authenticateToken } from '../middleware/auth.js';
import { exportUserData, getAISettings, getSettingsData } from '../controllers/settingsController.js';

const router = express.Router();
router.use(authenticateToken);
router.get('/data', getSettingsData);
router.get('/ai', getAISettings);
router.get('/export', exportUserData);

export default router;
