import { apiJson, getSchoolAccess } from '../../_lib/school-access'
import type { Env } from '../../_lib/auth'

const clean = (value: unknown, max = 100) => typeof value === 'string' ? value.trim().slice(0, max) : ''
async function parse(request: Request) { try { return await request.json() as Record<string, unknown> } catch { return null } }
async function access(request: Request, env: Env) {
  const schoolId = new URL(request.url).searchParams.get('schoolId')?.trim() || ''
  if (!schoolId) return { schoolId, response: apiJson({ error: 'School ID is required.' }, 400) }
  return { schoolId, ...(await getSchoolAccess(request, env, schoolId)) }
}

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const allowed = await access(request, env)
  if (allowed.response) return allowed.response
  const url = new URL(request.url)
  const category = ['main', 'model', 'class_test'].includes(url.searchParams.get('category') || '') ? url.searchParams.get('category')! : 'main'
  const exams = await env.CONTROL_DB.prepare(`SELECT exams.id, exams.name, exams.exam_code, exams.class_id, exams.category, exams.starts_on,
    classes.name AS class_name FROM exams INNER JOIN classes ON classes.id = exams.class_id AND classes.school_id = exams.school_id
    WHERE exams.school_id = ? AND exams.category = ? AND exams.status != 'archived' ORDER BY exams.starts_on DESC, exams.name`)
    .bind(allowed.schoolId, category).all()
  const examId = clean(url.searchParams.get('examId'))
  if (!examId) return apiJson({ exams: exams.results || [] })
  const exam = await env.CONTROL_DB.prepare(`SELECT exams.id, exams.name, exams.exam_code, exams.class_id, exams.category, exams.starts_on,
    classes.name AS class_name FROM exams INNER JOIN classes ON classes.id = exams.class_id AND classes.school_id = exams.school_id
    WHERE exams.id = ? AND exams.school_id = ? AND exams.category = ? AND exams.status != 'archived'`)
    .bind(examId, allowed.schoolId, category).first<Record<string, unknown>>()
  if (!exam) return apiJson({ error: 'Choose an active exam from this school.' }, 404)
  const [subjects, routines, sections, students] = await Promise.all([
    env.CONTROL_DB.prepare(`SELECT exam_subjects.subject_id AS id, subjects.name FROM exam_subjects
      INNER JOIN subjects ON subjects.id = exam_subjects.subject_id AND subjects.school_id = exam_subjects.school_id
      WHERE exam_subjects.school_id = ? AND exam_subjects.exam_id = ? ORDER BY exam_subjects.sort_order, subjects.name`)
      .bind(allowed.schoolId, examId).all(),
    env.CONTROL_DB.prepare('SELECT * FROM exam_routines WHERE school_id = ? AND exam_id = ? ORDER BY subject_id IS NULL, exam_date, start_time, room_no')
      .bind(allowed.schoolId, examId).all(),
    env.CONTROL_DB.prepare("SELECT id, name FROM sections WHERE school_id = ? AND class_id = ? AND status = 'active' ORDER BY sort_order, name")
      .bind(allowed.schoolId, exam.class_id).all(),
    env.CONTROL_DB.prepare(`SELECT id, roll_number, section_id, gender, religion FROM students
      WHERE school_id = ? AND class_id = ? AND status = 'active'
      ORDER BY CAST(roll_number AS INTEGER), roll_number`).bind(allowed.schoolId, exam.class_id).all(),
  ])
  return apiJson({ exams: exams.results || [], exam, subjects: subjects.results || [], routines: routines.results || [], sections: sections.results || [], students: students.results || [] })
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const allowed = await access(request, env)
  if (allowed.response) return allowed.response
  const data = await parse(request)
  if (!data) return apiJson({ error: 'Submit routine details.' }, 400)
  const examId = clean(data.examId)
  const exam = await env.CONTROL_DB.prepare("SELECT id, class_id, status FROM exams WHERE id = ? AND school_id = ? AND status != 'archived'")
    .bind(examId, allowed.schoolId).first<{ id: string; class_id: string; status: string }>()
  if (!exam) return apiJson({ error: 'Exam not found.' }, 404)
  if (exam.status === 'completed') return apiJson({ error: 'Routines cannot be changed after the exam is completed.' }, 409)

  if (data.action === 'schedule') {
    if (!Array.isArray(data.schedules) || data.schedules.length > 150) return apiJson({ error: 'Submit up to 150 subject schedules.' }, 400)
    const schedules = data.schedules as Array<Record<string, unknown>>
    const subjectIds = [...new Set(schedules.map((row) => clean(row.subjectId)).filter(Boolean))]
    if (subjectIds.length !== schedules.length) return apiJson({ error: 'Each assigned subject must appear once.' }, 400)
    if (subjectIds.length) {
      const valid = await env.CONTROL_DB.prepare('SELECT subject_id FROM exam_subjects WHERE school_id = ? AND exam_id = ? AND subject_id IN (SELECT value FROM json_each(?))')
        .bind(allowed.schoolId, examId, JSON.stringify(subjectIds)).all<{ subject_id: string }>()
      if ((valid.results || []).length !== subjectIds.length) return apiJson({ error: 'Schedules must use subjects assigned to this exam.' }, 400)
    }
    for (const row of schedules) {
      const date = clean(row.examDate, 10), start = clean(row.startTime, 5), end = clean(row.endTime, 5)
      if ((date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) || (start && !/^\d{2}:\d{2}$/.test(start)) || (end && !/^\d{2}:\d{2}$/.test(end))) return apiJson({ error: 'Enter valid dates and times.' }, 400)
      if ((start && !end) || (!start && end) || (start && end && end <= start)) return apiJson({ error: 'Provide both times and make the end time later than the start.' }, 400)
    }
    const statements = [env.CONTROL_DB.prepare('DELETE FROM exam_routines WHERE school_id = ? AND exam_id = ? AND subject_id IS NOT NULL').bind(allowed.schoolId, examId)]
    for (const row of schedules) {
      const date = clean(row.examDate, 10), start = clean(row.startTime, 5), end = clean(row.endTime, 5)
      if (!date && !start && !end) continue
      statements.push(env.CONTROL_DB.prepare(`INSERT INTO exam_routines (id, school_id, exam_id, subject_id, exam_date, start_time, end_time)
        VALUES (?, ?, ?, ?, ?, ?, ?)`).bind(crypto.randomUUID(), allowed.schoolId, examId, clean(row.subjectId), date || null, start || null, end || null))
    }
    await env.CONTROL_DB.batch(statements)
    return apiJson({ ok: true, saved: statements.length - 1 })
  }
  if (data.action === 'room') {
    const roomNo = clean(data.roomNo, 40), rollRange = clean(data.rollRange, 60)
    const sectionId = clean(data.sectionId) || null
    const gender = clean(data.gender, 24) || null, religion = clean(data.religion, 40) || null
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(rollRange)
    if (!roomNo || !match || (match[2] && Number(match[2]) < Number(match[1]))) return apiJson({ error: 'Enter a room and a valid roll or roll range, such as 1-25.' }, 400)
    if (sectionId && !await env.CONTROL_DB.prepare('SELECT id FROM sections WHERE id = ? AND school_id = ? AND class_id = ?').bind(sectionId, allowed.schoolId, exam.class_id).first()) return apiJson({ error: 'Choose a section from this exam class.' }, 400)
    if (gender && !['Male', 'Female', 'Other'].includes(gender)) return apiJson({ error: 'Choose a valid gender filter.' }, 400)
    if (religion && !['Islam', 'Hinduism', 'Christianity', 'Buddhism', 'Others'].includes(religion)) return apiJson({ error: 'Choose a valid religion filter.' }, 400)
    await env.CONTROL_DB.prepare(`INSERT INTO exam_routines (id, school_id, exam_id, section_id, gender, religion, roll_range, room_no)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).bind(crypto.randomUUID(), allowed.schoolId, examId, sectionId, gender, religion, rollRange, roomNo).run()
    return apiJson({ ok: true }, 201)
  }
  return apiJson({ error: 'Choose a routine action.' }, 400)
}

export const onRequestDelete: PagesFunction<Env> = async ({ request, env }) => {
  const allowed = await access(request, env)
  if (allowed.response) return allowed.response
  const url = new URL(request.url), id = clean(url.searchParams.get('id'))
  if (!id) return apiJson({ error: 'Routine ID is required.' }, 400)
  const result = await env.CONTROL_DB.prepare('DELETE FROM exam_routines WHERE id = ? AND school_id = ? AND subject_id IS NULL').bind(id, allowed.schoolId).run()
  if (!result.meta.changes) return apiJson({ error: 'Room allocation not found.' }, 404)
  return apiJson({ ok: true })
}
