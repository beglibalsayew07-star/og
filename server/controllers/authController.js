import { findUserById } from '../models/User.js';

export const getAuthStatus = async (req, res) => {
  res.json({ status: 'ok', message: 'Auth sistemi taýýar.' });
};

export const getCurrentUser = async (req, res) => {
  try {
    const user = await findUserById(req.user.id);

    if (!user) {
      return res.status(404).json({ message: 'Ulanyjy tapylmady.' });
    }

    return res.json({ user });
  } catch (error) {
    console.error('GET CURRENT USER ERROR:', error);
    return res.status(500).json({ message: 'Ulanyjy maglumatlary ýüklenmedi.' });
  }
};
