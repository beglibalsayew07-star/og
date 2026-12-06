import { randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from '../config/database.js';
import { createBroadcastNotifications } from '../services/materialsNotificationsService.js';

const serverDirectory = path.dirname(fileURLToPath(import.meta.url));
const materialDirectory = path.join(serverDirectory, '..', 'private-uploads', 'study-materials');
const maxFilesPerUpload = 10;
const maxFileSizeMb = Math.min(
  500,
  Math.max(1, Number.parseInt(process.env.STUDY_MATERIAL_MAX_FILE_SIZE_MB, 10) || 50)
);
const maxFileSizeBytes = maxFileSizeMb * 1024 * 1024;
const allowedTypes = {
  '.pdf': { mime: 'application/pdf', kind: 'pdf' },
  '.doc': { mime: 'application/msword', kind: 'ole' },
  '.docx': { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', kind: 'docx' },
  '.ppt': { mime: 'application/vnd.ms-powerpoint', kind: 'ole' },
  '.pptx': { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', kind: 'pptx' },
  '.xls': { mime: 'application/vnd.ms-excel', kind: 'ole' },
  '.xlsx': { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', kind: 'xlsx' },
  '.txt': { mime: 'text/plain', kind: 'text' },
  '.jpg': { mime: 'image/jpeg', kind: 'jpeg' },
  '.jpeg': { mime: 'image/jpeg', kind: 'jpeg' },
  '.png': { mime: 'image/png', kind: 'png' },
  '.webp': { mime: 'image/webp', kind: 'webp' },
  '.mp4': { mime: 'video/mp4', kind: 'mp4' },
};

function isSuperAdmin(user) {
  return user?.role === 'SUPER_ADMIN';
}

function parseId(value) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function trimField(value, maxLength) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

function cleanOriginalName(value) {
  const basename = String(value || '').replaceAll('\\', '/').split('/').pop() || '';
  return Array.from(basename)
    .filter((character) => {
      const codePoint = character.codePointAt(0);
      return codePoint >= 0x20 && codePoint !== 0x7f;
    })
    .join('')
    .slice(0, 255);
}

function hasSignature(file, type) {
  const buffer = file.buffer;
  switch (type.kind) {
    case 'pdf':
      return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
    case 'ole':
      return buffer.length >= 8
        && buffer.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))
        && !buffer.includes(Buffer.from('VBA', 'ascii'));
    case 'docx':
    case 'pptx':
    case 'xlsx': {
      if (buffer.subarray(0, 4).toString('hex') !== '504b0304') return false;
      const archiveNames = buffer.toString('latin1');
      const hasContentTypes = archiveNames.includes('[Content_Types].xml');
      if (archiveNames.toLowerCase().includes('vbaproject.bin')) return false;
      const requiredPath = {
        docx: 'word/document.xml',
        pptx: 'ppt/presentation.xml',
        xlsx: 'xl/workbook.xml',
      }[type.kind];
      return hasContentTypes && archiveNames.includes(requiredPath);
    }
    case 'text':
      try {
        const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
        return !text.includes('\0');
      } catch {
        return false;
      }
    case 'jpeg':
      return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    case 'png':
      return buffer.length >= 8
        && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    case 'webp':
      return buffer.length >= 12
        && buffer.toString('ascii', 0, 4) === 'RIFF'
        && buffer.toString('ascii', 8, 12) === 'WEBP';
    case 'mp4':
      return buffer.length >= 12 && buffer.toString('ascii', 4, 8) === 'ftyp';
    default:
      return false;
  }
}

function materialSelectSql({ admin }) {
  return `SELECT material.id, material.title, material.description, material.subject,
      material.category, material.file_name AS fileName, material.file_type AS fileType,
      material.mime_type AS mimeType, material.is_published AS isPublished,
      material.created_at AS createdAt, material.published_at AS publishedAt,
      uploader.id AS uploaderId, uploader.name AS uploaderName,
      (SELECT COUNT(DISTINCT download.user_id) FROM study_material_downloads download
        INNER JOIN users AS downloading_student ON downloading_student.id = download.user_id
        WHERE download.material_id = material.id AND UPPER(downloading_student.role) = 'STUDENT') AS downloadCount
    FROM study_materials AS material
    LEFT JOIN users AS uploader ON uploader.id = material.uploaded_by
    ${admin ? '' : 'WHERE material.is_published = 1'}
    ORDER BY material.created_at DESC, material.id DESC`;
}

export async function listMaterials(req, res) {
  try {
    const [materials] = await pool.query(materialSelectSql({ admin: isSuperAdmin(req.user) }));
    return res.json({ materials });
  } catch (error) {
    console.error('LOAD STUDY MATERIALS ERROR:', { code: error.code || null });
    return res.status(500).json({ message: 'Okuw materiallary ýüklenmedi.' });
  }
}

export async function uploadMaterials(req, res) {
  const files = req.files || [];
  if (!files.length) return res.status(400).json({ message: 'Ýüklemek üçin faýl saýlaň.' });
  if (files.length > maxFilesPerUpload) {
    return res.status(400).json({ message: `Bir gezekde iň köp ${maxFilesPerUpload} faýl saýlap bolýar.` });
  }

  const title = trimField(req.body?.title, 255);
  const description = trimField(req.body?.description, 10000);
  const subject = trimField(req.body?.subject, 150);
  const category = trimField(req.body?.category, 100);
  const isPublished = req.body?.isPublished !== 'false';
  if (!title || !subject || !category) {
    return res.status(400).json({ message: 'Materialyň adyny, dersini we kategoriýasyny dolduryň.' });
  }

  const preparedFiles = files.map((file) => {
    const originalName = cleanOriginalName(file.originalname);
    const extension = path.extname(originalName).toLowerCase();
    const type = allowedTypes[extension];
    if (!type) return { error: 'Bu faýl görnüşini ýüklemek rugsat berilmeýär.' };
    if (file.mimetype && file.mimetype !== 'application/octet-stream' && file.mimetype !== type.mime) {
      return { error: `${originalName}: faýlyň görnüşi bilen MIME maglumatlary gabat gelenok.` };
    }
    if (!hasSignature(file, type)) {
      return { error: `${originalName}: faýlyň mazmuny ýa-da formaty nädogry.` };
    }
    return {
      file,
      type,
      originalName,
      storageKey: `${randomUUID()}${extension}`,
      title: files.length === 1
        ? title
        : `${title} — ${path.basename(originalName, extension)}`.slice(0, 255),
    };
  });
  const invalidFile = preparedFiles.find((file) => file.error);
  if (invalidFile) return res.status(400).json({ message: invalidFile.error });

  const savedPaths = [];
  let connection;
  try {
    await mkdir(materialDirectory, { recursive: true, mode: 0o700 });
    for (const item of preparedFiles) {
      const target = path.join(materialDirectory, item.storageKey);
      await writeFile(target, item.file.buffer, { flag: 'wx', mode: 0o600 });
      savedPaths.push(target);
    }

    connection = await pool.getConnection();
    await connection.beginTransaction();
    const created = [];
    for (const item of preparedFiles) {
      const [result] = await connection.execute(
        `INSERT INTO study_materials
          (title, description, subject, category, file_name, file_type, file_url,
            storage_key, mime_type, uploaded_by, is_published, published_at)
        VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, IF(? = 1, CURRENT_TIMESTAMP, NULL))`,
        [
          item.title,
          description || null,
          subject,
          category,
          item.originalName,
          item.type.mime.split('/').pop().toUpperCase(),
          item.storageKey,
          item.type.mime,
          req.user.id,
          isPublished ? 1 : 0,
          isPublished ? 1 : 0,
        ]
      );
      if (isPublished) {
        await createBroadcastNotifications(connection, {
          type: 'material',
          title: 'Täze okuw materialy',
          message: item.title,
          relatedType: 'material',
          relatedId: result.insertId,
        });
      }
      created.push({ id: result.insertId, title: item.title });
    }
    await connection.commit();
    return res.status(201).json({
      materials: created,
      message: isPublished ? 'Okuw materiallary talyplara çap edildi.' : 'Okuw materiallary garaalama hökmünde ýatda saklandy.',
    });
  } catch (error) {
    if (connection) await connection.rollback();
    await Promise.all(savedPaths.map((filePath) => unlink(filePath).catch((unlinkError) => {
      if (unlinkError.code !== 'ENOENT') console.error('REMOVE FAILED MATERIAL UPLOAD ERROR:', { code: unlinkError.code || null });
    })));
    console.error('UPLOAD STUDY MATERIAL ERROR:', { code: error.code || null });
    return res.status(500).json({ message: 'Okuw materiallaryny ýüklemek başartmady.' });
  } finally {
    connection?.release();
  }
}

export async function updateMaterial(req, res) {
  const materialId = parseId(req.params.id);
  const title = trimField(req.body?.title, 255);
  const description = trimField(req.body?.description, 10000);
  const subject = trimField(req.body?.subject, 150);
  const category = trimField(req.body?.category, 100);
  const isPublished = req.body?.isPublished === true || req.body?.isPublished === 'true';
  if (!materialId) return res.status(400).json({ message: 'Material belgisi nädogry.' });
  if (!title || !subject || !category) {
    return res.status(400).json({ message: 'Materialyň adyny, dersini we kategoriýasyny dolduryň.' });
  }

  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();
    const [rows] = await connection.execute(
      'SELECT id, is_published FROM study_materials WHERE id = ? FOR UPDATE',
      [materialId]
    );
    if (!rows.length) {
      await connection.rollback();
      return res.status(404).json({ message: 'Material tapylmady.' });
    }
    await connection.execute(
      `UPDATE study_materials
      SET title = ?, description = ?, subject = ?, category = ?,
        published_at = CASE
          WHEN ? = 0 THEN NULL
          WHEN is_published = 0 THEN CURRENT_TIMESTAMP
          ELSE published_at
        END,
        is_published = ?
      WHERE id = ?`,
      [title, description || null, subject, category, isPublished ? 1 : 0, isPublished ? 1 : 0, materialId]
    );
    if (!rows[0].is_published && isPublished) {
      await createBroadcastNotifications(connection, {
        type: 'material',
        title: 'Täze okuw materialy',
        message: title,
        relatedType: 'material',
        relatedId: materialId,
      });
    }
    await connection.commit();
    return res.json({ message: 'Material maglumatlary täzelendi.' });
  } catch (error) {
    if (connection) await connection.rollback();
    console.error('UPDATE STUDY MATERIAL ERROR:', { code: error.code || null });
    return res.status(500).json({ message: 'Material maglumatlaryny täzelemek başartmady.' });
  } finally {
    connection?.release();
  }
}

export async function deleteMaterial(req, res) {
  const materialId = parseId(req.params.id);
  if (!materialId) return res.status(400).json({ message: 'Material belgisi nädogry.' });

  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();
    const [rows] = await connection.execute(
      'SELECT storage_key FROM study_materials WHERE id = ? FOR UPDATE',
      [materialId]
    );
    if (!rows.length) {
      await connection.rollback();
      return res.status(404).json({ message: 'Material tapylmady.' });
    }
    await connection.execute(
      'DELETE FROM notifications WHERE related_type = ? AND related_id = ?',
      ['material', materialId]
    );
    await connection.execute('DELETE FROM study_materials WHERE id = ?', [materialId]);
    await connection.commit();
    if (rows[0].storage_key) {
      await unlink(path.join(materialDirectory, path.basename(rows[0].storage_key))).catch((error) => {
        if (error.code !== 'ENOENT') console.error('REMOVE STUDY MATERIAL FILE ERROR:', { code: error.code || null });
      });
    }
    return res.status(204).end();
  } catch (error) {
    if (connection) await connection.rollback();
    console.error('DELETE STUDY MATERIAL ERROR:', { code: error.code || null });
    return res.status(500).json({ message: 'Materialy pozmak başartmady.' });
  } finally {
    connection?.release();
  }
}

export async function getMaterialDownloads(req, res) {
  const materialId = parseId(req.params.id);
  if (!materialId) return res.status(400).json({ message: 'Material belgisi nädogry.' });
  try {
    const [downloads] = await pool.execute(
      `SELECT download.id, student.id AS studentId, student.name AS studentName,
        student.student_id AS universityStudentId, download.downloaded_at AS downloadedAt
      FROM study_material_downloads AS download
      INNER JOIN users AS student ON student.id = download.user_id
      WHERE download.material_id = ? AND UPPER(student.role) = 'STUDENT'
      ORDER BY download.downloaded_at DESC, download.id DESC`,
      [materialId]
    );
    return res.json({ downloads });
  } catch (error) {
    console.error('LOAD STUDY MATERIAL DOWNLOADS ERROR:', { code: error.code || null });
    return res.status(500).json({ message: 'Ýükleme taryhy ýüklenmedi.' });
  }
}

export async function downloadMaterial(req, res) {
  const materialId = parseId(req.params.id);
  if (!materialId) return res.status(400).json({ message: 'Material belgisi nädogry.' });

  try {
    const [rows] = await pool.execute(
      `SELECT id, file_name AS fileName, file_type AS fileType, mime_type AS mimeType,
        storage_key AS storageKey, is_published AS isPublished
      FROM study_materials
      WHERE id = ? AND (? = 1 OR is_published = 1)
      LIMIT 1`,
      [materialId, isSuperAdmin(req.user) ? 1 : 0]
    );
    const material = rows[0];
    if (!material || !material.storageKey) {
      return res.status(404).json({ message: 'Çap edilen material tapylmady.' });
    }

    const storageKey = path.basename(material.storageKey);
    if (!/^[0-9a-f-]{36}\.[a-z0-9]{2,5}$/i.test(storageKey)) {
      console.error('INVALID STUDY MATERIAL STORAGE KEY:', { materialId });
      return res.status(404).json({ message: 'Material faýly tapylmady.' });
    }
    const absolutePath = path.join(materialDirectory, storageKey);
    let downloadLogId = null;
    const removeDownloadRecord = () => {
      if (downloadLogId === null) return;
      const currentId = downloadLogId;
      downloadLogId = null;
      pool.execute('DELETE FROM study_material_downloads WHERE id = ?', [currentId])
        .catch((error) => console.error('REMOVE INCOMPLETE STUDY MATERIAL DOWNLOAD ERROR:', { code: error.code || null }));
    };
    const isPreview = req.query.preview === 'true';
    if (!isPreview && req.user.role === 'STUDENT') {
      const [result] = await pool.execute(
        'INSERT INTO study_material_downloads (material_id, user_id) VALUES (?, ?)',
        [materialId, req.user.id]
      );
      downloadLogId = result.insertId;
    }

    const file = createReadStream(absolutePath);
    file.once('error', (error) => {
      removeDownloadRecord();
      if (error.code === 'ENOENT') {
        if (!res.headersSent) res.status(404).json({ message: 'Material faýly tapylmady.' });
      } else {
        console.error('READ STUDY MATERIAL FILE ERROR:', { code: error.code || null });
        if (!res.headersSent) res.status(500).json({ message: 'Material faýlyny okamak başartmady.' });
        else res.destroy(error);
      }
    });

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', material.mimeType || 'application/octet-stream');
    const canPreviewInline = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'text/plain']
      .includes(material.mimeType);
    res.setHeader(
      'Content-Disposition',
      `${isPreview && canPreviewInline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(material.fileName || 'material')}`
    );
    res.setHeader('Cache-Control', 'private, no-store');
    res.once('close', () => {
      if (!res.writableFinished) removeDownloadRecord();
    });
    file.pipe(res);
  } catch (error) {
    console.error('DOWNLOAD STUDY MATERIAL ERROR:', { code: error.code || null });
    return res.status(500).json({ message: 'Materialy ýüklemek başartmady.' });
  }
}

export const materialUploadLimits = {
  maxFileSizeBytes,
  maxFileSizeMb,
  maxFilesPerUpload,
};
