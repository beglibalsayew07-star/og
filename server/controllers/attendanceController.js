import { pool } from '../config/database.js';
import { isAdmin } from '../services/academicFeaturesService.js';

const attendanceStatuses = new Set(['present', 'absent', 'late']);

function parseId(value) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function isValidDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function getSearchQuery(value) {
  return typeof value === 'string' ? value.trim().slice(0, 100) : '';
}

export async function getAttendanceCourses(req, res) {
  try {
    const [courses] = await pool.execute(
      'SELECT id, title, code FROM courses WHERE is_active = 1 ORDER BY title'
    );
    return res.json({ courses });
  } catch (error) {
    console.error('LOAD ATTENDANCE COURSES ERROR:', { code: error.code || null });
    return res.status(500).json({ message: 'Dersleriň sanawy ýüklenmedi.' });
  }
}

export async function getAttendance(req, res) {
  const courseId = parseId(req.query.courseId);
  const date = req.query.date;
  if (!courseId || !isValidDate(date)) {
    return res.status(400).json({ message: 'Dersi we dogry senäni saýlaň.' });
  }

  try {
    const admin = await isAdmin(req.user.id);
    const search = getSearchQuery(req.query.search);
    const searchPattern = `%${search}%`;
    const [rows] = admin
      ? await pool.execute(
        `SELECT student.id AS studentId,
          student.name AS accountName,
          student.first_name AS firstName,
          student.last_name AS lastName,
          student.student_id AS universityStudentId,
          student.faculty,
          student.department,
          student.group_name AS \`group\`,
          attendance.id AS attendanceId,
          attendance.status,
          attendance.updated_at AS updatedAt
        FROM users AS student
        LEFT JOIN attendance_records AS attendance
          ON attendance.student_id = student.id
          AND attendance.course_id = ?
          AND attendance.attendance_date = ?
        WHERE UPPER(student.role) = 'STUDENT'
          AND (? = '' OR student.name LIKE ? OR student.first_name LIKE ?
            OR student.last_name LIKE ? OR student.student_id LIKE ?
            OR student.faculty LIKE ? OR student.department LIKE ? OR student.group_name LIKE ?)
        ORDER BY COALESCE(NULLIF(student.first_name, ''), student.name),
          COALESCE(student.last_name, '')
        LIMIT 1000`,
        [courseId, date, search, searchPattern, searchPattern, searchPattern,
          searchPattern, searchPattern, searchPattern, searchPattern]
      )
      : await pool.execute(
        `SELECT student.id AS studentId,
          student.name AS accountName,
          student.first_name AS firstName,
          student.last_name AS lastName,
          student.student_id AS universityStudentId,
          student.faculty,
          student.department,
          student.group_name AS \`group\`,
          attendance.id AS attendanceId,
          attendance.status,
          attendance.updated_at AS updatedAt
        FROM users AS student
        INNER JOIN attendance_records AS attendance
          ON attendance.student_id = student.id
        WHERE student.id = ? AND UPPER(student.role) = 'STUDENT'
          AND attendance.course_id = ? AND attendance.attendance_date = ?
          AND (? = '' OR student.name LIKE ? OR student.first_name LIKE ?
            OR student.last_name LIKE ? OR student.student_id LIKE ?)
        ORDER BY student.id`,
        [req.user.id, courseId, date, search, searchPattern, searchPattern, searchPattern, searchPattern]
      );

    const students = rows.map((row) => ({
      id: row.studentId,
      name: [row.firstName?.trim(), row.lastName?.trim()].filter(Boolean).join(' ') || row.accountName,
      studentId: row.universityStudentId || null,
      faculty: row.faculty || null,
      department: row.department || null,
      group: row.group || null,
      attendanceId: row.attendanceId || null,
      status: row.status || null,
      updatedAt: row.updatedAt || null,
    }));
    const statistics = students.reduce((counts, student) => {
      if (student.status) counts[student.status] += 1;
      return counts;
    }, { totalStudents: students.length, present: 0, absent: 0, late: 0 });

    return res.json({ students, statistics, canRecord: admin });
  } catch (error) {
    console.error('LOAD ATTENDANCE ERROR:', { code: error.code || null });
    return res.status(500).json({ message: 'Gatnaşyk maglumatlary ýüklenmedi.' });
  }
}

export async function getStudentAttendanceHistory(req, res) {
  const studentId = parseId(req.params.studentId);
  if (!studentId) {
    return res.status(400).json({ message: 'Talyp ID-si nädogry.' });
  }

  try {
    const admin = await isAdmin(req.user.id);
    if (!admin && studentId !== Number(req.user.id)) {
      return res.status(403).json({ message: 'Diňe öz gatnaşyk taryhyňyzy görüp bilersiňiz.' });
    }

    const [history] = await pool.execute(
      `SELECT attendance.id, attendance.attendance_date AS date, attendance.status,
        course.id AS courseId, course.title AS courseTitle, course.code AS courseCode
      FROM attendance_records AS attendance
      INNER JOIN courses AS course ON course.id = attendance.course_id
      WHERE attendance.student_id = ?
      ORDER BY attendance.attendance_date DESC, course.title
      LIMIT 200`,
      [studentId]
    );
    return res.json({ history });
  } catch (error) {
    console.error('LOAD ATTENDANCE HISTORY ERROR:', { code: error.code || null });
    return res.status(500).json({ message: 'Gatnaşyk taryhy ýüklenmedi.' });
  }
}

export async function saveAttendance(req, res) {
  const courseId = parseId(req.body?.courseId);
  const date = req.body?.date;
  const records = req.body?.records;
  if (!courseId || !isValidDate(date) || !Array.isArray(records) || records.length > 1000) {
    return res.status(400).json({ message: 'Ders, sene we dogry gatnaşyk sanawy zerur.' });
  }

  const normalizedRecords = [];
  const studentIds = new Set();
  for (const record of records) {
    const studentId = parseId(record?.studentId);
    if (!studentId || !attendanceStatuses.has(record?.status) || studentIds.has(studentId)) {
      return res.status(400).json({ message: 'Gatnaşyk sanawynda nädogry ýa-da gaýtalanýan ýazgy bar.' });
    }
    studentIds.add(studentId);
    normalizedRecords.push({ studentId, status: record.status });
  }
  if (!normalizedRecords.length) {
    return res.status(400).json({ message: 'Ýatda saklamak üçin azyndan bir talyp saýlaň.' });
  }

  const admin = await isAdmin(req.user.id).catch((error) => {
    console.error('CHECK ATTENDANCE ADMIN ERROR:', { code: error.code || null });
    return null;
  });
  if (admin === null) {
    return res.status(500).json({ message: 'Administrator ygtyýary barlanyp bilinmedi.' });
  }
  if (!admin) {
    return res.status(403).json({ message: 'Gatnaşygy diňe administrator belläp biler.' });
  }

  let connection;
  try {
    const [[course]] = await pool.execute(
      'SELECT id FROM courses WHERE id = ? AND is_active = 1 LIMIT 1',
      [courseId]
    );
    if (!course) return res.status(404).json({ message: 'Işjeň ders tapylmady.' });

    const placeholders = normalizedRecords.map(() => '?').join(', ');
    const [students] = await pool.execute(
      `SELECT id FROM users WHERE UPPER(role) = 'STUDENT' AND id IN (${placeholders})`,
      normalizedRecords.map(({ studentId }) => studentId)
    );
    if (students.length !== normalizedRecords.length) {
      return res.status(400).json({ message: 'Talyplaryň sanawynda nädogry ID bar.' });
    }

    connection = await pool.getConnection();
    await connection.beginTransaction();
    for (const record of normalizedRecords) {
      await connection.execute(
        `INSERT INTO attendance_records (student_id, course_id, attendance_date, status, recorded_by)
        VALUES (?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE status = VALUES(status), recorded_by = VALUES(recorded_by)`,
        [record.studentId, courseId, date, record.status, req.user.id]
      );
    }
    await connection.commit();
    return res.json({ message: 'Gatnaşyk üstünlikli ýatda saklandy.', saved: normalizedRecords.length });
  } catch (error) {
    if (connection) await connection.rollback();
    console.error('SAVE ATTENDANCE ERROR:', { code: error.code || null });
    return res.status(500).json({ message: 'Gatnaşyk ýatda saklanyp bilinmedi.' });
  } finally {
    connection?.release();
  }
}
