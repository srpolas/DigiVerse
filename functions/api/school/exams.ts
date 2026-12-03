import { apiJson, getSchoolAccess } from '../../_lib/school-access'
import type { Env } from '../../_lib/auth'

async function access(request: Request, env: Env) {
  const schoolId = new URL(request.url).searchParams.get('schoolId')?.trim() || ''
  if (!schoolId) return { response: apiJson({ error: 'School ID is required.' }, 400) }
  return { ...(await getSchoolAccess(request, env, schoolId)), schoolId }
}

function clean(value: unknown, max: number) { return typeof value === 'string' ? value.trim().slice(0, max) : '' }
async function body(request: Request) { try { return await request.json() as Record<string, unknown> } catch { return null } }

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const allowed = await access(request, env)
  if (allowed.response) return allowed.response
  const [exams, classes] = await Promise.all([
    env.CONTROL_DB.prepare(`SELECT exams.*, classes.name AS class_name,
      (SELECT COUNT(*) FROM exam_subjects WHERE exam_subjects.school_id = exams.school_id AND exam_subjects.exam_id = exams.id) AS subject_count,
      (SELECT COUNT(*) FROM exam_marks INNER JOIN exam_subjects ON exam_subjects.id = exam_marks.exam_subject_id AND exam_subjects.school_id = exam_marks.school_id WHERE exam_subjects.school_id = exams.school_id AND exam_subjects.exam_id = exams.id) AS mark_count
      FROM exams INNER JOIN classes ON classes.id = exams.class_id AND classes.school_id = exams.school_id
      WHERE exams.school_id = ? ORDER BY exams.starts_on DESC, exams.created_at DESC`).bind(allowed.schoolId).all(),
    env.CONTROL_DB.prepare("SELECT id, name, sort_order, status FROM classes WHERE school_id = ? ORDER BY sort_order, name").bind(allowed.schoolId).all(),
  ])
  return apiJson({ exams: exams.results || [], classes: classes.results || [] })
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const allowed = await access(request, env)
  if (allowed.response) return allowed.response
  const data = await body(request)
  if (!data) return apiJson({ error: 'Enter exam details.' }, 400)
  const id = clean(data.id, 80) || crypto.randomUUID()
  const classId = clean(data.classId, 80)
  const code = clean(data.examCode, 40)
  const name = clean(data.name, 120)
  const category = ['main', 'model', 'class_test'].includes(String(data.category)) ? String(data.category) : 'main'
  const startsOn = clean(data.startsOn, 10)
  const endsOn = clean(data.endsOn, 10) || null
  const status = ['draft', 'scheduled', 'in_progress', 'completed', 'archived'].includes(String(data.status)) ? String(data.status) : 'scheduled'
  const resultStatus = data.resultStatus === 'published' ? 'published' : 'draft'
  const visible = data.isVisible === false ? 0 : 1
  const resultSheetName = clean(data.resultSheetName, 120) || null
  if (!classId || !code || !name || !/^\d{4}-\d{2}-\d{2}$/.test(startsOn) || (endsOn && !/^\d{4}-\d{2}-\d{2}$/.test(endsOn))) return apiJson({ error: 'Class, exam code, name, and a valid start date are required.' }, 400)
  if (endsOn && endsOn < startsOn) return apiJson({ error: 'Exam end date must be on or after its start date.' }, 400)
  if (!await env.CONTROL_DB.prepare('SELECT id FROM classes WHERE id = ? AND school_id = ?').bind(classId, allowed.schoolId).first()) return apiJson({ error: 'Choose a class from this school.' }, 400)
  const exists = await env.CONTROL_DB.prepare('SELECT id FROM exams WHERE id = ? AND school_id = ?').bind(id, allowed.schoolId).first()
  if (exists) {
    const current = await env.CONTROL_DB.prepare('SELECT class_id FROM exams WHERE id = ? AND school_id = ?').bind(id, allowed.schoolId).first<{ class_id: string }>()
    if (current?.class_id !== classId) {
      const linked = await env.CONTROL_DB.prepare('SELECT COUNT(*) AS count FROM exam_subjects WHERE school_id = ? AND exam_id = ?').bind(allowed.schoolId, id).first<{ count: number }>()
      if ((linked?.count || 0) > 0) return apiJson({ error: 'This exam already has configured subjects. Create another exam to use a different class.' }, 409)
    }
  }
  try {
    if (exists) {
      await env.CONTROL_DB.prepare(`UPDATE exams SET class_id = ?, exam_code = ?, name = ?, category = ?, starts_on = ?, ends_on = ?, status = ?, result_status = ?, is_visible = ?, result_sheet_name = ?, updated_at = datetime('now') WHERE id = ? AND school_id = ?`)
        .bind(classId, code, name, category, startsOn, endsOn, status, resultStatus, visible, resultSheetName, id, allowed.schoolId).run()
    } else {
      await env.CONTROL_DB.prepare(`INSERT INTO exams (id, school_id, class_id, exam_code, name, category, starts_on, ends_on, status, result_status, is_visible, result_sheet_name, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(id, allowed.schoolId, classId, code, name, category, startsOn, endsOn, status, resultStatus, visible, resultSheetName, allowed.userId || null).run()
    }
  } catch (error) {
    if (String(error).toLowerCase().includes('unique')) return apiJson({ error: 'An exam already uses that code.' }, 409)
    throw error
  }
  return apiJson({ ok: true, id, updated: Boolean(exists) }, exists ? 200 : 201)
}

export const onRequestDelete: PagesFunction<Env> = async ({ request, env }) => {
  const allowed = await access(request, env)
  if (allowed.response) return allowed.response
  const id = new URL(request.url).searchParams.get('id')?.trim() || ''
  if (!id) return apiJson({ error: 'Exam ID is required.' }, 400)
  const result = await env.CONTROL_DB.prepare("UPDATE exams SET status = 'archived', updated_at = datetime('now') WHERE id = ? AND school_id = ?").bind(id, allowed.schoolId).run()
  if (!result.meta.changes) return apiJson({ error: 'Exam not found.' }, 404)
  return apiJson({ ok: true })
}
