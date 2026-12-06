import { pool } from '../config/database.js';
import {
  createDirectConversation,
  findConversationParticipant,
  getAdminMessageStats,
  getConversationMessages,
  getMessageById,
  isAdmin,
  listConversations,
  listStudents,
  markConversationMessagesRead,
  saveMessage,
  updatePresence,
} from '../services/messagesService.js';

const maximumMessageLength = 5000;

function parseId(value) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function getSearchQuery(value) {
  return typeof value === 'string' ? value.trim().slice(0, 100) : '';
}

export async function getConversations(req, res) {
  try {
    const conversations = await listConversations(req.user.id, getSearchQuery(req.query.search));
    return res.json({ conversations });
  } catch (error) {
    console.error('LOAD MESSAGE CONVERSATIONS ERROR:', { code: error.code || null });
    return res.status(500).json({ message: 'Söhbetdeşlikler ýüklenmedi.' });
  }
}

export async function getConversation(req, res) {
  const conversationId = parseId(req.params.id);
  if (!conversationId) {
    return res.status(400).json({ message: 'Söhbetdeşlik ID-si nädogry.' });
  }

  try {
    const participant = await findConversationParticipant(conversationId, req.user.id);
    if (!participant) {
      return res.status(404).json({ message: 'Söhbetdeşlik tapylmady.' });
    }

    await markConversationMessagesRead(conversationId, req.user.id);
    const messages = await getConversationMessages(conversationId);
    return res.json({ messages });
  } catch (error) {
    console.error('LOAD MESSAGE HISTORY ERROR:', { code: error.code || null });
    return res.status(500).json({ message: 'Habarlaşma taryhy ýüklenmedi.' });
  }
}

export async function createConversation(req, res) {
  const participantId = parseId(req.body?.participantId);
  if (!participantId) {
    return res.status(400).json({ message: 'Täze söhbet üçin talyby saýlaň.' });
  }
  if (participantId === Number(req.user.id)) {
    return res.status(400).json({ message: 'Özüňiz bilen söhbetdeşlik döredip bolmaýar.' });
  }

  try {
    const result = await createDirectConversation(Number(req.user.id), participantId);
    if (result.missingUser) {
      return res.status(404).json({ message: 'Talyp tapylmady.' });
    }
    return res.status(201).json({ conversationId: result.conversationId });
  } catch (error) {
    console.error('CREATE MESSAGE CONVERSATION ERROR:', { code: error.code || null });
    return res.status(500).json({ message: 'Täze söhbetdeşlik döredilmedi.' });
  }
}

export async function sendMessage(req, res) {
  const conversationId = parseId(req.body?.conversationId);
  const messageText = typeof req.body?.messageText === 'string'
    ? req.body.messageText.trim()
    : '';

  if (!conversationId || !messageText) {
    return res.status(400).json({ message: 'Söhbetdeşligi we habar tekstini giriziň.' });
  }
  if (messageText.length > maximumMessageLength) {
    return res.status(400).json({
      message: `Habar ${maximumMessageLength} nyşandan uzyn bolmaly däl.`,
    });
  }

  try {
    const participant = await findConversationParticipant(conversationId, req.user.id);
    if (!participant) {
      return res.status(404).json({ message: 'Söhbetdeşlik tapylmady.' });
    }

    const messageId = await saveMessage(conversationId, Number(req.user.id), messageText);
    const message = await getMessageById(messageId);
    return res.status(201).json({ message });
  } catch (error) {
    console.error('SEND MESSAGE ERROR:', { code: error.code || null });
    return res.status(500).json({ message: 'Habar iberilmedi.' });
  }
}

export async function markMessageRead(req, res) {
  const messageId = parseId(req.params.id);
  if (!messageId) {
    return res.status(400).json({ message: 'Habar ID-si nädogry.' });
  }

  try {
    const message = await getMessageById(messageId);
    if (!message) {
      return res.status(404).json({ message: 'Habar tapylmady.' });
    }

    const participant = await findConversationParticipant(message.conversationId, req.user.id);
    if (!participant) {
      return res.status(404).json({ message: 'Habar tapylmady.' });
    }
    if (Number(message.senderId) === Number(req.user.id)) {
      return res.status(403).json({ message: 'Öz iberen habaryňyzy okalan diýip belgiläp bolmaýar.' });
    }

    await pool.execute(
      'UPDATE dm_messages SET is_read = 1 WHERE id = ? AND conversation_id = ?',
      [messageId, message.conversationId]
    );
    return res.json({ id: messageId, isRead: true });
  } catch (error) {
    console.error('MARK MESSAGE READ ERROR:', { code: error.code || null });
    return res.status(500).json({ message: 'Habar okalan diýip bellenmedi.' });
  }
}

export async function getStudents(req, res) {
  try {
    const students = await listStudents(req.user.id, getSearchQuery(req.query.search));
    return res.json({ students });
  } catch (error) {
    console.error('LOAD MESSAGE STUDENTS ERROR:', { code: error.code || null });
    return res.status(500).json({ message: 'Talyp sanawy ýüklenmedi.' });
  }
}

export async function updateStudentPresence(req, res) {
  try {
    await updatePresence(Number(req.user.id));
    return res.status(204).end();
  } catch (error) {
    console.error('UPDATE MESSAGE PRESENCE ERROR:', { code: error.code || null });
    return res.status(500).json({ message: 'Online ýagdaýy täzelenmedi.' });
  }
}

export async function getAdminStats(req, res) {
  try {
    if (!(await isAdmin(req.user.id))) {
      return res.status(403).json({ message: 'Bu maglumatlar diňe administratorlar üçin elýeterli.' });
    }
    const stats = await getAdminMessageStats();
    return res.json({ stats });
  } catch (error) {
    console.error('LOAD ADMIN MESSAGE STATS ERROR:', { code: error.code || null });
    return res.status(500).json({ message: 'Administrator habar statistikasy ýüklenmedi.' });
  }
}
