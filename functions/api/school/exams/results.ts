import { apiJson, getSchoolAccess } from '../../../_lib/school-access'
import type { Env } from '../../../_lib/auth'

type MarkingType = { name: string; fullMark: number; passMark: number; convertTo?: number | null; convertPass?: number | null }
type RawRow = { exam_subject_id: string; subject_id: string; subject_name: string; subject_code: string | null; subject_full_mark: number; subject_pass_mark: number; marking_types: string; student_id: string; student_code: string; roll_number: string; full_name: string; full_name_bn: string | null; group_name: string | null; subject_type: string; marks: string | null; is_absent: number | null }
const gradeFor = (percent: number) => percent >= 80 ? { grade: 'A+', point: 5 } : percent >= 70 ? { grade: 'A', point: 4 } : percent >= 60 ? { grade: 'A-', point: 3.5 } : percent >= 50 ? { grade: 'B', point: 3 } : percent >= 40 ? { grade: 'C', point: 2 } : percent >= 33 ? { grade: 'D', point: 1 } : { grade: 'F', point: 0 }

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const schoolId = new URL(request.url).searchParams.get('schoolId')?.trim() || ''
  const examId = new URL(request.url).searchParams.get('examId')?.trim() || ''
  if (!schoolId || !examId) return apiJson({ error: 'School and exam IDs are required.' }, 400)
  const allowed = await getSchoolAccess(request, env, schoolId)
  if (allowed.response) return allowed.response
  const exam = await env.CONTROL_DB.prepare(`SELECT exams.*, classes.name AS class_name FROM exams INNER JOIN classes ON classes.id = exams.class_id AND classes.school_id = exams.school_id WHERE exams.id = ? AND exams.school_id = ?`).bind(examId, schoolId).first<Record<string, unknown>>()
  if (!exam) return apiJson({ error: 'Exam not found.' }, 404)
  const { results = [] } = await env.CONTROL_DB.prepare(`SELECT exam_subjects.id AS exam_subject_id, exam_subjects.subject_id, subjects.name AS subject_name, subjects.code AS subject_code,
    exam_subjects.full_mark AS subject_full_mark, exam_subjects.pass_mark AS subject_pass_mark, exam_subjects.marking_types,
    students.id AS student_id, students.student_code, students.roll_number, students.full_name, students.full_name_bn, students.group_name,
    CASE WHEN COALESCE(profiles.customized, 0) = 1 THEN COALESCE(student_subjects.subject_type, 'Major') ELSE 'Major' END AS subject_type,
    exam_marks.marks, exam_marks.is_absent
    FROM exam_subjects INNER JOIN subjects ON subjects.id = exam_subjects.subject_id AND subjects.school_id = exam_subjects.school_id
    INNER JOIN students ON students.school_id = exam_subjects.school_id AND students.class_id = exam_subjects.class_id AND students.status = 'active'
    LEFT JOIN student_subject_profiles profiles ON profiles.school_id = students.school_id AND profiles.student_id = students.id
    LEFT JOIN student_subjects ON student_subjects.school_id = students.school_id AND student_subjects.student_id = students.id AND student_subjects.subject_id = exam_subjects.subject_id
    LEFT JOIN exam_marks ON exam_marks.school_id = exam_subjects.school_id AND exam_marks.exam_subject_id = exam_subjects.id AND exam_marks.student_id = students.id
    WHERE exam_subjects.school_id = ? AND exam_subjects.exam_id = ? AND (COALESCE(profiles.customized, 0) = 0 OR student_subjects.subject_id IS NOT NULL)
    ORDER BY CAST(students.roll_number AS INTEGER), students.roll_number, students.full_name, exam_subjects.sort_order, subjects.name`).bind(schoolId, examId).all<RawRow>()
  const students = new Map<string, { id: string; studentCode: string; roll: string; name: string; nameBn: string | null; group: string | null; subjects: Array<Record<string, unknown>>; total: number; fullMark: number; failed: boolean; incomplete: boolean; majorPoints: number[]; fourthBonus: number }>()
  const subjectHeaders = new Map<string, { id: string; name: string; code: string | null; fullMark: number }>()
  for (const row of results) {
    subjectHeaders.set(row.exam_subject_id, { id: row.exam_subject_id, name: row.subject_name, code: row.subject_code, fullMark: row.subject_full_mark })
    let student = students.get(row.student_id)
    if (!student) {
      student = { id: row.student_id, studentCode: row.student_code, roll: row.roll_number, name: row.full_name, nameBn: row.full_name_bn, group: row.group_name, subjects: [], total: 0, fullMark: 0, failed: false, incomplete: false, majorPoints: [], fourthBonus: 0 }
      students.set(row.student_id, student)
    }
    let types: MarkingType[] = []
    let marks: Record<string, number> = {}
    try { types = JSON.parse(row.marking_types) as MarkingType[] } catch { /* invalid config */ }
    try { marks = JSON.parse(row.marks || '{}') as Record<string, number> } catch { /* no marks yet */ }
    const entered = row.is_absent === 1 || Object.keys(marks).length > 0
    const converted: number[] = []
    let componentFailed = false
    let missingComponent = false
    for (const type of types) {
      if (row.is_absent === 1) { componentFailed = true; continue }
      const raw = marks[type.name]
      if (typeof raw !== 'number' || !Number.isFinite(raw)) { missingComponent = true; continue }
      if (raw < type.passMark) componentFailed = true
      converted.push(type.convertTo ? raw * type.convertTo / type.fullMark : raw)
    }
    const total = row.is_absent === 1 ? 0 : converted.reduce((sum, value) => sum + value, 0)
    const percent = row.subject_full_mark > 0 ? total / row.subject_full_mark * 100 : 0
    const grade = gradeFor(percent)
    const complete = entered && (row.is_absent === 1 || (!missingComponent && types.length > 0))
    const passed = complete && row.is_absent !== 1 && !componentFailed && total >= row.subject_pass_mark
    student.subjects.push({ id: row.exam_subject_id, subjectId: row.subject_id, name: row.subject_name, type: row.subject_type, total: entered ? Math.round(total * 100) / 100 : null, fullMark: row.subject_full_mark, passMark: row.subject_pass_mark, grade: complete ? grade.grade : '—', point: complete ? grade.point : null, absent: row.is_absent === 1, complete, passed: complete ? passed : null })
    if (entered) { student.total += total; student.fullMark += row.subject_full_mark }
    if (row.subject_type === 'Major') {
      if (!complete) student.incomplete = true
      else { if (!passed) student.failed = true; student.majorPoints.push(passed ? grade.point : 0) }
    }
    if (row.subject_type === 'Fourth' && entered && passed) student.fourthBonus = Math.max(student.fourthBonus, Math.max(grade.point - 2, 0))
  }
  const tabulation = [...students.values()].map((student) => {
    const gpa = student.majorPoints.length ? Math.min(5, student.majorPoints.reduce((sum, point) => sum + point, 0) / student.majorPoints.length + student.fourthBonus / Math.max(student.majorPoints.length, 1)) : 0
    const percent = student.fullMark ? student.total / student.fullMark * 100 : 0
    return { ...student, total: Math.round(student.total * 100) / 100, fullMark: student.fullMark, percentage: Math.round(percent * 100) / 100, gpa: student.failed || student.incomplete ? 0 : Math.round(gpa * 100) / 100, result: student.incomplete ? 'Incomplete' : student.failed || !student.majorPoints.length ? 'Fail' : 'Pass' }
  }).sort((a, b) => Number(a.roll) - Number(b.roll) || a.roll.localeCompare(b.roll) || a.name.localeCompare(b.name))
  const ranked = [...tabulation].filter((student) => student.result === 'Pass').sort((a, b) => b.gpa - a.gpa || b.total - a.total || Number(a.roll) - Number(b.roll))
  let lastKey = ''
  let position = 0
  for (const student of ranked) { const key = `${student.gpa}:${student.total}`; if (key !== lastKey) position += 1; lastKey = key; (student as typeof student & { position?: number }).position = position }
  const positions = new Map(ranked.map((student) => [student.id, student.position || null]))
  const passed = tabulation.filter((student) => student.result === 'Pass').length
  return apiJson({ exam, subjects: [...subjectHeaders.values()], students: tabulation.map((student) => ({ ...student, position: positions.get(student.id) || null })), summary: { students: tabulation.length, passed, failed: tabulation.length - passed, subjects: subjectHeaders.size } })
}
