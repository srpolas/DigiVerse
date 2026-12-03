import { apiJson, getSchoolAccess } from '../../../_lib/school-access'
import type { Env } from '../../../_lib/auth'

async function access(request: Request, env: Env) {
  const url = new URL(request.url)
  const schoolId = url.searchParams.get('schoolId')?.trim() || ''
  if (!schoolId) return { response: apiJson({ error: 'School ID is required.' }, 400) }
  return { ...(await getSchoolAccess(request, env, schoolId)), schoolId }
}
const clean = (value: unknown, max: number) => typeof value === 'string' ? value.trim().slice(0, max) : ''
async function parse(request: Request) { try { return await request.json() as Record<string, unknown> } catch { return null } }

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const allowed = await access(request, env)
  if (allowed.response) return allowed.response
  const examId = new URL(request.url).searchParams.get('examId')?.trim() || ''
  const exam = await env.CONTROL_DB.prepare(`SELECT exams.*, classes.name AS class_name FROM exams INNER JOIN classes ON classes.id = exams.class_id AND classes.school_id = exams.school_id WHERE exams.id = ? AND exams.school_id = ?`).bind(examId, allowed.schoolId).first<Record<string, unknown>>()
  if (!exam) return apiJson({ error: 'Exam not found.' }, 404)
  const [assigned, choices, teachers] = await Promise.all([
    env.CONTROL_DB.prepare(`SELECT exam_subjects.*, subjects.name AS subject_name, subjects.code AS subject_code, teachers.full_name AS teacher_name,
      (SELECT COUNT(*) FROM exam_marks WHERE exam_marks.school_id = exam_subjects.school_id AND exam_marks.exam_subject_id = exam_subjects.id) AS entered_count
      FROM exam_subjects INNER JOIN subjects ON subjects.id = exam_subjects.subject_id AND subjects.school_id = exam_subjects.school_id
      LEFT JOIN teachers ON teachers.id = exam_subjects.teacher_id AND teachers.school_id = exam_subjects.school_id
      WHERE exam_subjects.school_id = ? AND exam_subjects.exam_id = ? ORDER BY exam_subjects.sort_order, subjects.numerical_number, subjects.name`).bind(allowed.schoolId, examId).all(),
    env.CONTROL_DB.prepare(`SELECT subjects.id, subjects.name, subjects.code, subjects.marking_types, subject_classes.teacher_id
      FROM subject_classes INNER JOIN subjects ON subjects.id = subject_classes.subject_id AND subjects.school_id = subject_classes.school_id
      WHERE subject_classes.school_id = ? AND subject_classes.class_id = ? AND subjects.status = 'active'
      ORDER BY subjects.numerical_number, subjects.name`).bind(allowed.schoolId, exam.class_id).all(),
    env.CONTROL_DB.prepare("SELECT id, full_name FROM teachers WHERE school_id = ? AND status = 'active' ORDER BY full_name").bind(allowed.schoolId).all(),
  ])
  return apiJson({ exam, assigned: assigned.results || [], choices: choices.results || [], teachers: teachers.results || [] })
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const allowed = await access(request, env)
  if (allowed.response) return allowed.response
  const data = await parse(request)
  if (!data) return apiJson({ error: 'Enter the subject exam settings.' }, 400)
  const examId = clean(data.examId, 80)
  const subjectId = clean(data.subjectId, 80)
  const teacherId = clean(data.teacherId, 80) || null
  const fullMark = Number(data.fullMark)
  const passMark = Number(data.passMark)
  const exam = await env.CONTROL_DB.prepare('SELECT id, class_id FROM exams WHERE id = ? AND school_id = ?').bind(examId, allowed.schoolId).first<{ id: string; class_id: string }>()
  if (!exam) return apiJson({ error: 'Exam not found.' }, 404)
  const subject = await env.CONTROL_DB.prepare(`SELECT subjects.id, subject_classes.teacher_id FROM subjects INNER JOIN subject_classes ON subject_classes.subject_id = subjects.id AND subject_classes.school_id = subjects.school_id WHERE subjects.id = ? AND subjects.school_id = ? AND subject_classes.class_id = ?`).bind(subjectId, allowed.schoolId, exam.class_id).first<{ id: string; teacher_id: string | null }>()
  if (!subject) return apiJson({ error: 'Choose a subject assigned to this exam’s class.' }, 400)
  if (!Number.isFinite(fullMark) || fullMark <= 0 || fullMark > 10000 || !Number.isFinite(passMark) || passMark < 0 || passMark > fullMark) return apiJson({ error: 'Full and passing marks are outside the allowed range.' }, 400)
  if (teacherId && !await env.CONTROL_DB.prepare("SELECT id FROM teachers WHERE id = ? AND school_id = ? AND status = 'active'").bind(teacherId, allowed.schoolId).first()) return apiJson({ error: 'Choose an active teacher from this school.' }, 400)
  const rawTypes = Array.isArray(data.markingTypes) ? data.markingTypes : []
  const markingTypes = rawTypes.flatMap((raw) => {
    if (!raw || typeof raw !== 'object') return []
    const option = raw as Record<string, unknown>
    const name = clean(option.name, 50)
    const total = Number(option.fullMark)
    const pass = Number(option.passMark)
    const convertTo = option.convertTo == null || option.convertTo === '' ? null : Number(option.convertTo)
    const convertPass = option.convertPass == null || option.convertPass === '' ? null : Number(option.convertPass)
    if (!name || !Number.isFinite(total) || total <= 0 || !Number.isFinite(pass) || pass < 0 || pass > total) return []
    if (convertTo !== null && (!Number.isFinite(convertTo) || convertTo <= 0)) return []
    if (convertPass !== null && (!Number.isFinite(convertPass) || convertPass < 0 || convertTo === null || convertPass > convertTo)) return []
    return [{ name, fullMark: total, passMark: pass, convertTo, convertPass }]
  }).slice(0, 12)
  if (!markingTypes.length) return apiJson({ error: 'Add at least one valid marking type.' }, 400)
  const sum = markingTypes.reduce((total, option) => total + (option.convertTo ?? option.fullMark), 0)
  if (sum > fullMark + 0.01) return apiJson({ error: 'The component totals exceed the subject full mark.' }, 400)
  const id = clean(data.id, 80) || crypto.randomUUID()
  const prior = await env.CONTROL_DB.prepare('SELECT id, marking_types, full_mark, pass_mark FROM exam_subjects WHERE school_id = ? AND exam_id = ? AND subject_id = ?').bind(allowed.schoolId, examId, subjectId).first<{ id: string; marking_types: string; full_mark: number; pass_mark: number }>()
  if (prior) {
    const markCount = await env.CONTROL_DB.prepare('SELECT COUNT(*) AS count FROM exam_marks WHERE school_id = ? AND exam_subject_id = ?').bind(allowed.schoolId, prior.id).first<{ count: number }>()
    if ((markCount?.count || 0) > 0 && (prior.marking_types !== JSON.stringify(markingTypes) || prior.full_mark !== fullMark || prior.pass_mark !== passMark)) {
      return apiJson({ error: 'Marks already exist for this subject. Component names and mark limits cannot change until those marks are cleared.' }, 409)
    }
  }
  try {
    await env.CONTROL_DB.prepare(`INSERT INTO exam_subjects (id, school_id, exam_id, class_id, subject_id, teacher_id, full_mark, pass_mark, marking_types, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE((SELECT MAX(sort_order) + 1 FROM exam_subjects WHERE school_id = ? AND exam_id = ?), 0))
      ON CONFLICT (school_id, exam_id, subject_id) DO UPDATE SET teacher_id = excluded.teacher_id, full_mark = excluded.full_mark, pass_mark = excluded.pass_mark, marking_types = excluded.marking_types, updated_at = datetime('now')`)
      .bind(id, allowed.schoolId, examId, exam.class_id, subjectId, teacherId || subject.teacher_id, fullMark, passMark, JSON.stringify(markingTypes), allowed.schoolId, examId).run()
  } catch (error) {
    if (String(error).toLowerCase().includes('unique')) return apiJson({ error: 'This subject is already included in the exam.' }, 409)
    throw error
  }
  return apiJson({ ok: true }, 201)
}

export const onRequestDelete: PagesFunction<Env> = async ({ request, env }) => {
  const allowed = await access(request, env)
  if (allowed.response) return allowed.response
  const id = new URL(request.url).searchParams.get('id')?.trim() || ''
  const marks = await env.CONTROL_DB.prepare('SELECT COUNT(*) AS count FROM exam_marks WHERE school_id = ? AND exam_subject_id = ?').bind(allowed.schoolId, id).first<{ count: number }>()
  if ((marks?.count || 0) > 0) return apiJson({ error: 'This subject has entered marks. Keep it in the exam so those records remain available.' }, 409)
  const result = await env.CONTROL_DB.prepare('DELETE FROM exam_subjects WHERE id = ? AND school_id = ?').bind(id, allowed.schoolId).run()
  if (!result.meta.changes) return apiJson({ error: 'Exam subject not found.' }, 404)
  return apiJson({ ok: true })
}
