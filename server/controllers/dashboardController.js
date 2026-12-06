import { pool } from '../config/database.js';

export const getDashboardSummary = async (req, res) => {
  try {
    const [[courseSummary]] = await pool.execute(
      'SELECT COUNT(*) AS totalCourses FROM courses WHERE is_active = 1'
    );
    const [[materialsSummary]] = await pool.execute(
      'SELECT COUNT(*) AS totalMaterials FROM study_materials'
    );
    const [[studentsSummary]] = await pool.execute(
      "SELECT COUNT(*) AS totalStudents FROM users WHERE UPPER(role) = 'STUDENT'"
    );
    const [[student]] = await pool.execute(
      `SELECT name, first_name, last_name, student_id, faculty, department,
        group_name, profile_picture
      FROM users WHERE id = ? LIMIT 1`,
      [req.user.id]
    );
    const [recentActivity] = await pool.execute(
      `SELECT 'assistant' AS activityType, title, NULL AS status, created_at AS activityAt
      FROM conversations WHERE user_id = ?
      ORDER BY activityAt DESC
      LIMIT 8`,
      [req.user.id]
    );
    const [[todayAttendance]] = await pool.execute(
      `SELECT COUNT(*) AS totalRecords,
        COALESCE(SUM(status = 'present'), 0) AS present,
        COALESCE(SUM(status = 'absent'), 0) AS absent,
        COALESCE(SUM(status = 'late'), 0) AS late
      FROM attendance_records
      WHERE attendance_date = CURRENT_DATE`
    );
    const [recentAnnouncements] = await pool.execute(
      `SELECT announcement.id, announcement.title,
        LEFT(announcement.content, 180) AS excerpt,
        announcement.created_at AS createdAt,
        author.name AS authorName,
        (announcement_read.user_id IS NOT NULL) AS isRead
      FROM announcements AS announcement
      LEFT JOIN users AS author ON author.id = announcement.author_id
      LEFT JOIN announcement_reads AS announcement_read
        ON announcement_read.announcement_id = announcement.id AND announcement_read.user_id = ?
      WHERE announcement.is_published = 1
      ORDER BY announcement.created_at DESC, announcement.id DESC
      LIMIT 3`,
      [req.user.id]
    );

    const firstName = student?.first_name?.trim();
    const lastName = student?.last_name?.trim();
    const studentName = firstName || lastName
      ? [firstName, lastName].filter(Boolean).join(' ')
      : student?.name || '';

    return res.json({
      student: {
        name: studentName,
        studentId: student?.student_id || null,
        faculty: student?.faculty || null,
        department: student?.department || null,
        group: student?.group_name || null,
        profilePicture: student?.profile_picture || null,
      },
      statistics: {
        totalCourses: Number(courseSummary.totalCourses || 0),
        totalMaterials: Number(materialsSummary.totalMaterials || 0),
        totalStudents: Number(studentsSummary.totalStudents || 0),
      },
      todayAttendance: {
        totalStudents: Number(studentsSummary.totalStudents || 0),
        totalRecords: Number(todayAttendance.totalRecords || 0),
        present: Number(todayAttendance.present || 0),
        absent: Number(todayAttendance.absent || 0),
        late: Number(todayAttendance.late || 0),
      },
      recentAnnouncements,
      recentActivity,
    });
  } catch (error) {
    console.error('LOAD DASHBOARD SUMMARY ERROR:', { code: error.code || null });
    return res.status(500).json({ message: 'Baş sahypa maglumatlary ýüklenmedi.' });
  }
};

export const getStudents = async (req, res) => {
  try {
    const [students] = await pool.execute(
      `SELECT id, name, first_name, last_name, faculty, department, group_name
      FROM users
      WHERE UPPER(role) = 'STUDENT'
      ORDER BY COALESCE(NULLIF(first_name, ''), name), COALESCE(last_name, '')`
    );
    const [[count]] = await pool.execute(
      "SELECT COUNT(*) AS total FROM users WHERE UPPER(role) = 'STUDENT'"
    );

    return res.json({
      students: students.map((student) => ({
        id: student.id,
        name: [student.first_name?.trim(), student.last_name?.trim()]
          .filter(Boolean)
          .join(' ') || student.name,
        faculty: student.faculty || null,
        department: student.department || null,
        group: student.group_name || null,
      })),
      total: Number(count.total || 0),
    });
  } catch (error) {
    console.error('LOAD STUDENTS ERROR:', { code: error.code || null });
    return res.status(500).json({ message: 'Talyp maglumatlary ýüklenmedi.' });
  }
};
