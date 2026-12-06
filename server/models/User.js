import { pool } from '../config/database.js';

export function normalizeUserRole(role) {
  const normalizedRole = typeof role === 'string' ? role.trim().toUpperCase() : '';
  return ['STUDENT', 'SUPER_ADMIN'].includes(normalizedRole) ? normalizedRole : null;
}

export const createUser = async ({ name, email, passwordHash }) => {
  const [result] = await pool.execute(
    `INSERT INTO users
    (name, email, password_hash, role, created_at)
    VALUES (?, ?, ?, ?, NOW())`,
    [name, email, passwordHash, 'STUDENT']
  );

  return result.insertId;
};


export const findUserByEmail = async (email) => {
  const [rows] = await pool.execute(
    `SELECT id, name, email, password_hash, role
    FROM users
    WHERE LOWER(TRIM(email)) = ?
    LIMIT 1`,
    [email]
  );
  return rows[0] || null;
};

export const findUserById = async (id) => {
  const [rows] = await pool.execute('SELECT id, name, email, role, created_at FROM users WHERE id = ?', [id]);
  const user = rows[0];
  if (!user) return null;

  return {
    ...user,
    role: normalizeUserRole(user.role),
  };
};
