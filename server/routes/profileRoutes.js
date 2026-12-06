import express from 'express';
import multer from 'multer';
import {
  getProfile,
  updateProfile,
  uploadProfilePicture,
} from '../controllers/profileController.js';
import { authenticateToken } from '../middleware/auth.js';

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 3 * 1024 * 1024 },
});

router.use(authenticateToken);
router.get('/', getProfile);
router.put('/', updateProfile);
router.post('/picture', (req, res, next) => {
  upload.single('profilePicture')(req, res, (error) => {
    if (error instanceof multer.MulterError) {
      return res.status(400).json({
        message: error.code === 'LIMIT_FILE_SIZE'
          ? 'Surat 3 MB-dan uly bolmaly däl.'
          : 'Surat faýlyny ýüklemekde ýalňyşlyk ýüze çykdy.',
      });
    }
    if (error) return next(error);
    return next();
  });
}, uploadProfilePicture);

export default router;
