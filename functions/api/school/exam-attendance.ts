import { apiJson, getSchoolAccess } from '../../_lib/school-access'
import type { Env } from '../../_lib/auth'

const clean = (value: unknown, max = 100) => typeof value === 'string' ? value.trim().slice(0, max) : ''
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const url = new URL(request.url), schoolId = clean(url.searchParams.get('schoolId'))
  if (!schoolId) return apiJson({ error: 'School ID is required.' }, 400)
  const allowed = await getSchoolAccess(request, env, schoolId)
  if (allowed.response) return allowed.response
  const category = ['main', 'model', 'class_test'].includes(url.searchParams.get('category') || '') ? url.searchParams.get('category')! : 'main'
  const exams = await env.CONTROL_DB.prepare(`SELECT exams.id, exams.name, exams.exam_code, exams.class_id, exams.category, exams.starts_on,
    classes.name AS class_name FROM exams INNER JOIN classes ON classes.id = exams.class_id AND classes.school_id = exams.school_id
    WHERE exams.school_id = ? AND exams.category = ? AND exams.status != 'archived'
    ORDER BY exams.starts_on DESC, exams.name`).bind(schoolId, category).all()
  const examId = clean(url.searchParams.get('examId'))
  if (!examId) {
    const classes = await env.CONTROL_DB.prepare("SELECT id, name FROM classes WHERE school_id = ? AND status = 'active' ORDER BY sort_order, name").bind(schoolId).all()
    return apiJson({ exams: exams.results || [], classes: classes.results || [] })
  }
  const exam = await env.CONTROL_DB.prepare(`SELECT exams.id, exams.name, exams.exam_code, exams.class_id, exams.category, exams.starts_on,
    classes.name AS class_name FROM exams INNER JOIN classes ON classes.id = exams.class_id AND classes.school_id = exams.school_id
    WHERE exams.id = ? AND exams.school_id = ? AND exams.category = ? AND exams.status != 'archived'`)
    .bind(examId, schoolId, category).first<Record<string, unknown>>()
  if (!exam) return apiJson({ error: 'Choose an active exam from this school.' }, 404)
  const [sections, students, subjects, routines, assignments, school] = await Promise.all([
    env.CONTROL_DB.prepare("SELECT id, name FROM sections WHERE school_id = ? AND class_id = ? AND status = 'active' ORDER BY sort_order, name").bind(schoolId, exam.class_id).all(),
    env.CONTROL_DB.prepare(`SELECT students.id, students.student_code, students.roll_number, students.full_name, students.full_name_bn,
      students.gender, students.group_name, students.section_id, sections.name AS section_name
      FROM students LEFT JOIN sections ON sections.id = students.section_id AND sections.school_id = students.school_id
      WHERE students.school_id = ? AND students.class_id = ? AND students.status = 'active'
      ${category === 'model' ? 'AND EXISTS (SELECT 1 FROM exam_students WHERE exam_students.school_id = students.school_id AND exam_students.exam_id = ? AND exam_students.student_id = students.id)' : ''}
      ORDER BY CAST(students.roll_number AS INTEGER), students.roll_number, students.full_name`)
      .bind(...(category === 'model' ? [schoolId, exam.class_id, examId] : [schoolId, exam.class_id])).all(),
    env.CONTROL_DB.prepare(`SELECT exam_subjects.subject_id, subjects.name AS subject_name, subjects.code AS subject_code
      FROM exam_subjects INNER JOIN subjects ON subjects.id = exam_subjects.subject_id AND subjects.school_id = exam_subjects.school_id
      WHERE exam_subjects.school_id = ? AND exam_subjects.exam_id = ? ORDER BY exam_subjects.sort_order, subjects.name`)
      .bind(schoolId, examId).all(),
    env.CONTROL_DB.prepare(`SELECT subject_id, exam_date, start_time, end_time FROM exam_routines
      WHERE school_id = ? AND exam_id = ? AND subject_id IS NOT NULL`).bind(schoolId, examId).all(),
    env.CONTROL_DB.prepare(`SELECT student_subjects.student_id, student_subjects.subject_id, COALESCE(student_subject_profiles.customized, 0) AS customized
      FROM student_subject_profiles LEFT JOIN student_subjects ON student_subjects.school_id = student_subject_profiles.school_id
      AND student_subjects.student_id = student_subject_profiles.student_id
      WHERE student_subject_profiles.school_id = ? AND student_subject_profiles.student_id IN
        (SELECT id FROM students WHERE school_id = ? AND class_id = ? AND status = 'active')`)
      .bind(schoolId, schoolId, exam.class_id).all(),
    env.CONTROL_DB.prepare('SELECT name FROM schools WHERE id = ?').bind(schoolId).first<{ name: string }>(),
  ])
  return apiJson({ exams: exams.results || [], exam, sections: sections.results || [], students: students.results || [], subjects: subjects.results || [], routines: routines.results || [], assignments: assignments.results || [], schoolName: school?.name || '' })
}
