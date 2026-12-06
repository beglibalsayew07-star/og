import { pool } from '../config/database.js';
import { getAIServiceInfo } from '../services/aiService.js';

export async function getSettingsData(req, res) {
  try {
    const [rows] = await pool.execute(
      `SELECT COALESCE(SUM(OCTET_LENGTH(m.content)), 0) AS bytes_used
       FROM conversations c
       LEFT JOIN messages m ON m.conversation_id = c.id
       WHERE c.user_id = ?`,
      [req.user.id]
    );
    return res.json({ conversationBytes: Number(rows[0]?.bytes_used || 0) });
  } catch (error) {
    console.error('LOAD SETTINGS DATA ERROR:', error.code || error.message);
    return res.status(500).json({ message: 'Maglumat göwrümini almak başartmady.' });
  }
}

export async function getAISettings(req, res) {
  return res.json({ ...getAIServiceInfo(), availability: 'not_checked' });
}

export async function exportUserData(req, res) {
  try {
    const [users] = await pool.execute(
      `SELECT id, name, email, first_name, last_name, student_id, university_name,
        faculty, department, academic_year, group_name, profile_picture, created_at
       FROM users WHERE id = ? LIMIT 1`,
      [req.user.id]
    );
    if (!users.length) return res.status(404).json({ message: 'Ulanyjy tapylmady.' });

    const [conversations] = await pool.execute(
      `SELECT c.id, c.title, c.language, c.created_at, m.sender, m.content, m.created_at AS message_created_at
       FROM conversations c
       LEFT JOIN messages m ON m.conversation_id = c.id
       WHERE c.user_id = ?
       ORDER BY c.id, m.id`,
      [req.user.id]
    );
    return res.json({
      exportedAt: new Date().toISOString(),
      profile: users[0],
      conversations,
    });
  } catch (error) {
    console.error('EXPORT USER DATA ERROR:', error.code || error.message);
    return res.status(500).json({ message: 'Maglumatlary eksport etmek başartmady.' });
  }
}
