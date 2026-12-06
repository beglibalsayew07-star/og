
import bcrypt from 'bcryptjs';
import { pool } from './config/database.js';

const email = 'bega1234@gmail.com';
const newPassword = 'bega123456';

async function resetPassword() {
  try {
    const passwordHash = await bcrypt.hash(newPassword, 10);

    const [result] = await pool.execute(
      'UPDATE users SET password_hash = ? WHERE email = ?',
      [passwordHash, email]
    );

    if (result.affectedRows === 0) {
      console.log('Ulanyjy tapylmady.');
    } else {
      console.log('Täze parol üstünlikli bellendi!');
    }
  } catch (error) {
    console.error('Ýalňyşlyk:', error.message);
  } finally {
    await pool.end();
  }
}

resetPassword();