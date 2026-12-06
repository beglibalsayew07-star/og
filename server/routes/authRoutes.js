
import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import {
  createUser,
  findUserByEmail,
  findUserById,
  normalizeUserRole,
} from '../models/User.js';
import { authenticateToken } from '../middleware/auth.js';
import { getCurrentUser } from '../controllers/authController.js';
import { pool } from '../config/database.js';

const router = express.Router();
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const maximumPasswordBytes = 72;

function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function isValidPassword(value) {
  return typeof value === 'string'
    && value.length >= 8
    && Buffer.byteLength(value, 'utf8') <= maximumPasswordBytes;
}

router.get('/me', authenticateToken, getCurrentUser);

router.post('/change-password', authenticateToken, async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
    return res.status(400).json({ message: 'Häzirki we täze paroly giriziň.' });
  }
  if (newPassword.length < 8 || Buffer.byteLength(newPassword, 'utf8') > 72) {
    return res.status(400).json({ message: 'Täze parol azyndan 8 nyşan we 72 baýtdan köp bolmaly däl.' });
  }

  try {
    const [users] = await pool.execute(
      'SELECT password_hash FROM users WHERE id = ? LIMIT 1',
      [req.user.id]
    );
    const user = users[0];
    if (!user || !(await bcrypt.compare(currentPassword, user.password_hash))) {
      return res.status(401).json({ message: 'Häzirki parol nädogry.' });
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    await pool.execute(
      'UPDATE users SET password_hash = ? WHERE id = ?',
      [passwordHash, req.user.id]
    );
    return res.json({ message: 'Parol üstünlikli täzelendi.' });
  } catch (error) {
    console.error('CHANGE PASSWORD ERROR:', { code: error.code || null });
    return res.status(500).json({ message: 'Paroly täzelemek başartmady.' });
  }
});

// Täze ulanyjy hasabyny döretmek
router.post('/register', async (req, res) => {
  try {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const email = normalizeEmail(req.body?.email);
    const password = req.body?.password;
    const confirmPassword = req.body?.confirmPassword;

    if (!name || !email || typeof password !== 'string' || typeof confirmPassword !== 'string') {
      return res.status(400).json({ message: 'Ähli hökmany meýdanlary dolduryň.' });
    }
    if (name.length > 100) {
      return res.status(400).json({ message: 'Doly ady 100 nyşandan uzyn bolmaly däl.' });
    }
    if (email.length > 150 || !emailPattern.test(email)) {
      return res.status(400).json({ message: 'Dogry e-poçta salgysyny giriziň.' });
    }
    if (!isValidPassword(password)) {
      return res.status(400).json({
        message: 'Parol azyndan 8 nyşan bolmaly we 72 baýtdan geçmeli däl.',
      });
    }
    if (password !== confirmPassword) {
      return res.status(400).json({ message: 'Parollar gabat gelenok.' });
    }

    const existing = await findUserByEmail(email);
    if (existing) {
      return res.status(409).json({ message: 'Bu e-poçta eýýäm hasaba alnan.' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const userId = await createUser({ name, email, passwordHash });
    const user = await findUserById(userId);
    if (!user || user.role !== 'STUDENT') {
      console.error('REGISTER USER VERIFICATION FAILED:', { userId });
      return res.status(500).json({
        message: 'Hasap döredildi, emma giriş maglumaty tassyklanmady. Goldaw gullugyna ýüz tutuň.',
      });
    }

    const token = jwt.sign(
      {
        id: userId,
        email: user.email,
        name: user.name,
        role: 'STUDENT'
      },
      process.env.JWT_SECRET || 'dev-secret',
      { expiresIn: '7d' }
    );

    return res.status(201).json({
      token,
      user,
      message: 'Hasabyňyz üstünlikli döredildi.'
    });

  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY' || error.errno === 1062) {
      return res.status(409).json({ message: 'Bu e-poçta eýýäm hasaba alnan.' });
    }
    console.error('REGISTER ERROR:', { code: error.code || null });

    return res.status(500).json({
      message: 'Hasaba durmakda ýalňyşlyk ýüze çykdy.'
    });
  }
});

// Ulgama girmek
router.post('/login', async (req, res) => {
  try {
    const email = normalizeEmail(req.body?.email);
    const password = req.body?.password;

    if (!email || typeof password !== 'string' || !password) {
      return res.status(400).json({ message: 'E-poçta we paroly giriziň.' });
    }
    if (email.length > 150 || !emailPattern.test(email)) {
      return res.status(400).json({ message: 'Dogry e-poçta salgysyny giriziň.' });
    }
    if (Buffer.byteLength(password, 'utf8') > maximumPasswordBytes) {
      return res.status(401).json({ message: 'E-poçta ýa-da parol nädogry.' });
    }

    const user = await findUserByEmail(email);
    if (!user) {
      return res.status(401).json({ message: 'E-poçta ýa-da parol nädogry.' });
    }

    const isMatch = await bcrypt.compare(
      password,
      user.password_hash
    );

    if (!isMatch) {
      return res.status(401).json({ message: 'E-poçta ýa-da parol nädogry.' });
    }

    const role = normalizeUserRole(user.role);
    if (!role) {
      return res.status(403).json({
        message: 'Ulanyjy hasabynyň roly nädogry.',
      });
    }

    const token = jwt.sign(
      {
        id: user.id,
        email: user.email,
        name: user.name,
        role
      },
      process.env.JWT_SECRET || 'dev-secret',
      { expiresIn: '7d' }
    );

    return res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role
      },
      message: 'Ulgama üstünlikli girildi.'
    });

  } catch (error) {
    console.error('LOGIN ERROR:', { code: error.code || null });

    return res.status(500).json({
      message: 'Ulgama girmekde ýalňyşlyk ýüze çykdy.'
    });
  }
});

export default router;