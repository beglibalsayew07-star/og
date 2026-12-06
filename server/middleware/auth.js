import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';
import { findUserById } from '../models/User.js';

dotenv.config();

export const authenticateToken = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  const token = authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;

  if (!token) {
    return res.status(401).json({ message: 'Ulgama girmek gerek.' });
  }

  let tokenUser;
  try {
    tokenUser = jwt.verify(token, process.env.JWT_SECRET || 'dev-secret');
  } catch {
    return res.status(403).json({ message: 'Token nädogry ýa-da möhleti gutardy.' });
  }

  if (!Number.isSafeInteger(Number(tokenUser.id)) || Number(tokenUser.id) <= 0) {
    return res.status(403).json({ message: 'Token nädogry ýa-da möhleti gutardy.' });
  }

  try {
    const user = await findUserById(Number(tokenUser.id));
    if (!user) {
      return res.status(401).json({ message: 'Ulanyjy tapylmady. Täzeden ulgama giriň.' });
    }
    if (!user.role) {
      return res.status(403).json({ message: 'Ulanyjy hasabynyň roly nädogry.' });
    }

    req.user = user;
    return next();
  } catch (error) {
    console.error('AUTHENTICATE USER ERROR:', { code: error.code || null });
    return res.status(500).json({ message: 'Ulanyjynyň ygtyýary barlanyp bilinmedi.' });
  }
};

export function requireSuperAdmin(req, res, next) {
  if (req.user?.role !== 'SUPER_ADMIN') {
    return res.status(403).json({ message: 'Bu bölüm diňe baş administrator üçin elýeterli.' });
  }
  return next();
}
