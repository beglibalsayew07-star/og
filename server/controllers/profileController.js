import { randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from '../config/database.js';

const serverDirectory = path.dirname(fileURLToPath(import.meta.url));
const profileUploadDirectory = path.join(serverDirectory, '..', 'uploads', 'profile');
const allowedFields = {
  firstName: { column: 'first_name', maxLength: 100 },
  lastName: { column: 'last_name', maxLength: 100 },
  email: { column: 'email', maxLength: 150 },
  studentId: { column: 'student_id', maxLength: 50 },
  universityName: { column: 'university_name', maxLength: 200 },
  faculty: { column: 'faculty', maxLength: 150 },
  department: { column: 'department', maxLength: 150 },
  academicYear: { column: 'academic_year', maxLength: 50 },
  groupName: { column: 'group_name', maxLength: 100 },
};

function getNameParts(user) {
  const savedFirstName = user.first_name?.trim();
  const savedLastName = user.last_name?.trim();
  if (savedFirstName || savedLastName) {
    return {
      firstName: savedFirstName || '',
      lastName: savedLastName || '',
    };
  }

  const [firstName = '', ...lastNameParts] = (user.name || '').trim().split(/\s+/);
  return { firstName, lastName: lastNameParts.join(' ') };
}

function toProfile(user) {
  return {
    id: user.id,
    ...getNameParts(user),
    name: user.name,
    email: user.email,
    studentId: user.student_id,
    universityName: user.university_name,
    faculty: user.faculty,
    department: user.department,
    academicYear: user.academic_year,
    groupName: user.group_name,
    profilePicture: user.profile_picture,
    createdAt: user.created_at,
  };
}

async function findProfile(userId) {
  const [rows] = await pool.execute(
    `SELECT id, name, email, first_name, last_name, student_id,
      university_name, faculty, department, academic_year, group_name,
      profile_picture, created_at
    FROM users WHERE id = ? LIMIT 1`,
    [userId]
  );
  return rows[0] || null;
}

export async function getProfile(req, res) {
  try {
    const user = await findProfile(req.user.id);
    if (!user) return res.status(404).json({ message: 'Ulanyjy tapylmady.' });
    return res.json({ profile: toProfile(user) });
  } catch (error) {
    console.error('GET PROFILE ERROR:', error);
    return res.status(500).json({ message: 'Profil maglumatlary ýüklenmedi.' });
  }
}

export async function updateProfile(req, res) {
  const fields = Object.keys(req.body || {});
  if (!fields.length) {
    return res.status(400).json({ message: 'Üýtgetmek üçin maglumat giriziň.' });
  }

  const values = {};
  for (const field of fields) {
    const config = allowedFields[field];
    if (!config) {
      return res.status(400).json({ message: 'Diňe profil meýdanlaryny üýtgedip bolýar.' });
    }

    const value = req.body[field];
    if (typeof value !== 'string') {
      return res.status(400).json({ message: 'Profil maglumatlary tekst görnüşinde bolmaly.' });
    }

    const trimmedValue = field === 'email'
      ? value.trim().toLowerCase()
      : value.trim();
    if (trimmedValue.length > config.maxLength) {
      return res.status(400).json({
        message: `${field} meýdany ${config.maxLength} nyşandan uzyn bolmaly däl.`,
      });
    }
    if (field === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedValue)) {
      return res.status(400).json({ message: 'Dogry e-poçta salgysyny giriziň.' });
    }
    values[field] = trimmedValue || null;
  }

  if (Object.hasOwn(values, 'email') && !values.email) {
    return res.status(400).json({ message: 'E-poçta salgysyny giriziň.' });
  }

  try {
    const currentUser = await findProfile(req.user.id);
    if (!currentUser) return res.status(404).json({ message: 'Ulanyjy tapylmady.' });

    const currentName = getNameParts(currentUser);
    const nextFirstName = Object.hasOwn(values, 'firstName')
      ? values.firstName || ''
      : currentName.firstName;
    const nextLastName = Object.hasOwn(values, 'lastName')
      ? values.lastName || ''
      : currentName.lastName;
    if (!nextFirstName) {
      return res.status(400).json({ message: 'Adyňyzy giriziň.' });
    }

    const nextName = `${nextFirstName} ${nextLastName}`.trim();
    if (nextName.length > 100) {
      return res.status(400).json({ message: 'Ady we familiýasy bilelikde 100 nyşandan uzyn bolmaly däl.' });
    }

    if (values.email && values.email !== currentUser.email) {
      const [emailMatches] = await pool.execute(
        'SELECT id FROM users WHERE email = ? AND id <> ? LIMIT 1',
        [values.email, req.user.id]
      );
      if (emailMatches.length) {
        return res.status(409).json({ message: 'Bu e-poçta salgysy başga hasapda ulanylýar.' });
      }
    }

    const assignments = fields.map((field) => `${allowedFields[field].column} = ?`);
    const params = fields.map((field) => values[field]);
    assignments.push('name = ?', 'first_name = ?', 'last_name = ?');
    params.push(
      nextName,
      nextFirstName,
      nextLastName,
      req.user.id
    );

    await pool.execute(
      `UPDATE users SET ${assignments.join(', ')} WHERE id = ?`,
      params
    );

    const updatedUser = await findProfile(req.user.id);
    return res.json({ profile: toProfile(updatedUser), message: 'Profil üstünlikli täzelendi.' });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ message: 'Bu e-poçta salgysy başga hasapda ulanylýar.' });
    }
    console.error('UPDATE PROFILE ERROR:', { code: error.code || null });
    return res.status(500).json({ message: 'Profil maglumatlary saklanyp bilinmedi.' });
  }
}

function getImageType(buffer) {
  if (
    buffer.length >= 8
    && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) return 'png';
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpg';
  }
  if (
    buffer.length >= 12
    && buffer.toString('ascii', 0, 4) === 'RIFF'
    && buffer.toString('ascii', 8, 12) === 'WEBP'
  ) return 'webp';
  return null;
}

function isManagedProfilePicture(filePath) {
  return typeof filePath === 'string'
    && /^\/uploads\/profile\/\d+-[0-9a-f-]+\.(png|jpg|webp)$/i.test(filePath);
}

async function removeProfilePicture(filePath) {
  if (!isManagedProfilePicture(filePath)) return;
  const absolutePath = path.join(profileUploadDirectory, path.basename(filePath));
  try {
    await unlink(absolutePath);
  } catch (error) {
    if (error.code !== 'ENOENT') {
      console.error('REMOVE OLD PROFILE PICTURE ERROR:', error.message);
    }
  }
}

export async function uploadProfilePicture(req, res) {
  if (!req.file) {
    return res.status(400).json({ message: 'Profil suraty saýlaň.' });
  }

  const extension = getImageType(req.file.buffer);
  if (!extension) {
    return res.status(400).json({ message: 'Diňe dogry PNG, JPEG ýa-da WebP surat kabul edilýär.' });
  }

  const filename = `${req.user.id}-${randomUUID()}.${extension}`;
  const filePath = path.join(profileUploadDirectory, filename);
  const publicPath = `/uploads/profile/${filename}`;

  try {
    const currentUser = await findProfile(req.user.id);
    if (!currentUser) return res.status(404).json({ message: 'Ulanyjy tapylmady.' });

    await mkdir(profileUploadDirectory, { recursive: true });
    await writeFile(filePath, req.file.buffer, { flag: 'wx' });

    try {
      await pool.execute(
        'UPDATE users SET profile_picture = ? WHERE id = ?',
        [publicPath, req.user.id]
      );
    } catch (error) {
      await unlink(filePath);
      throw error;
    }

    await removeProfilePicture(currentUser.profile_picture);
    return res.json({
      profilePicture: publicPath,
      message: 'Profil suraty üstünlikli täzelendi.',
    });
  } catch (error) {
    console.error('UPLOAD PROFILE PICTURE ERROR:', error);
    return res.status(500).json({ message: 'Profil suratyny ýatda saklap bolmady.' });
  }
}
