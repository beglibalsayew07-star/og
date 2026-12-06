import express from 'express';
import { pool } from '../config/database.js';
import { authenticateToken } from '../middleware/auth.js';
import { AIServiceError, generateAIResponse } from '../services/aiService.js';

const router = express.Router();
const supportedLanguages = new Set(['auto', 'tk', 'en', 'ru', 'tr']);
const maxMessageLength = 4000;

router.use(authenticateToken);

router.get('/conversations', async (req, res) => {
  try {
    const [conversations] = await pool.execute(
      `SELECT c.id, c.title, c.language, c.created_at,
        COALESCE(MAX(m.created_at), c.created_at) AS updated_at,
        COUNT(m.id) AS message_count
      FROM conversations c
      LEFT JOIN messages m ON m.conversation_id = c.id
      WHERE c.user_id = ?
      GROUP BY c.id
      ORDER BY updated_at DESC, c.id DESC
      LIMIT 50`,
      [req.user.id]
    );

    return res.json({ conversations });
  } catch (error) {
    console.error('LOAD AI CONVERSATIONS ERROR:', error);
    return res.status(500).json({ message: 'Söhbet taryhy ýüklenmedi.' });
  }
});

router.delete('/conversations', async (req, res) => {
  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();
    await connection.execute(
      `DELETE m FROM messages m
       INNER JOIN conversations c ON c.id = m.conversation_id
       WHERE c.user_id = ?`,
      [req.user.id]
    );
    await connection.execute('DELETE FROM conversations WHERE user_id = ?', [req.user.id]);
    await connection.commit();
    return res.json({ message: 'Söhbet taryhy pozuldy.' });
  } catch (error) {
    if (connection) await connection.rollback();
    console.error('CLEAR AI CONVERSATION HISTORY ERROR:', error.code || error.message);
    return res.status(500).json({ message: 'Söhbet taryhy pozulyp bilinmedi.' });
  } finally {
    connection?.release();
  }
});

router.get('/conversations/:id/messages', async (req, res) => {
  try {
    const [conversations] = await pool.execute(
      'SELECT id FROM conversations WHERE id = ? AND user_id = ?',
      [req.params.id, req.user.id]
    );

    if (!conversations.length) {
      return res.status(404).json({ message: 'Söhbet tapylmady.' });
    }

    const [messages] = await pool.execute(
      'SELECT id, sender, content, created_at FROM messages WHERE conversation_id = ? ORDER BY id ASC',
      [req.params.id]
    );

    return res.json({ messages });
  } catch (error) {
    console.error('LOAD AI MESSAGES ERROR:', error);
    return res.status(500).json({ message: 'Söhbet maglumatlary ýüklenmedi.' });
  }
});

router.delete('/conversations/:id/messages', async (req, res) => {
  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();
    const [conversations] = await connection.execute(
      'SELECT id FROM conversations WHERE id = ? AND user_id = ? FOR UPDATE',
      [req.params.id, req.user.id]
    );

    if (!conversations.length) {
      await connection.rollback();
      return res.status(404).json({ message: 'Söhbet tapylmady.' });
    }

    await connection.execute(
      'DELETE FROM messages WHERE conversation_id = ?',
      [req.params.id]
    );
    await connection.execute(
      "UPDATE conversations SET title = 'Täze söhbet' WHERE id = ?",
      [req.params.id]
    );
    await connection.commit();

    return res.json({ message: 'Söhbet arassalandy.' });
  } catch (error) {
    if (connection) await connection.rollback();
    console.error('CLEAR AI CONVERSATION ERROR:', error);
    return res.status(500).json({ message: 'Söhbet arassalanyp bilinmedi.' });
  } finally {
    connection?.release();
  }
});

router.post('/chat', async (req, res) => {
  const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
  const language = req.body?.language || 'auto';
  const conversationId = req.body?.conversationId || null;
  const saveHistory = req.body?.saveHistory !== false;

  if (!prompt) {
    return res.status(400).json({ message: 'Sorag ýazmagy unutdyňyz.' });
  }
  if (prompt.length > maxMessageLength) {
    return res.status(400).json({ message: 'Sorag 4000 nyşandan gysga bolmaly.' });
  }
  if (typeof language !== 'string' || !supportedLanguages.has(language)) {
    return res.status(400).json({ message: 'Saýlanan dil goldanylmaýar.' });
  }
  if (conversationId !== null && !/^\d+$/.test(String(conversationId))) {
    return res.status(400).json({ message: 'Söhbet belgisi nädogry.' });
  }

  try {
    let history = [];
    if (saveHistory && conversationId) {
      const [conversations] = await pool.execute(
        'SELECT id FROM conversations WHERE id = ? AND user_id = ?',
        [conversationId, req.user.id]
      );

      if (!conversations.length) {
        return res.status(404).json({ message: 'Söhbet tapylmady.' });
      }

      const [messages] = await pool.execute(
        'SELECT sender, content FROM messages WHERE conversation_id = ? ORDER BY id DESC LIMIT 20',
        [conversationId]
      );
      history = messages.reverse().map(({ sender, content }) => ({
        role: sender === 'ai' ? 'assistant' : 'user',
        content,
      }));
    }

    const reply = await generateAIResponse({ prompt, language, history });
    if (!saveHistory) {
      return res.json({
        conversation: null,
        messages: [
          { id: `temporary-user-${Date.now()}`, sender: 'user', content: prompt },
          { id: `temporary-ai-${Date.now()}`, sender: 'ai', content: reply },
        ],
      });
    }

    const connection = await pool.getConnection();
    let savedConversationId = conversationId;
    let title;
    let userMessage;
    let assistantMessage;

    try {
      await connection.beginTransaction();

      if (!savedConversationId) {
        title = prompt.slice(0, 80);
        const [result] = await connection.execute(
          'INSERT INTO conversations (user_id, title, language) VALUES (?, ?, ?)',
          [req.user.id, title, language]
        );
        savedConversationId = result.insertId;
      } else {
        const [conversations] = await connection.execute(
          'SELECT id, title FROM conversations WHERE id = ? AND user_id = ? FOR UPDATE',
          [savedConversationId, req.user.id]
        );

        if (!conversations.length) {
          await connection.rollback();
          return res.status(404).json({ message: 'Söhbet tapylmady.' });
        }

        title = conversations[0].title === 'Täze söhbet'
          ? prompt.slice(0, 80)
          : conversations[0].title;
        await connection.execute(
          'UPDATE conversations SET title = ?, language = ? WHERE id = ?',
          [title, language, savedConversationId]
        );
      }

      const [userResult] = await connection.execute(
        'INSERT INTO messages (conversation_id, sender, content) VALUES (?, ?, ?)',
        [savedConversationId, 'user', prompt]
      );
      const [assistantResult] = await connection.execute(
        'INSERT INTO messages (conversation_id, sender, content) VALUES (?, ?, ?)',
        [savedConversationId, 'ai', reply]
      );
      await connection.commit();

      userMessage = {
        id: userResult.insertId,
        sender: 'user',
        content: prompt,
      };
      assistantMessage = {
        id: assistantResult.insertId,
        sender: 'ai',
        content: reply,
      };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }

    return res.json({
      conversation: {
        id: savedConversationId,
        title,
      },
      messages: [userMessage, assistantMessage],
    });
  } catch (error) {
    if (error instanceof AIServiceError) {
      return res.status(error.status).json({
        message: error.message,
        ...(error.providerStatus ? { providerStatus: error.providerStatus } : {}),
      });
    }

    console.error('AI CHAT ERROR:', error);
    return res.status(500).json({ message: 'Söhbeti ýazga geçirmekde ýalňyşlyk ýüze çykdy.' });
  }
});

export default router;
