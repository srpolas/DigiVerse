import { apiJson, getSchoolAccess } from '../../_lib/school-access'
import type { Env } from '../../_lib/auth'

async function access(request: Request, env: Env) {
  const schoolId = new URL(request.url).searchParams.get('schoolId')?.trim() || ''
  if (!schoolId) return { response: apiJson({ error: 'School ID is required.' }, 400) }
  return { ...(await getSchoolAccess(request, env, schoolId)), schoolId }
}

const clean = (value: unknown, max: number) => typeof value === 'string' ? value.trim().slice(0, max) : ''
async function parse(request: Request) { try { return await request.json() as Record<string, unknown> } catch { return null } }

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const allowed = await access(request, env)
  if (allowed.response) return allowed.response
  const url = new URL(request.url)
  const category = ['main', 'model', 'class_test'].includes(url.searchParams.get('category') || '') ? url.searchParams.get('category')! : 'main'
  const classId = clean(url.searchParams.get('classId'), 80)
  const examId = clean(url.searchParams.get('examId'), 80)
  const sectionId = clean(url.searchParams.get('sectionId'), 80)
  const groupName = clean(url.searchParams.get('groupName'), 40)
  const gender = clean(url.searchParams.get('gender'), 24)
  const religion = clean(url.searchParams.get('religion'), 40)
  const [classes, exams, sections] = await Promise.all([
    env.CONTROL_DB.prepare("SELECT id, name, sort_order FROM classes WHERE school_id = ? AND status = 'active' ORDER BY sort_order, name").bind(allowed.schoolId).all(),
    env.CONTROL_DB.prepare(`SELECT exams.id, exams.class_id, exams.exam_code, exams.name, exams.category, exams.starts_on, classes.name AS class_name
      FROM exams INNER JOIN classes ON classes.id = exams.class_id AND classes.school_id = exams.school_id
      WHERE exams.school_id = ? AND exams.category = ? AND exams.status != 'archived' ${classId ? 'AND exams.class_id = ?' : ''}
      ORDER BY exams.starts_on DESC, exams.name`).bind(...(classId ? [allowed.schoolId, category, classId] : [allowed.schoolId, category])).all(),
    classId ? env.CONTROL_DB.prepare("SELECT id, class_id, name FROM sections WHERE school_id = ? AND class_id = ? AND status = 'active' ORDER BY sort_order, name").bind(allowed.schoolId, classId).all() : Promise.resolve({ results: [] }),
  ])
  if (!examId) return apiJson({ classes: classes.results || [], exams: exams.results || [], sections: sections.results || [], exam: null, students: [] })
  const exam = await env.CONTROL_DB.prepare(`SELECT exams.id, exams.school_id, exams.class_id, exams.exam_code, exams.name, exams.category, exams.status, exams.starts_on, classes.name AS class_name
    FROM exams INNER JOIN classes ON classes.id = exams.class_id AND classes.school_id = exams.school_id WHERE exams.id = ? AND exams.school_id = ? AND exams.category = ? AND exams.status != 'archived'`)
    .bind(examId, allowed.schoolId, category).first<Record<string, unknown>>()
  if (!exam) return apiJson({ error: 'Choose an active exam from this school.' }, 404)
  const conditions = ['students.school_id = ?', 'students.class_id = ?', "students.status = 'active'"]
  const values: unknown[] = [allowed.schoolId, exam.class_id]
  if (sectionId) { conditions.push('students.section_id = ?'); values.push(sectionId) }
  if (groupName) { conditions.push('students.group_name = ?'); values.push(groupName) }
  if (gender) { conditions.push('students.gender = ?'); values.push(gender) }
  if (religion) { conditions.push('students.religion = ?'); values.push(religion) }
  const { results: students = [] } = await env.CONTROL_DB.prepare(`SELECT students.id, students.student_code, students.roll_number, students.full_name, students.full_name_bn,
      students.group_name, students.gender, students.religion, students.section_id, sections.name AS section_name,
      exam_seat_tokens.token_number, exam_seat_tokens.room_no,
      CASE WHEN exam_students.student_id IS NULL THEN 0 ELSE 1 END AS enrolled
    FROM students LEFT JOIN sections ON sections.id = students.section_id AND sections.school_id = students.school_id
    LEFT JOIN exam_students ON exam_students.school_id = students.school_id AND exam_students.student_id = students.id AND exam_students.exam_id = ?
    LEFT JOIN exam_seat_tokens ON exam_seat_tokens.school_id = students.school_id AND exam_seat_tokens.student_id = students.id AND exam_seat_tokens.exam_id = ?
    WHERE ${conditions.join(' AND ')} ORDER BY CAST(students.roll_number AS INTEGER), students.roll_number, students.full_name`)
    .bind(examId, examId, ...values).all()
  const org = await env.CONTROL_DB.prepare('SELECT name FROM schools WHERE id = ?').bind(allowed.schoolId).first<{ name: string }>()
  return apiJson({ classes: classes.results || [], exams: exams.results || [], sections: sections.results || [], exam, organizationName: org?.name || '', students })
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const allowed = await access(request, env)
  if (allowed.response) return allowed.response
  const data = await parse(request)
  if (!data || !Array.isArray(data.tokens) || data.tokens.length > 500) return apiJson({ error: 'Submit up to 500 seat token records.' }, 400)
  const examId = clean(data.examId, 80)
  const exam = await env.CONTROL_DB.prepare("SELECT id, class_id, category, status FROM exams WHERE id = ? AND school_id = ? AND status != 'archived'").bind(examId, allowed.schoolId).first<{ id: string; class_id: string; category: string; status: string }>()
  if (!exam) return apiJson({ error: 'Exam not found.' }, 404)
  if (exam.status === 'completed') return apiJson({ error: 'Seat tokens cannot be changed after the exam is completed.' }, 409)
  const tokens = data.tokens as Array<Record<string, unknown>>
  const studentIds = [...new Set(tokens.map((token) => clean(token.studentId, 80)).filter(Boolean))]
  if (studentIds.length !== tokens.length) return apiJson({ error: 'Each student must appear once in the token list.' }, 400)
  if (tokens.some((token) => !clean(token.tokenNumber, 40))) return apiJson({ error: 'Every seat token needs a seat number.' }, 400)
  if (studentIds.length) {
    const { results = [] } = await env.CONTROL_DB.prepare(`SELECT students.id FROM students WHERE students.school_id = ? AND students.class_id = ? AND students.status = 'active'
      AND students.id IN (SELECT value FROM json_each(?)) ${exam.category === 'model' ? 'AND EXISTS (SELECT 1 FROM exam_students WHERE exam_students.school_id = students.school_id AND exam_students.exam_id = ? AND exam_students.student_id = students.id)' : ''}`)
      .bind(...(exam.category === 'model' ? [allowed.schoolId, exam.class_id, JSON.stringify(studentIds), examId] : [allowed.schoolId, exam.class_id, JSON.stringify(studentIds)])).all<{ id: string }>()
    if (results.length !== studentIds.length) return apiJson({ error: exam.category === 'model' ? 'Model test tokens can only be created for enrolled active students.' : 'One or more selected students are not active students in this exam class.' }, 400)
  }
  const statements = tokens.map((token) => {
    const studentId = clean(token.studentId, 80)
    const tokenNumber = clean(token.tokenNumber, 40)
    const roomNo = clean(token.roomNo, 40) || null
    return env.CONTROL_DB.prepare(`INSERT INTO exam_seat_tokens (id, school_id, exam_id, student_id, token_number, room_no, updated_by)
      VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (school_id, exam_id, student_id)
      DO UPDATE SET token_number = excluded.token_number, room_no = excluded.room_no, generated_at = datetime('now'), updated_by = excluded.updated_by`)
      .bind(crypto.randomUUID(), allowed.schoolId, examId, studentId, tokenNumber, roomNo, allowed.userId || null)
  })
  for (let index = 0; index < statements.length; index += 100) await env.CONTROL_DB.batch(statements.slice(index, index + 100))
  return apiJson({ ok: true, saved: statements.length })
}
