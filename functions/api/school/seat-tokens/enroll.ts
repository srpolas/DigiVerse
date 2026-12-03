import { apiJson, getSchoolAccess } from '../../../_lib/school-access'
import type { Env } from '../../../_lib/auth'

const clean = (value: unknown, max: number) => typeof value === 'string' ? value.trim().slice(0, max) : ''
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const schoolId = new URL(request.url).searchParams.get('schoolId')?.trim() || ''
  if (!schoolId) return apiJson({ error: 'School ID is required.' }, 400)
  const allowed = await getSchoolAccess(request, env, schoolId)
  if (allowed.response) return allowed.response
  let data: Record<string, unknown>
  try { data = await request.json() as Record<string, unknown> } catch { return apiJson({ error: 'Choose students to enroll.' }, 400) }
  if (!Array.isArray(data.studentIds) || data.studentIds.length > 500 || !Array.isArray(data.updateIds) || data.updateIds.length > 500) return apiJson({ error: 'Choose up to 500 students at a time.' }, 400)
  const examId = clean(data.examId, 80)
  const studentIds = [...new Set(data.studentIds.map((id) => clean(id, 80)).filter(Boolean))]
  const updateIds = [...new Set(data.updateIds.map((id) => clean(id, 80)).filter(Boolean))]
  if (studentIds.length !== data.studentIds.length || updateIds.length !== data.updateIds.length || studentIds.some((id) => !updateIds.includes(id))) return apiJson({ error: 'Student selection is invalid.' }, 400)
  const exam = await env.CONTROL_DB.prepare("SELECT id, class_id FROM exams WHERE id = ? AND school_id = ? AND category = 'model' AND status != 'archived'").bind(examId, schoolId).first<{ id: string; class_id: string }>()
  if (!exam) return apiJson({ error: 'Choose an active model test.' }, 404)
  if (updateIds.length) {
    const { results = [] } = await env.CONTROL_DB.prepare(`SELECT id FROM students WHERE school_id = ? AND class_id = ? AND status = 'active' AND id IN (SELECT value FROM json_each(?))`).bind(schoolId, exam.class_id, JSON.stringify(updateIds)).all<{ id: string }>()
    if (results.length !== updateIds.length) return apiJson({ error: 'Only active students in this exam class can be enrolled.' }, 400)
  }
  const jsonIds = JSON.stringify(studentIds)
  const jsonUpdateIds = JSON.stringify(updateIds)
  await env.CONTROL_DB.batch([
    env.CONTROL_DB.prepare('DELETE FROM exam_students WHERE school_id = ? AND exam_id = ? AND student_id IN (SELECT value FROM json_each(?)) AND student_id NOT IN (SELECT value FROM json_each(?))').bind(schoolId, examId, jsonUpdateIds, jsonIds),
    env.CONTROL_DB.prepare(`INSERT OR IGNORE INTO exam_students (id, school_id, exam_id, student_id, enrolled_at)
      SELECT lower(hex(randomblob(16))), ?, ?, value, datetime('now') FROM json_each(?)`).bind(schoolId, examId, jsonIds),
    env.CONTROL_DB.prepare('DELETE FROM exam_seat_tokens WHERE school_id = ? AND exam_id = ? AND student_id IN (SELECT value FROM json_each(?)) AND student_id NOT IN (SELECT value FROM json_each(?))').bind(schoolId, examId, jsonUpdateIds, jsonIds),
  ])
  return apiJson({ ok: true, enrolled: studentIds.length })
}

