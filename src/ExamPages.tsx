import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, BookOpenCheck, CalendarDays, Check, ClipboardList, Plus, Search, Settings2, X } from 'lucide-react'
import './ExamPages.css'
import './ExamResults.css'

type ClassRow = { id: string; name: string; status: string }
type Exam = { id: string; school_id: string; class_id: string; class_name: string; exam_code: string; name: string; category: 'main' | 'model' | 'class_test'; starts_on: string; ends_on: string | null; status: string; result_status: string; is_visible: number; result_sheet_name: string | null; subject_count: number; mark_count: number }
type SubjectChoice = { id: string; name: string; code: string | null; marking_types: string; teacher_id: string | null }
type MarkType = { name: string; fullMark: number; passMark: number; convertTo: number | null; convertPass: number | null }
type ExamSubject = { id: string; exam_id: string; subject_id: string; subject_name: string; subject_code: string | null; teacher_id: string | null; teacher_name: string | null; full_mark: number; pass_mark: number; marking_types: string; entered_count: number }
type StudentMark = { id: string; student_code: string; roll_number: string; full_name: string; full_name_bn: string | null; marks: string | null; is_absent: number | null; remarks: string | null }
type ResultRow = { id: string; studentCode: string; roll: string; name: string; group: string | null; total: number; fullMark: number; percentage: number; gpa: number; result: string; position: number | null; subjects: Array<{ id: string; name: string; total: number | null; fullMark: number; grade: string; absent: boolean; complete: boolean; passed: boolean | null }> }
type MarkRecord = { marks: Record<string, string>; isAbsent: boolean; remarks: string }
const categoryNames: Record<string, string> = { main: 'Main exam', model: 'Model test', class_test: 'Class test' }
const todayValue = () => { const today = new Date(); return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}` }
const api = (schoolId: string, path: string, params: Record<string, string> = {}) => {
  const query = new URLSearchParams({ schoolId, ...params })
  return `/api/school/${path}?${query}`
}
async function readJson<T>(response: Response): Promise<T> {
  const result = await response.json() as T & { error?: string }
  if (!response.ok) throw new Error(result.error || 'The request could not be completed.')
  return result
}
function parseTypes(value: string | null | undefined): MarkType[] {
  try {
    const data = JSON.parse(value || '[]') as Array<string | Partial<MarkType>>
    const types = data.flatMap((raw) => {
      if (typeof raw === 'string') return [{ name: raw, fullMark: 100, passMark: 33, convertTo: null, convertPass: null }]
      if (typeof raw?.name === 'string' && raw.name.trim()) { const option = raw as Partial<MarkType> & { totalMark?: number }; return [{ name: option.name!, fullMark: Number(option.fullMark) || Number(option.totalMark) || 100, passMark: option.passMark == null ? 33 : Number(option.passMark), convertTo: option.convertTo == null ? null : Number(option.convertTo), convertPass: option.convertPass == null ? null : Number(option.convertPass) }] }
      return []
    })
    return types.slice(0, 12)
  } catch { return [] }
}

export function ExamsPage({ schoolId, initialCategory = 'main', initialView = 'exams' }: { schoolId: string; initialCategory?: string; initialView?: 'exams' | 'marks' }) {
  const [exams, setExams] = useState<Exam[]>([])
  const [classes, setClasses] = useState<ClassRow[]>([])
  const [loading, setLoading] = useState(true)
  const [view, setView] = useState<'exams' | 'subjects' | 'marks' | 'results'>(initialView === 'marks' ? 'exams' : initialView)
  const [category, setCategory] = useState(initialCategory)
  const [selectedExam, setSelectedExam] = useState<Exam | null>(null)
  const [examSubjects, setExamSubjects] = useState<ExamSubject[]>([])
  const [subjectChoices, setSubjectChoices] = useState<SubjectChoice[]>([])
  const [teachers, setTeachers] = useState<Array<{ id: string; full_name: string }>>([])
  const [selectedSubject, setSelectedSubject] = useState('')
  const [markSubject, setMarkSubject] = useState<ExamSubject | null>(null)
  const [students, setStudents] = useState<StudentMark[]>([])
  const [resultRows, setResultRows] = useState<ResultRow[]>([])
  const [resultSummary, setResultSummary] = useState({ students: 0, passed: 0, failed: 0, subjects: 0 })
  const [records, setRecords] = useState<Record<string, MarkRecord>>({})
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Exam | null>(null)
  const [examForm, setExamForm] = useState({ classId: '', examCode: '', name: '', category: 'main', startsOn: todayValue(), endsOn: '', status: 'scheduled', resultStatus: 'draft', isVisible: true, resultSheetName: '' })
  const [subjectForm, setSubjectForm] = useState({ teacherId: '', fullMark: '100', passMark: '33', types: [] as MarkType[] })
  const [search, setSearch] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState(false)

  async function loadExams() {
    setLoading(true); setError('')
    try { const result = await readJson<{ exams: Exam[]; classes: ClassRow[] }>(await fetch(api(schoolId, 'exams'))); setExams(result.exams); setClasses(result.classes) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load exams.') }
    finally { setLoading(false) }
  }
  useEffect(() => { void loadExams() }, [schoolId])

  async function loadExamSubjects(exam: Exam) {
    setError('')
    try {
      const result = await readJson<{ assigned: ExamSubject[]; choices: SubjectChoice[]; teachers: Array<{ id: string; full_name: string }> }>(await fetch(api(schoolId, 'exams/subjects', { examId: exam.id })))
      setExamSubjects(result.assigned); setSubjectChoices(result.choices); setTeachers(result.teachers); setSelectedExam(exam); setView('subjects')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load exam subjects.') }
  }
  async function loadResults(exam: Exam) {
    setError('')
    try { const result = await readJson<{ students: ResultRow[]; summary: typeof resultSummary }>(await fetch(api(schoolId, 'exams/results', { examId: exam.id }))); setResultRows(result.students); setResultSummary(result.summary); setSelectedExam(exam); setView('results') }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not calculate the exam results.') }
  }
  function openNewExam() { setEditing(null); setExamForm({ classId: classes.find((entry) => entry.status === 'active')?.id || '', examCode: '', name: '', category: category === 'all' ? 'main' : category, startsOn: todayValue(), endsOn: '', status: 'scheduled', resultStatus: 'draft', isVisible: true, resultSheetName: '' }); setFormOpen(true) }
  function openEditExam(exam: Exam) { setEditing(exam); setExamForm({ classId: exam.class_id, examCode: exam.exam_code, name: exam.name, category: exam.category, startsOn: exam.starts_on, endsOn: exam.ends_on || '', status: exam.status, resultStatus: exam.result_status, isVisible: exam.is_visible === 1, resultSheetName: exam.result_sheet_name || '' }); setFormOpen(true) }
  async function saveExam(event: React.FormEvent) {
    event.preventDefault(); setSaving(true); setError(''); setNotice('')
    try { await readJson(await fetch(api(schoolId, 'exams'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...examForm, id: editing?.id }) })); setFormOpen(false); setNotice(editing ? 'Exam details saved.' : 'Exam created. Add the exam subjects next.'); await loadExams() }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save exam.') }
    finally { setSaving(false) }
  }
  async function archiveExam(exam: Exam) {
    if (!window.confirm(`Archive “${exam.name}”? Marks and exam details will remain available.`)) return
    try { await readJson(await fetch(api(schoolId, 'exams', { id: exam.id }), { method: 'DELETE' })); setNotice('Exam archived.'); await loadExams() }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not archive exam.') }
  }
  function chooseSubject(id: string) {
    setSelectedSubject(id)
    const choice = subjectChoices.find((entry) => entry.id === id)
    const types = parseTypes(choice?.marking_types)
    const standardTypes = types.length ? types : [{ name: 'Written', fullMark: 100, passMark: 33, convertTo: null, convertPass: null }]
    const total = standardTypes.reduce((sum, entry) => sum + (entry.convertTo ?? entry.fullMark), 0)
    setSubjectForm({ teacherId: choice?.teacher_id || '', fullMark: String(total || 100), passMark: String(Math.min(33, total || 100)), types: standardTypes })
  }
  async function saveSubject(event: React.FormEvent) {
    event.preventDefault(); if (!selectedExam || !selectedSubject) return
    setSaving(true); setError('')
    try { await readJson(await fetch(api(schoolId, 'exams/subjects'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ examId: selectedExam.id, subjectId: selectedSubject, teacherId: subjectForm.teacherId, fullMark: Number(subjectForm.fullMark), passMark: Number(subjectForm.passMark), markingTypes: subjectForm.types }) })); setSelectedSubject(''); await loadExamSubjects(selectedExam); setView('subjects'); setNotice('Subject marking settings saved.') }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save subject settings.') }
    finally { setSaving(false) }
  }
  async function removeSubject(subject: ExamSubject) {
    if (!window.confirm(`Remove ${subject.subject_name} from this exam?`)) return
    try { await readJson(await fetch(api(schoolId, 'exams/subjects', { id: subject.id }), { method: 'DELETE' })); if (selectedExam) await loadExamSubjects(selectedExam); setNotice('Subject removed from the exam.') }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not remove subject.') }
  }
  async function openMarks(subject: ExamSubject) {
    setError(''); setSearch('')
    try {
      const result = await readJson<{ subject: Record<string, unknown>; students: StudentMark[] }>(await fetch(api(schoolId, 'exams/marks', { examSubjectId: subject.id })))
      const next: Record<string, MarkRecord> = {}
      for (const student of result.students) { let marks: Record<string, string> = {}; try { marks = Object.fromEntries(Object.entries(JSON.parse(student.marks || '{}') as Record<string, number>).map(([key, value]) => [key, String(value)])) } catch { /* empty marks */ } next[student.id] = { marks, isAbsent: student.is_absent === 1, remarks: student.remarks || '' } }
      setStudents(result.students); setRecords(next); setMarkSubject(subject); setView('marks')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load mark entry.') }
  }
  async function saveMarks() {
    if (!markSubject) return
    setSaving(true); setError(''); setNotice('')
    try { const response = await fetch(api(schoolId, 'exams/marks'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ examSubjectId: markSubject.id, records: students.map((student) => ({ studentId: student.id, ...records[student.id] })) }) }); const result = await readJson<{ saved: number }>(response); setNotice(`Saved marks for ${result.saved} students.`) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save marks.') }
    finally { setSaving(false) }
  }

  const filtered = useMemo(() => exams.filter((exam) => (category === 'all' || exam.category === category) && `${exam.name} ${exam.exam_code} ${exam.class_name}`.toLowerCase().includes(search.toLowerCase()) && exam.status !== 'archived'), [exams, category, search])
  const markTypes = markSubject ? parseTypes(markSubject.marking_types) : []
  const filteredStudents = students.filter((student) => `${student.full_name} ${student.full_name_bn || ''} ${student.student_code} ${student.roll_number}`.toLowerCase().includes(search.toLowerCase()))

  return <section className="settings-page exam-page">
    <div className="settings-heading"><div><div className="eyebrow"><span className="eyebrow-line" /> ACADEMIC ASSESSMENT</div><h1>{view === 'marks' ? 'Enter exam marks' : view === 'subjects' || view === 'results' ? selectedExam?.name : 'Exams'}</h1><p>{view === 'marks' ? `${selectedExam?.class_name} · ${markSubject?.subject_name}` : view === 'subjects' ? `${selectedExam?.class_name} · Configure subjects and marks` : view === 'results' ? `${selectedExam?.class_name} · Tabulation and standings` : 'Plan class exams, set marking rules, and manage results.'}</p></div>{view === 'exams' && <button className="primary-button exam-new-button" onClick={openNewExam}><Plus size={15} /> New exam</button>}{view !== 'exams' && <button className="quiet-button exam-back-button" onClick={() => { setView(view === 'marks' || view === 'results' ? 'subjects' : 'exams'); setError(''); setNotice('') }}><ArrowLeft size={15} /> {view === 'marks' || view === 'results' ? 'Subjects' : 'All exams'}</button>}</div>
    {error && <div className="form-error exam-message" role="alert">{error}</div>}{notice && <div className="form-success exam-message" role="status">{notice}</div>}

    {view === 'exams' && <><div className="exam-toolbar"><div className="exam-category-tabs">{[['main', 'Main exams'], ['model', 'Model tests'], ['class_test', 'Class tests'], ['all', 'All exams']].map(([id, label]) => <button className={category === id ? 'selected' : ''} key={id} onClick={() => setCategory(id)}>{label}</button>)}</div><label className="student-search"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search exam, code, class" /></label></div>
      <div className="data-card exam-list-card"><div className="data-card-header"><div><h2>Exam schedule</h2><p>{filtered.length} {filtered.length === 1 ? 'exam' : 'exams'} · {classes.filter((entry) => entry.status === 'active').length} active classes</p></div></div>{loading ? <div className="data-empty">Loading exams…</div> : filtered.length === 0 ? <div className="data-empty"><ClipboardList size={22} /><strong>No exams here yet</strong><span>Create an exam, then configure subjects and component marks.</span></div> : <div className="exam-card-grid">{filtered.map((exam) => <article className="exam-card" key={exam.id}><div className="exam-card-top"><span className={`exam-category-tag ${exam.category}`}>{categoryNames[exam.category]}</span><span className={`exam-status-tag ${exam.status}`}>{exam.status.replace('_', ' ')}</span></div><h2>{exam.name}</h2><p className="exam-card-class">{exam.class_name} <span>·</span> {exam.exam_code}</p><div className="exam-card-date"><CalendarDays size={14} />{exam.starts_on}{exam.ends_on && exam.ends_on !== exam.starts_on ? ` – ${exam.ends_on}` : ''}</div><div className="exam-card-stats"><span><BookOpenCheck size={14} /> {exam.subject_count} subjects</span><span><ClipboardList size={14} /> {exam.mark_count} marks saved</span></div><div className="exam-card-actions"><button className="primary-button" onClick={() => void loadExamSubjects(exam)}><Settings2 size={14} /> Manage exam</button><button className="quiet-button" onClick={() => openEditExam(exam)}>Edit</button><button className="quiet-button archive-action" onClick={() => void archiveExam(exam)}>Archive</button></div></article>)}</div>}</div></>}

    {view === 'subjects' && selectedExam && <div className="exam-subject-layout"><section className="data-card exam-subject-list"><div className="data-card-header exam-subject-header"><div><h2>Exam subjects</h2><p>Use class curriculum, then set the full marks and marking components.</p></div><button className="quiet-button" onClick={() => void loadResults(selectedExam)} disabled={!examSubjects.length}>View results</button></div>{examSubjects.length === 0 ? <div className="data-empty"><BookOpenCheck size={22} /><strong>No subjects added</strong><span>Add subjects from {selectedExam.class_name}’s assigned curriculum.</span></div> : <div className="exam-subject-cards">{examSubjects.map((subject) => { const types = parseTypes(subject.marking_types); return <article className="exam-subject-card" key={subject.id}><div className="exam-subject-name"><strong>{subject.subject_name}</strong><small>{subject.subject_code || 'No subject code'}{subject.teacher_name ? ` · ${subject.teacher_name}` : ''}</small></div><div className="exam-subject-mark-summary"><span>{subject.full_mark} full</span><span>{subject.pass_mark} pass</span><span>{types.map((type) => `${type.name} ${type.fullMark}`).join(' · ')}</span></div><div className="exam-subject-actions"><button className="primary-button" onClick={() => void openMarks(subject)}>Enter marks</button><button className="quiet-button" onClick={() => { setSelectedSubject(subject.subject_id); setSubjectForm({ teacherId: subject.teacher_id || '', fullMark: String(subject.full_mark), passMark: String(subject.pass_mark), types }); document.getElementById('exam-subject-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }}>Edit settings</button><button className="quiet-button archive-action" onClick={() => void removeSubject(subject)} disabled={subject.entered_count > 0}>{subject.entered_count > 0 ? 'Marks saved' : 'Remove'}</button></div></article> })}</div>}</section>
      <form className="data-card exam-subject-form" id="exam-subject-form" onSubmit={(event) => void saveSubject(event)}><div className="exam-form-icon"><BookOpenCheck size={18} /></div><h2>{examSubjects.some((entry) => entry.subject_id === selectedSubject) ? 'Edit exam subject' : 'Add exam subject'}</h2><p>Components can be entered as separate marks and converted to a weighted result.</p><label>Class subject<select value={selectedSubject} onChange={(event) => chooseSubject(event.target.value)} required><option value="">Choose a subject</option>{subjectChoices.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}{subject.code ? ` · ${subject.code}` : ''}</option>)}</select></label><label>Marking teacher<select value={subjectForm.teacherId} onChange={(event) => setSubjectForm({ ...subjectForm, teacherId: event.target.value })}><option value="">Use subject teacher</option>{teachers.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.full_name}</option>)}</select></label><div className="exam-number-fields"><label>Subject full mark<input type="number" min="0.01" max="10000" step="0.01" value={subjectForm.fullMark} onChange={(event) => setSubjectForm({ ...subjectForm, fullMark: event.target.value })} required /></label><label>Subject pass mark<input type="number" min="0" max={subjectForm.fullMark} step="0.01" value={subjectForm.passMark} onChange={(event) => setSubjectForm({ ...subjectForm, passMark: event.target.value })} required /></label></div><div className="exam-marking-list"><div className="exam-marking-list-head"><strong>Mark components</strong><button type="button" className="text-action" onClick={() => setSubjectForm({ ...subjectForm, types: [...subjectForm.types, { name: '', fullMark: 0, passMark: 0, convertTo: null, convertPass: null }].slice(0, 12) })} disabled={subjectForm.types.length >= 12}><Plus size={13} /> Add</button></div>{subjectForm.types.map((type, index) => <div className="exam-marking-row" key={`${index}-${type.name}`}><label>Component<input value={type.name} maxLength={50} onChange={(event) => setSubjectForm({ ...subjectForm, types: subjectForm.types.map((row, i) => i === index ? { ...row, name: event.target.value } : row) })} required /></label><label>Full<input type="number" min="0.01" step="0.01" value={type.fullMark || ''} onChange={(event) => setSubjectForm({ ...subjectForm, types: subjectForm.types.map((row, i) => i === index ? { ...row, fullMark: Number(event.target.value) } : row) })} required /></label><label>Pass<input type="number" min="0" max={type.fullMark} step="0.01" value={type.passMark} onChange={(event) => setSubjectForm({ ...subjectForm, types: subjectForm.types.map((row, i) => i === index ? { ...row, passMark: Number(event.target.value) } : row) })} /></label><button type="button" className="icon-button" aria-label={`Remove ${type.name || 'marking'} component`} onClick={() => setSubjectForm({ ...subjectForm, types: subjectForm.types.filter((_, i) => i !== index) })}><X size={14} /></button></div>)}</div><button className="primary-button" disabled={saving || !selectedSubject}>{saving ? 'Saving…' : 'Save exam subject'}</button></form></div>}

    {view === 'marks' && selectedExam && markSubject && <section className="data-card exam-marks-card"><div className="data-card-header exam-marks-heading"><div><h2>{markSubject.subject_name} · Mark entry</h2><p>{selectedExam.name} · {selectedExam.class_name} · {students.length} eligible students</p></div><button className="primary-button" onClick={() => void saveMarks()} disabled={saving || students.length === 0}><Check size={14} /> {saving ? 'Saving…' : 'Save marks'}</button></div><div className="exam-mark-tools"><label className="student-search"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find name, student ID or roll" /></label><span>Enter marks by component. Students with customized subject lists are filtered automatically.</span></div>{students.length === 0 ? <div className="data-empty"><strong>No eligible students found</strong><span>Check enrollment and student subject assignments.</span></div> : <div className="table-scroll"><table className="data-table exam-marks-table"><thead><tr><th>Roll</th><th>Student</th>{markTypes.map((type) => <th key={type.name}>{type.name}<small>{type.fullMark} marks</small></th>)}<th>Absent</th><th>Remarks</th></tr></thead><tbody>{filteredStudents.map((student) => { const row = records[student.id] || { marks: {}, isAbsent: false, remarks: '' }; return <tr key={student.id}><td>{student.roll_number}</td><td><strong>{student.full_name}</strong><small className="cell-subtitle">{student.student_code}{student.full_name_bn ? ` · ${student.full_name_bn}` : ''}</small></td>{markTypes.map((type) => <td key={type.name}><input aria-label={`${type.name} marks for ${student.full_name}`} className="mark-entry-input" type="number" min="0" max={type.fullMark} step="0.01" disabled={row.isAbsent} value={row.marks[type.name] || ''} onChange={(event) => setRecords({ ...records, [student.id]: { ...row, marks: { ...row.marks, [type.name]: event.target.value } } })} /></td>)}<td><label className="exam-absent-check"><input type="checkbox" checked={row.isAbsent} onChange={(event) => setRecords({ ...records, [student.id]: { ...row, isAbsent: event.target.checked, marks: event.target.checked ? {} : row.marks } })} />Absent</label></td><td><input className="exam-remark-input" aria-label={`Remarks for ${student.full_name}`} value={row.remarks} maxLength={300} onChange={(event) => setRecords({ ...records, [student.id]: { ...row, remarks: event.target.value } })} placeholder="Optional" /></td></tr> })}</tbody></table></div>}<div className="exam-mobile-save"><button className="primary-button" onClick={() => void saveMarks()} disabled={saving || students.length === 0}>{saving ? 'Saving…' : 'Save marks'}</button></div></section>}

    {view === 'results' && selectedExam && <section className="exam-results-view"><div className="exam-result-metrics"><article><small>Students</small><strong>{resultSummary.students}</strong></article><article><small>Passed</small><strong>{resultSummary.passed}</strong></article><article><small>Failed / incomplete</small><strong>{resultSummary.failed}</strong></article><article><small>Exam subjects</small><strong>{resultSummary.subjects}</strong></article></div><div className="data-card exam-results-card"><div className="data-card-header"><div><h2>Class tabulation</h2><p>Grades use the standard DigiVerse percentage bands; results remain internal until result publishing is built.</p></div><button className="quiet-button" onClick={() => { const lines = [['Roll', 'Student', ...examSubjects.map((subject) => subject.subject_name), 'Total', 'GPA', 'Result', 'Position'], ...resultRows.map((student) => [student.roll, student.name, ...examSubjects.map((subject) => { const mark = student.subjects.find((entry) => entry.id === subject.id); return mark?.total == null ? '—' : `${mark.total}/${mark.fullMark} ${mark.grade}` }), String(student.total), student.gpa.toFixed(2), student.result, student.position ? String(student.position) : '—'])]; const csv = lines.map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(',')).join('\r\n'); const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); const link = document.createElement('a'); link.href = url; link.download = `${selectedExam.exam_code}-tabulation.csv`; link.click(); URL.revokeObjectURL(url) }}>Export CSV</button></div>{resultRows.length ? <div className="table-scroll"><table className="data-table exam-results-table"><thead><tr><th>Roll</th><th>Student</th>{examSubjects.map((subject) => <th key={subject.id}>{subject.subject_name}<small>{subject.full_mark} marks</small></th>)}<th>Total</th><th>GPA</th><th>Result</th><th>Position</th></tr></thead><tbody>{resultRows.map((student) => <tr key={student.id}><td>{student.roll}</td><td><strong>{student.name}</strong><small className="cell-subtitle">{student.studentCode}{student.group ? ` · ${student.group}` : ''}</small></td>{examSubjects.map((subject) => { const mark = student.subjects.find((entry) => entry.id === subject.id); return <td key={subject.id}>{mark?.total == null ? <span className="exam-result-empty">—</span> : <span className={mark.passed ? 'exam-result-pass' : 'exam-result-fail'}>{mark.total}<small>{mark.grade}</small></span>}</td> })}<td><strong>{student.total}/{student.fullMark || 0}</strong></td><td>{student.gpa.toFixed(2)}</td><td><span className={`exam-result-status ${student.result === 'Pass' ? 'pass' : 'fail'}`}>{student.result}</span></td><td>{student.position || '—'}</td></tr>)}</tbody></table></div> : <div className="data-empty"><strong>No students or subjects to calculate</strong><span>Add the class subjects and enroll eligible students first.</span></div>}</div></section>}

    {formOpen && <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) setFormOpen(false) }}><form className="teacher-dialog exam-dialog" onSubmit={(event) => void saveExam(event)}><div className="student-form-heading"><div><div className="student-profile-kicker">EXAM SETUP</div><h2>{editing ? 'Edit exam' : 'Create an exam'}</h2><p>Choose the class and schedule. Add class subjects after saving.</p></div><button type="button" aria-label="Close exam form" className="icon-button" onClick={() => setFormOpen(false)}><X size={16} /></button></div><div className="exam-dialog-grid"><label>Class *<select required value={examForm.classId} onChange={(event) => setExamForm({ ...examForm, classId: event.target.value })}><option value="">Choose class</option>{classes.filter((entry) => entry.status === 'active' || entry.id === examForm.classId).map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></label><label>Exam code *<input required maxLength={40} value={examForm.examCode} onChange={(event) => setExamForm({ ...examForm, examCode: event.target.value })} placeholder="e.g. Half-Yearly-2026" /></label><label className="exam-dialog-wide">Exam name *<input required maxLength={120} value={examForm.name} onChange={(event) => setExamForm({ ...examForm, name: event.target.value })} placeholder="e.g. Half-yearly examination" /></label><label>Exam category<select value={examForm.category} onChange={(event) => setExamForm({ ...examForm, category: event.target.value })}><option value="main">Main exam</option><option value="model">Model test</option><option value="class_test">Class test</option></select></label><label>Exam status<select value={examForm.status} onChange={(event) => setExamForm({ ...examForm, status: event.target.value })}><option value="draft">Draft</option><option value="scheduled">Scheduled</option><option value="in_progress">In progress</option><option value="completed">Completed</option></select></label><label>Starts on *<input required type="date" value={examForm.startsOn} onChange={(event) => setExamForm({ ...examForm, startsOn: event.target.value })} /></label><label>Ends on<input type="date" min={examForm.startsOn} value={examForm.endsOn} onChange={(event) => setExamForm({ ...examForm, endsOn: event.target.value })} /></label><label className="exam-dialog-wide">Result sheet heading<input maxLength={120} value={examForm.resultSheetName} onChange={(event) => setExamForm({ ...examForm, resultSheetName: event.target.value })} placeholder="Optional school-specific heading" /></label><label>Result publication<select value={examForm.resultStatus} onChange={(event) => setExamForm({ ...examForm, resultStatus: event.target.value })}><option value="draft">Keep as draft</option><option value="published">Published</option></select></label><label className="exam-visible-toggle"><input type="checkbox" checked={examForm.isVisible} onChange={(event) => setExamForm({ ...examForm, isVisible: event.target.checked })} /> Show exam on student portal</label></div><div className="student-form-actions"><button className="primary-button" disabled={saving}>{saving ? 'Saving…' : editing ? 'Save changes' : 'Create exam'}</button><button className="quiet-button" type="button" onClick={() => setFormOpen(false)}>Cancel</button></div></form></div>}
  </section>
}
