import { apiJson, getSchoolAccess } from '../../../_lib/school-access'
import type { Env } from '../../../_lib/auth'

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
  const examSubjectId = new URL(request.url).searchParams.get('examSubjectId')?.trim() || ''
  const subject = await env.CONTROL_DB.prepare(`SELECT exam_subjects.*, exams.name AS exam_name, exams.status AS exam_status, exams.result_status,
    classes.name AS class_name, subjects.name AS subject_name FROM exam_subjects
    INNER JOIN exams ON exams.id = exam_subjects.exam_id AND exams.school_id = exam_subjects.school_id
    INNER JOIN classes ON classes.id = exam_subjects.class_id AND classes.school_id = exam_subjects.school_id
    INNER JOIN subjects ON subjects.id = exam_subjects.subject_id AND subjects.school_id = exam_subjects.school_id
    WHERE exam_subjects.id = ? AND exam_subjects.school_id = ?`).bind(examSubjectId, allowed.schoolId).first<Record<string, unknown>>()
  if (!subject) return apiJson({ error: 'Exam subject not found.' }, 404)
  const { results = [] } = await env.CONTROL_DB.prepare(`SELECT students.id, students.student_code, students.roll_number, students.full_name, students.full_name_bn,
    exam_marks.marks, exam_marks.is_absent, exam_marks.remarks, exam_marks.updated_at
    FROM students LEFT JOIN student_subject_profiles profiles ON profiles.student_id = students.id AND profiles.school_id = students.school_id
    LEFT JOIN student_subjects ON student_subjects.student_id = students.id AND student_subjects.school_id = students.school_id AND student_subjects.subject_id = ?
    LEFT JOIN exam_marks ON exam_marks.student_id = students.id AND exam_marks.school_id = students.school_id AND exam_marks.exam_subject_id = ?
    WHERE students.school_id = ? AND students.class_id = ? AND students.status = 'active'
      AND (COALESCE(profiles.customized, 0) = 0 OR student_subjects.subject_id IS NOT NULL)
    ORDER BY CAST(students.roll_number AS INTEGER), students.roll_number, students.full_name`).bind(subject.subject_id, examSubjectId, allowed.schoolId, subject.class_id).all()
  return apiJson({ subject, students: results })
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const allowed = await access(request, env)
  if (allowed.response) return allowed.response
  const data = await parse(request)
  if (!data || !Array.isArray(data.records) || !data.records.length || data.records.length > 500) return apiJson({ error: 'Submit between 1 and 500 student mark records.' }, 400)
  const examSubjectId = clean(data.examSubjectId, 80)
  const subject = await env.CONTROL_DB.prepare(`SELECT exam_subjects.*, exams.status AS exam_status FROM exam_subjects INNER JOIN exams ON exams.id = exam_subjects.exam_id AND exams.school_id = exam_subjects.school_id WHERE exam_subjects.id = ? AND exam_subjects.school_id = ?`).bind(examSubjectId, allowed.schoolId).first<{ id: string; exam_id: string; class_id: string; subject_id: string; full_mark: number; marking_types: string; exam_status: string }>()
  if (!subject) return apiJson({ error: 'Exam subject not found.' }, 404)
  if (subject.exam_status === 'archived' || subject.exam_status === 'completed') return apiJson({ error: 'This exam is closed for mark entry.' }, 409)
  let types: Array<{ name: string; fullMark: number; convertTo?: number | null }>
  try { types = JSON.parse(subject.marking_types) as typeof types } catch { return apiJson({ error: 'Marking configuration is invalid. Reopen exam subject settings.' }, 409) }
  const validNames = new Set(types.map((type) => type.name))
  const records = data.records as Array<Record<string, unknown>>
  const ids = [...new Set(records.map((record) => clean(record.studentId, 80)).filter(Boolean))]
  if (ids.length !== records.length) return apiJson({ error: 'Each student must appear once in a mark submission.' }, 400)
  const { results: eligible = [] } = await env.CONTROL_DB.prepare(`SELECT students.id FROM students
    LEFT JOIN student_subject_profiles profiles ON profiles.student_id = students.id AND profiles.school_id = students.school_id
    LEFT JOIN student_subjects ON student_subjects.student_id = students.id AND student_subjects.school_id = students.school_id AND student_subjects.subject_id = ?
    WHERE students.school_id = ? AND students.class_id = ? AND students.status = 'active' AND students.id IN (SELECT value FROM json_each(?))
      AND (COALESCE(profiles.customized, 0) = 0 OR student_subjects.subject_id IS NOT NULL)`)
    .bind(subject.subject_id, allowed.schoolId, subject.class_id, JSON.stringify(ids)).all<{ id: string }>()
  if (eligible.length !== ids.length) return apiJson({ error: 'One or more selected students are not enrolled in this subject.' }, 400)
  const statements = []
  for (const record of records) {
    const studentId = clean(record.studentId, 80)
    const absent = record.isAbsent === true
    const rawMarks = record.marks && typeof record.marks === 'object' ? record.marks as Record<string, unknown> : {}
    const normalized: Record<string, number> = {}
    if (!absent) for (const [name, value] of Object.entries(rawMarks)) {
      if (!validNames.has(name)) return apiJson({ error: `Unknown marking component: ${name}.` }, 400)
      if (value === '' || value == null) continue
      const amount = Number(value)
      const type = types.find((entry) => entry.name === name)!
      if (!Number.isFinite(amount) || amount < 0 || amount > type.fullMark) return apiJson({ error: `${name} must be between 0 and ${type.fullMark}.` }, 400)
      normalized[name] = amount
    }
    const remarks = clean(record.remarks, 300) || null
    statements.push(env.CONTROL_DB.prepare(`INSERT INTO exam_marks (id, school_id, exam_subject_id, student_id, marks, is_absent, remarks, updated_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (school_id, exam_subject_id, student_id)
      DO UPDATE SET marks = excluded.marks, is_absent = excluded.is_absent, remarks = excluded.remarks, updated_by = excluded.updated_by, updated_at = datetime('now')`)
      .bind(crypto.randomUUID(), allowed.schoolId, examSubjectId, studentId, JSON.stringify(normalized), absent ? 1 : 0, remarks, allowed.userId || null))
  }
  for (let index = 0; index < statements.length; index += 100) await env.CONTROL_DB.batch(statements.slice(index, index + 100))
  return apiJson({ ok: true, saved: statements.length })
}
