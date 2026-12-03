import { apiJson, getSchoolAccess } from '../../../_lib/school-access'
import type { Env } from '../../../_lib/auth'

function clean(value: unknown, max: number) { return typeof value === 'string' ? value.trim().slice(0, max) : '' }

async function access(request: Request, env: Env) {
  const schoolId = new URL(request.url).searchParams.get('schoolId')?.trim() || ''
  if (!schoolId) return { response: apiJson({ error: 'School ID is required.' }, 400) }
  return { ...(await getSchoolAccess(request, env, schoolId)), schoolId }
}

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const allowed = await access(request, env)
  if (allowed.response) return allowed.response
  const url = new URL(request.url)
  const classId = url.searchParams.get('classId')?.trim() || ''
  if (!classId) return apiJson({ error: 'Choose a class to load students.' }, 400)
  if (!await env.CONTROL_DB.prepare('SELECT id FROM classes WHERE id = ? AND school_id = ?').bind(classId, allowed.schoolId).first()) return apiJson({ error: 'Class not found.' }, 404)
  const sectionId = url.searchParams.get('sectionId')?.trim() || ''
  const groupName = url.searchParams.get('groupName')?.trim() || ''
  const search = url.searchParams.get('search')?.trim() || ''
  let sql = `SELECT id, class_id, section_id, student_code, roll_number, full_name, group_name, status,
    guardian_name, guardian_phone, full_name_bn,
    COALESCE((SELECT customized FROM student_subject_profiles WHERE school_id = students.school_id AND student_id = students.id), 0) AS customized
    FROM students WHERE school_id = ? AND class_id = ? AND status = 'active'`
  const params: string[] = [allowed.schoolId, classId]
  if (sectionId) { sql += ' AND section_id = ?'; params.push(sectionId) }
  if (groupName) { sql += ' AND group_name = ?'; params.push(groupName) }
  if (search) { sql += ' AND (full_name LIKE ? OR student_code LIKE ? OR roll_number LIKE ?)'; params.push(`%${search}%`, `%${search}%`, `%${search}%`) }
  sql += ' ORDER BY CAST(roll_number AS INTEGER), roll_number LIMIT 500'
  const [{ results: studentResults = [] }, { results: subjectResults = [] }, { results: customResults = [] }, { results: sections = [] }] = await Promise.all([
    env.CONTROL_DB.prepare(sql).bind(...params).all<{ id: string; class_id: string; section_id: string | null; student_code: string; roll_number: string; full_name: string; group_name: string; status: string; guardian_name: string | null; guardian_phone: string | null; full_name_bn: string | null; customized: number }>(),
    env.CONTROL_DB.prepare(`SELECT subjects.id, subjects.name, subjects.code, subjects.numerical_number, subjects.group_names, subject_classes.teacher_id,
      COALESCE(teachers.full_name, '') AS teacher_name FROM subject_classes INNER JOIN subjects ON subjects.id = subject_classes.subject_id AND subjects.school_id = subject_classes.school_id
      LEFT JOIN teachers ON teachers.id = subject_classes.teacher_id AND teachers.school_id = subject_classes.school_id
      WHERE subject_classes.school_id = ? AND subject_classes.class_id = ? AND subjects.status = 'active' ORDER BY COALESCE(subjects.numerical_number, 9999), subjects.name`).bind(allowed.schoolId, classId).all<{ id: string; group_names: string }>(),
    env.CONTROL_DB.prepare(`SELECT student_id, subject_id, subject_type FROM student_subjects WHERE school_id = ? AND student_id IN (SELECT id FROM students WHERE school_id = ? AND class_id = ? AND status = 'active')`).bind(allowed.schoolId, allowed.schoolId, classId).all<{ student_id: string; subject_id: string; subject_type: string }>(),
    env.CONTROL_DB.prepare('SELECT id, class_id, name FROM sections WHERE school_id = ? AND class_id = ? AND status = ? ORDER BY sort_order, name').bind(allowed.schoolId, classId, 'active').all(),
  ])
  const byStudent = new Map<string, { id: string; type: string }[]>()
  for (const row of customResults) byStudent.set(row.student_id, [...(byStudent.get(row.student_id) || []), { id: row.subject_id, type: row.subject_type || 'Major' }])
  const appliesToGroup = (groupNames: string, groupName: string) => {
    try { const groups = JSON.parse(groupNames || '[]') as string[]; return !groups.length || groups.includes(groupName) || groups.includes('Common') }
    catch { return true }
  }
  const students = studentResults.map((student) => {
    const classSubjects = subjectResults.filter((subject) => appliesToGroup(subject.group_names, student.group_name))
    const custom = byStudent.get(student.id) || []
    const assignments = student.customized
      ? custom.filter((entry) => classSubjects.some((subject) => subject.id === entry.id))
      : classSubjects.map((subject) => ({ id: subject.id, type: 'Major' }))
    return { ...student, subject_ids: assignments.map((entry) => entry.id), subject_types: Object.fromEntries(assignments.map((entry) => [entry.id, entry.type])) }
  })
  return apiJson({ students, subjects: subjectResults, sections: sections || [] })
}

export const onRequestPatch: PagesFunction<Env> = async ({ request, env }) => {
  const allowed = await access(request, env)
  if (allowed.response) return allowed.response
  let body: Record<string, unknown>
  try { body = await request.json() as Record<string, unknown> } catch { return apiJson({ error: 'Choose the student subjects.' }, 400) }
  const studentId = clean(body.studentId, 80)
  const resetToDefault = body.resetToDefault === true
  const rawAssignments = Array.isArray(body.assignments)
    ? body.assignments
    : Array.isArray(body.subjectIds) ? body.subjectIds.map((id) => ({ subjectId: id, subjectType: 'Major' })) : null
  const assignments = rawAssignments?.flatMap((value) => {
    if (typeof value === 'string') return [{ subjectId: value.trim(), subjectType: 'Major' }]
    if (!value || typeof value !== 'object') return []
    const item = value as Record<string, unknown>
    const subjectId = clean(item.subjectId, 80)
    const subjectType = clean(item.subjectType, 20) || 'Major'
    return subjectId && ['Major', 'Fourth', 'Additional'].includes(subjectType) ? [{ subjectId, subjectType }] : []
  }) ?? null
  const uniqueAssignments = assignments ? [...new Map(assignments.map((entry) => [entry.subjectId, entry])).values()].slice(0, 100) : null
  if (!studentId || (!uniqueAssignments && !resetToDefault)) return apiJson({ error: 'Choose the student and subject list.' }, 400)
  const student = await env.CONTROL_DB.prepare('SELECT id, class_id, group_name FROM students WHERE id = ? AND school_id = ? AND status = ?').bind(studentId, allowed.schoolId, 'active').first<{ id: string; class_id: string; group_name: string }>()
  if (!student) return apiJson({ error: 'Active student not found.' }, 404)
  if (resetToDefault) {
    await env.CONTROL_DB.batch([
      env.CONTROL_DB.prepare('DELETE FROM student_subjects WHERE school_id = ? AND student_id = ?').bind(allowed.schoolId, studentId),
      env.CONTROL_DB.prepare('DELETE FROM student_subject_profiles WHERE school_id = ? AND student_id = ?').bind(allowed.schoolId, studentId),
    ])
    return apiJson({ ok: true, resetToDefault: true })
  }
  const subjectIds = uniqueAssignments!.map((entry) => entry.subjectId)
  if (subjectIds.length) {
    const placeholders = subjectIds.map(() => '?').join(', ')
    const { results = [] } = await env.CONTROL_DB.prepare(`SELECT subject_classes.subject_id AS id, subjects.group_names FROM subject_classes INNER JOIN subjects ON subjects.id = subject_classes.subject_id AND subjects.school_id = subject_classes.school_id WHERE subject_classes.school_id = ? AND subject_classes.class_id = ? AND subject_classes.subject_id IN (${placeholders})`).bind(allowed.schoolId, student.class_id, ...subjectIds).all<{ id: string; group_names: string }>()
    if (results.length !== subjectIds.length) return apiJson({ error: 'Students can only be assigned subjects already assigned to their class.' }, 400)
    for (const subject of results) {
      try { const groups = JSON.parse(subject.group_names || '[]') as string[]; if (groups.length && !groups.includes(student.group_name) && !groups.includes('Common')) return apiJson({ error: 'A selected subject is not available for this student’s group.' }, 400) }
      catch { /* ignore malformed legacy group metadata */ }
    }
  }
  const statements = [
    env.CONTROL_DB.prepare('DELETE FROM student_subjects WHERE school_id = ? AND student_id = ?').bind(allowed.schoolId, studentId),
    env.CONTROL_DB.prepare(`INSERT INTO student_subject_profiles (school_id, student_id, customized, updated_at) VALUES (?, ?, 1, datetime('now')) ON CONFLICT (school_id, student_id) DO UPDATE SET customized = 1, updated_at = datetime('now')`).bind(allowed.schoolId, studentId),
    ...uniqueAssignments!.map((entry) => env.CONTROL_DB.prepare('INSERT INTO student_subjects (school_id, student_id, subject_id, subject_type) VALUES (?, ?, ?, ?)').bind(allowed.schoolId, studentId, entry.subjectId, entry.subjectType)),
  ]
  await env.CONTROL_DB.batch(statements)
  return apiJson({ ok: true, assigned: subjectIds.length })
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const allowed = await access(request, env)
  if (allowed.response) return allowed.response
  let body: Record<string, unknown>
  try { body = await request.json() as Record<string, unknown> } catch { return apiJson({ error: 'Choose students and subjects to assign.' }, 400) }
  const classId = clean(body.classId, 80)
  const studentIds = Array.isArray(body.studentIds) ? [...new Set(body.studentIds.filter((value): value is string => typeof value === 'string').map((value) => value.trim()).filter(Boolean))].slice(0, 200) : []
  const assignments = Array.isArray(body.assignments) ? body.assignments.flatMap((value) => {
    if (!value || typeof value !== 'object') return []
    const item = value as Record<string, unknown>
    const subjectId = clean(item.subjectId, 80)
    const subjectType = clean(item.subjectType, 20) || 'Major'
    return subjectId && ['Major', 'Fourth', 'Additional'].includes(subjectType) ? [{ subjectId, subjectType }] : []
  }) : []
  const uniqueAssignments = [...new Map(assignments.map((entry) => [entry.subjectId, entry])).values()].slice(0, 100)
  if (!classId || !studentIds.length || !uniqueAssignments.length) return apiJson({ error: 'Choose at least one student and one subject.' }, 400)
  const studentSlots = studentIds.map(() => '?').join(', ')
  const { results: students = [] } = await env.CONTROL_DB.prepare(`SELECT students.id, students.group_name,
    COALESCE((SELECT customized FROM student_subject_profiles WHERE school_id = students.school_id AND student_id = students.id), 0) AS customized
    FROM students WHERE school_id = ? AND class_id = ? AND status = 'active' AND id IN (${studentSlots})`).bind(allowed.schoolId, classId, ...studentIds).all<{ id: string; group_name: string; customized: number }>()
  if (students.length !== studentIds.length) return apiJson({ error: 'All selected students must be active members of the chosen class.' }, 400)
  const { results: classSubjects = [] } = await env.CONTROL_DB.prepare(`SELECT subjects.id, subjects.group_names FROM subject_classes INNER JOIN subjects ON subjects.id = subject_classes.subject_id AND subjects.school_id = subject_classes.school_id WHERE subject_classes.school_id = ? AND subject_classes.class_id = ? AND subjects.status = 'active' ORDER BY COALESCE(subjects.numerical_number, 9999), subjects.name`).bind(allowed.schoolId, classId).all<{ id: string; group_names: string }>()
  const classSubjectIds = new Set(classSubjects.map((subject) => subject.id))
  if (uniqueAssignments.some((assignment) => !classSubjectIds.has(assignment.subjectId))) return apiJson({ error: 'Every selected subject must be active and assigned to this class.' }, 400)
  const appliesToGroup = (groupNames: string, groupName: string) => {
    try { const groups = JSON.parse(groupNames || '[]') as string[]; return !groups.length || groups.includes(groupName || 'Common') || groups.includes('Common') }
    catch { return true }
  }
  if (students.some((student) => uniqueAssignments.some((assignment) => !appliesToGroup(classSubjects.find((subject) => subject.id === assignment.subjectId)?.group_names || '[]', student.group_name)))) return apiJson({ error: 'One or more selected subjects are not available for every selected student group. Filter students by group and retry.' }, 400)
  const statements = studentIds.map((studentId) => env.CONTROL_DB.prepare(`INSERT INTO student_subject_profiles (school_id, student_id, customized, updated_at) VALUES (?, ?, 1, datetime('now')) ON CONFLICT (school_id, student_id) DO UPDATE SET customized = 1, updated_at = datetime('now')`).bind(allowed.schoolId, studentId))
  const pairs = students.flatMap((student) => {
    const availableDefaults = student.customized ? [] : classSubjects.filter((subject) => appliesToGroup(subject.group_names, student.group_name)).map((subject) => ({ subjectId: subject.id, subjectType: 'Major' }))
    const assignmentsBySubject = new Map(availableDefaults.map((assignment) => [assignment.subjectId, assignment]))
    for (const assignment of uniqueAssignments) assignmentsBySubject.set(assignment.subjectId, assignment)
    return [...assignmentsBySubject.values()].map((assignment) => ({ studentId: student.id, ...assignment }))
  })
  for (let offset = 0; offset < pairs.length; offset += 100) {
    const chunk = pairs.slice(offset, offset + 100)
    const values = chunk.map(() => '(?, ?, ?, ?)').join(', ')
    statements.push(env.CONTROL_DB.prepare(`INSERT INTO student_subjects (school_id, student_id, subject_id, subject_type) VALUES ${values} ON CONFLICT (school_id, student_id, subject_id) DO UPDATE SET subject_type = excluded.subject_type`)
      .bind(...chunk.flatMap((entry) => [allowed.schoolId, entry.studentId, entry.subjectId, entry.subjectType])))
  }
  await env.CONTROL_DB.batch(statements)
  return apiJson({ ok: true, students: students.length, assignments: pairs.length })
}
