import express from 'express';
import multer from 'multer';
import { authenticateToken, requireSuperAdmin } from '../middleware/auth.js';
import {
  deleteMaterial,
  downloadMaterial,
  getMaterialDownloads,
  listMaterials,
  materialUploadLimits,
  updateMaterial,
  uploadMaterials,
} from '../controllers/materialsController.js';

const router = express.Router();
const allowedExtensions = new Set([
  '.pdf', '.doc', '.docx', '.ppt', '.pptx', '.xls', '.xlsx',
  '.txt', '.jpg', '.jpeg', '.png', '.webp', '.mp4',
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: materialUploadLimits.maxFileSizeBytes,
    files: materialUploadLimits.maxFilesPerUpload,
  },
  fileFilter: (req, file, callback) => {
    const extension = file.originalname.split(/[\\/]/).pop().toLowerCase().replace(/^.*(\.[^.]+)$/, '$1');
    if (!allowedExtensions.has(extension)) {
      callback(new Error('Bu faýl görnüşini ýüklemek rugsat berilmeýär.'));
      return;
    }
    callback(null, true);
  },
});

function handleUpload(req, res, next) {
  upload.array('files', materialUploadLimits.maxFilesPerUpload)(req, res, (error) => {
    if (!error) return next();
    if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({
        message: `Her faýlyň göwrümi ${materialUploadLimits.maxFileSizeMb} MB-den geçmeli däl.`,
      });
    }
    if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_COUNT') {
      return res.status(400).json({
        message: `Bir gezekde iň köp ${materialUploadLimits.maxFilesPerUpload} faýl saýlap bolýar.`,
      });
    }
    if (error instanceof multer.MulterError) {
      const messages = {
        LIMIT_UNEXPECTED_FILE: 'Faýl meýdany nädogry ýa-da rugsat edilen faýl sanyndan köp saýlandy.',
        LIMIT_PART_COUNT: 'Ýükleme formasynda rugsat edilmedik maglumat bölekleri bar.',
        LIMIT_FIELD_KEY: 'Ýükleme formasyndaky meýdan ady nädogry.',
        LIMIT_FIELD_VALUE: 'Ýükleme formasyndaky maglumat rugsat edilen ölçegden uly.',
        LIMIT_FIELD_COUNT: 'Ýükleme formasynda rugsat edilmedik meýdanlar bar.',
      };
      return res.status(400).json({
        message: messages[error.code] || 'Faýl maglumatlaryny kabul etmek başartmady.',
      });
    }
    return res.status(400).json({
      message: error.message || 'Faýly kabul etmek başartmady.',
    });
  });
}

router.use(authenticateToken);
router.get('/', listMaterials);
router.get('/:id/download', downloadMaterial);
router.post('/', requireSuperAdmin, handleUpload, uploadMaterials);
router.get('/:id/downloads', requireSuperAdmin, getMaterialDownloads);
router.put('/:id', requireSuperAdmin, updateMaterial);
router.delete('/:id', requireSuperAdmin, deleteMaterial);

export default router;
