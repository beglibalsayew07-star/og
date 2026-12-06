import { pool } from '../config/database.js';
import { isAdmin } from '../services/academicFeaturesService.js';
import { createBroadcastNotifications } from '../services/materialsNotificationsService.js';

const maximumTitleLength = 200;
const maximumContentLength = 10000;
const maximumCategoryLength = 100;

function parseId(value) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function parsePublicationStatus(value) {
  if (value === undefined) return true;
  if (value === true || value === 1 || value === '1' || value === 'true') return true;
  if (value === false || value === 0 || value === '0' || value === 'false') return false;
  return null;
}

function normalizeAnnouncement(body) {
  const title = typeof body?.title === 'string' ? body.title.trim() : '';
  const contentValue = body?.description ?? body?.content;
  const content = typeof contentValue === 'string' ? contentValue.trim() : '';
  const category = typeof body?.category === 'string' ? body.category.trim() : '';
  const isPublished = parsePublicationStatus(body?.isPublished);
  if (
    !title
    || title.length > maximumTitleLength
    || !content
    || content.length > maximumContentLength
    || !category
    || category.length > maximumCategoryLength
    || isPublished === null
  ) {
    return null;
  }
  return { title, content, category, isPublished };
}

function getSearchQuery(value) {
  return typeof value === 'string' ? value.trim().slice(0, 100) : '';
}

function isSuperAdmin(req) {
  return req.user?.role === 'SUPER_ADMIN';
}

function logRollbackError(error) {
  console.error('ANNOUNCEMENT TRANSACTION ROLLBACK ERROR:', { code: error.code || null });
}

export async function listAnnouncements(req, res) {
  const search = getSearchQuery(req.query.search);
  const unreadOnly = req.query.unread === 'true';
  const searchPattern = `%${search}%`;
  const canManage = isSuperAdmin(req);

  try {
    const [announcements] = await pool.execute(
      `SELECT announcement.id, announcement.title, announcement.content,
        announcement.category,
        LEFT(announcement.content, 320) AS excerpt,
        announcement.created_at AS createdAt,
        announcement.updated_at AS updatedAt,
        announcement.is_published AS isPublished,
        author.name AS authorName,
        (announcement_read.user_id IS NOT NULL) AS isRead
      FROM announcements AS announcement
      LEFT JOIN users AS author ON author.id = announcement.author_id
      LEFT JOIN announcement_reads AS announcement_read
        ON announcement_read.announcement_id = announcement.id AND announcement_read.user_id = ?
      WHERE (? = 1 OR announcement.is_published = 1)
        AND (? = '' OR announcement.title LIKE ? OR announcement.content LIKE ? OR announcement.category LIKE ?)
        AND (? = 0 OR announcement_read.user_id IS NULL)
      ORDER BY announcement.created_at DESC, announcement.id DESC
      LIMIT 100`,
      [req.user.id, canManage ? 1 : 0, search, searchPattern, searchPattern, searchPattern, unreadOnly ? 1 : 0]
    );
    return res.json({ announcements });
  } catch (error) {
    console.error('LOAD ANNOUNCEMENTS ERROR:', { code: error.code || null });
    return res.status(500).json({ message: 'Bildirişler ýüklenmedi.' });
  }
}

export async function getAnnouncement(req, res) {
  const announcementId = parseId(req.params.id);
  if (!announcementId) {
    return res.status(400).json({ message: 'Bildiriş ID-si nädogry.' });
  }

  try {
    const [rows] = await pool.execute(
      `SELECT announcement.id, announcement.title, announcement.content,
        announcement.category, announcement.is_published AS isPublished,
        announcement.created_at AS createdAt,
        announcement.updated_at AS updatedAt,
        author.name AS authorName,
        (announcement_read.user_id IS NOT NULL) AS isRead
      FROM announcements AS announcement
      LEFT JOIN users AS author ON author.id = announcement.author_id
      LEFT JOIN announcement_reads AS announcement_read
        ON announcement_read.announcement_id = announcement.id AND announcement_read.user_id = ?
      WHERE announcement.id = ?
        AND (? = 1 OR announcement.is_published = 1)
      LIMIT 1`,
      [req.user.id, announcementId, isSuperAdmin(req) ? 1 : 0]
    );
    if (!rows.length) return res.status(404).json({ message: 'Bildiriş tapylmady.' });
    return res.json({ announcement: rows[0] });
  } catch (error) {
    console.error('LOAD ANNOUNCEMENT ERROR:', { code: error.code || null });
    return res.status(500).json({ message: 'Bildiriş maglumatlary ýüklenmedi.' });
  }
}

export async function markAnnouncementRead(req, res) {
  const announcementId = parseId(req.params.id);
  if (!announcementId) {
    return res.status(400).json({ message: 'Bildiriş ID-si nädogry.' });
  }

  try {
    const [[announcement]] = await pool.execute(
      `SELECT announcement.id
      FROM announcements AS announcement
      WHERE announcement.id = ? AND (? = 1 OR announcement.is_published = 1)
      LIMIT 1`,
      [announcementId, isSuperAdmin(req) ? 1 : 0]
    );
    if (!announcement) return res.status(404).json({ message: 'Bildiriş tapylmady.' });
    await pool.execute(
      'INSERT IGNORE INTO announcement_reads (announcement_id, user_id) VALUES (?, ?)',
      [announcementId, req.user.id]
    );
    return res.status(204).end();
  } catch (error) {
    console.error('MARK ANNOUNCEMENT READ ERROR:', { code: error.code || null });
    return res.status(500).json({ message: 'Bildiriş okaldy diýip belläp bolmady.' });
  }
}

export async function getAnnouncementReads(req, res) {
  const announcementId = parseId(req.params.id);
  if (!announcementId) return res.status(400).json({ message: 'Bildiriş ID-si nädogry.' });
  try {
    const [reads] = await pool.execute(
      `SELECT student.id AS studentId, student.name AS studentName,
        student.student_id AS universityStudentId, announcement_read.read_at AS readAt
      FROM announcement_reads AS announcement_read
      INNER JOIN users AS student ON student.id = announcement_read.user_id
      WHERE announcement_read.announcement_id = ? AND UPPER(student.role) = 'STUDENT'
      ORDER BY announcement_read.read_at DESC, student.id ASC`,
      [announcementId]
    );
    return res.json({ reads });
  } catch (error) {
    console.error('LOAD ANNOUNCEMENT READS ERROR:', { code: error.code || null });
    return res.status(500).json({ message: 'Bildirişi okan talyplaryň sanawy ýüklenmedi.' });
  }
}

export async function createAnnouncement(req, res) {
  const announcement = normalizeAnnouncement(req.body);
  if (!announcement) {
    return res.status(400).json({
      message: `Ady 1-${maximumTitleLength} nyşan, mazmuny 1-${maximumContentLength} nyşan, kategoriýasy bolsa 1-${maximumCategoryLength} nyşan bolmaly.`,
    });
  }

  try {
    const admin = await isAdmin(req.user.id);
    if (!admin) return res.status(403).json({ message: 'Bildiriş döretmek diňe administratorlara rugsat berilýär.' });
    const connection = await pool.getConnection();
    let result;
    try {
      await connection.beginTransaction();
      [result] = await connection.execute(
        `INSERT INTO announcements (title, content, category, is_published, author_id)
        VALUES (?, ?, ?, ?, ?)`,
        [announcement.title, announcement.content, announcement.category, Number(announcement.isPublished), req.user.id]
      );
      if (announcement.isPublished) {
        await createBroadcastNotifications(connection, {
          type: 'announcement',
          title: announcement.title,
          message: announcement.content,
          relatedType: 'announcement',
          relatedId: result.insertId,
        });
      }
      await connection.commit();
    } catch (error) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        logRollbackError(rollbackError);
      }
      throw error;
    } finally {
      connection.release();
    }
    return res.status(201).json({
      announcement: {
        id: result.insertId,
        ...announcement,
        authorName: req.user.name || null,
      },
    });
  } catch (error) {
    console.error('CREATE ANNOUNCEMENT ERROR:', { code: error.code || null });
    return res.status(500).json({ message: 'Bildiriş döredilip bilinmedi.' });
  }
}

export async function updateAnnouncement(req, res) {
  const announcementId = parseId(req.params.id);
  const announcement = normalizeAnnouncement(req.body);
  if (!announcementId) return res.status(400).json({ message: 'Bildiriş ID-si nädogry.' });
  if (!announcement) {
    return res.status(400).json({
      message: `Ady 1-${maximumTitleLength} nyşan, mazmuny 1-${maximumContentLength} nyşan, kategoriýasy bolsa 1-${maximumCategoryLength} nyşan bolmaly.`,
    });
  }

  try {
    const admin = await isAdmin(req.user.id);
    if (!admin) return res.status(403).json({ message: 'Bildirişi üýtgetmek diňe administratorlara rugsat berilýär.' });
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[existing]] = await connection.execute(
        'SELECT announcement.id, announcement.is_published AS isPublished FROM announcements AS announcement WHERE announcement.id = ? LIMIT 1',
        [announcementId]
      );
      if (!existing) {
        await connection.rollback();
        return res.status(404).json({ message: 'Bildiriş tapylmady.' });
      }
      await connection.execute(
        `UPDATE announcements AS announcement
        SET announcement.title = ?, announcement.content = ?, announcement.category = ?,
          announcement.is_published = ?
        WHERE announcement.id = ?`,
        [announcement.title, announcement.content, announcement.category, Number(announcement.isPublished), announcementId]
      );
      if (!Number(existing.isPublished) && announcement.isPublished) {
        await createBroadcastNotifications(connection, {
          type: 'announcement',
          title: announcement.title,
          message: announcement.content,
          relatedType: 'announcement',
          relatedId: announcementId,
        });
      } else if (Number(existing.isPublished) && !announcement.isPublished) {
        await connection.execute(
          `DELETE FROM notifications
          WHERE related_type = 'announcement' AND related_id = ?`,
          [announcementId]
        );
      }
      await connection.commit();
    } catch (error) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        logRollbackError(rollbackError);
      }
      throw error;
    } finally {
      connection.release();
    }
    return res.json({ announcement: { id: announcementId, ...announcement } });
  } catch (error) {
    console.error('UPDATE ANNOUNCEMENT ERROR:', { code: error.code || null });
    return res.status(500).json({ message: 'Bildiriş üýtgedilip bilinmedi.' });
  }
}

export async function deleteAnnouncement(req, res) {
  const announcementId = parseId(req.params.id);
  if (!announcementId) return res.status(400).json({ message: 'Bildiriş ID-si nädogry.' });

  try {
    const admin = await isAdmin(req.user.id);
    if (!admin) return res.status(403).json({ message: 'Bildirişi pozmak diňe administratorlara rugsat berilýär.' });
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.execute(
        `DELETE FROM notifications
        WHERE related_type = 'announcement' AND related_id = ?`,
        [announcementId]
      );
      const [result] = await connection.execute(
        'DELETE FROM announcements WHERE id = ?',
        [announcementId]
      );
      if (!result.affectedRows) {
        await connection.rollback();
        return res.status(404).json({ message: 'Bildiriş tapylmady.' });
      }
      await connection.commit();
    } catch (error) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        logRollbackError(rollbackError);
      }
      throw error;
    } finally {
      connection.release();
    }
    return res.status(204).end();
  } catch (error) {
    console.error('DELETE ANNOUNCEMENT ERROR:', { code: error.code || null });
    return res.status(500).json({ message: 'Bildiriş pozulyp bilinmedi.' });
  }
}
