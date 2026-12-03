import { useEffect, useMemo, useState } from 'react'
import { Printer, Search, SlidersHorizontal } from 'lucide-react'
import './ExamAttendancePages.css'

type Exam = { id: string; name: string; exam_code: string; class_id: string; category: string; starts_on: string; class_name: string }
type Section = { id: string; name: string }
type Student = { id: string; student_code: string; roll_number: string; full_name: string; full_name_bn: string | null; gender: string | null; group_name: string; section_id: string | null; section_name: string | null }
type Subject = { subject_id: string; subject_name: string; subject_code: string | null }
type Routine = { subject_id: string; exam_date: string | null; start_time: string | null; end_time: string | null }
type Assignment = { student_id: string; subject_id: string | null; customized: number }
type Data = { exams: Exam[]; classes?: Array<{ id: string; name: string }>; exam?: Exam; sections: Section[]; students: Student[]; subjects: Subject[]; routines: Routine[]; assignments: Assignment[]; schoolName: string }
type Filters = { classId: string; examId: string; sectionId: string; group: string; gender: string; startRoll: string; endRoll: string; roomNo: string }
const endpoint = (schoolId: string, category: string, examId = '') => `/api/school/exam-attendance?${new URLSearchParams({ schoolId, category, ...(examId ? { examId } : {}) })}`
async function json<T>(response: Response): Promise<T> { const result = await response.json() as T & { error?: string }; if (!response.ok) throw new Error(result.error || 'Could not load exam attendance data.'); return result }
const numberOrNull = (value: string) => value.trim() === '' ? null : Number(value)
const dateText = (value: string | null) => value ? new Intl.DateTimeFormat('en-BD', { day: '2-digit', month: '2-digit', year: '2-digit', timeZone: 'Asia/Dhaka' }).format(new Date(`${value}T00:00:00+06:00`)) : '—'

export function ExamAttendancePage({ schoolId, category }: { schoolId: string; category: 'main' | 'model' | 'class_test' }) {
  const [data, setData] = useState<Data>({ exams: [], sections: [], students: [], subjects: [], routines: [], assignments: [], schoolName: '' })
  const [filters, setFilters] = useState<Filters>({ classId: '', examId: '', sectionId: '', group: '', gender: '', startRoll: '', endRoll: '', roomNo: '' })
  const [query, setQuery] = useState(''), [signatures, setSignatures] = useState(true), [showSummary, setShowSummary] = useState(true), [loading, setLoading] = useState(true), [error, setError] = useState('')
  async function loadInitial() {
    setLoading(true); setError('')
    try { const result = await json<Data>(await fetch(endpoint(schoolId, category))); setData({ ...result, sections: [], students: [], subjects: [], routines: [], assignments: [], schoolName: '' }) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load exams.') }
    finally { setLoading(false) }
  }
  async function loadExam(examId: string) {
    if (!examId) { setData((current) => ({ ...current, exam: undefined, sections: [], students: [], subjects: [], routines: [], assignments: [], schoolName: '' })); return }
    setLoading(true); setError('')
    try { const result = await json<Data>(await fetch(endpoint(schoolId, category, examId))); setData(result); setFilters((current) => ({ ...current, classId: result.exam?.class_id || current.classId })) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load exam attendance data.') }
    finally { setLoading(false) }
  }
  useEffect(() => { setFilters({ classId: '', examId: '', sectionId: '', group: '', gender: '', startRoll: '', endRoll: '', roomNo: '' }); void loadInitial() }, [schoolId, category])
  const classExams = useMemo(() => data.exams.filter((exam) => !filters.classId || exam.class_id === filters.classId), [data.exams, filters.classId])
  const students = useMemo(() => data.students.filter((student) => {
    const roll = Number(student.roll_number), start = numberOrNull(filters.startRoll), end = numberOrNull(filters.endRoll)
    return (!filters.sectionId || student.section_id === filters.sectionId) && (!filters.group || student.group_name === filters.group) && (!filters.gender || student.gender === filters.gender) && (start === null || roll >= start) && (end === null || roll <= end) && `${student.full_name} ${student.full_name_bn || ''} ${student.student_code} ${student.roll_number}`.toLowerCase().includes(query.toLowerCase())
  }), [data.students, filters.sectionId, filters.group, filters.gender, filters.startRoll, filters.endRoll, query])
  const customizedStudentIds = new Set(data.assignments.filter((item) => item.customized === 1).map((item) => item.student_id))
  const assignedByStudent = new Map<string, Set<string>>()
  for (const item of data.assignments) if (item.subject_id) { const current = assignedByStudent.get(item.student_id) || new Set<string>(); current.add(item.subject_id); assignedByStudent.set(item.student_id, current) }
  const visibleSubjects = data.subjects.filter((subject) => students.some((student) => !customizedStudentIds.has(student.id) || assignedByStudent.get(student.id)?.has(subject.subject_id)))
  const orderedSubjects = [...visibleSubjects].sort((a, b) => (data.routines.find((row) => row.subject_id === a.subject_id)?.exam_date || '9999').localeCompare(data.routines.find((row) => row.subject_id === b.subject_id)?.exam_date || '9999') || a.subject_name.localeCompare(b.subject_name))
  function subjectDate(subjectId: string) { return dateText(data.routines.find((row) => row.subject_id === subjectId)?.exam_date || null) }

  return <section className="exam-attendance-page settings-page">
    <div className="settings-heading attendance-page-heading"><div><div className="eyebrow"><span className="eyebrow-line" /> EXAM SERVICES</div><h1>Exam attendance</h1><p>Prepare a printable attendance register for each paper and room.</p></div>{data.exam && <button className="primary-button attendance-print-button" onClick={() => window.print()} disabled={!students.length}><Printer size={15}/>Print sheet</button>}</div>
    {error && <div className="attendance-error" role="alert">{error}</div>}
    <div className="data-card attendance-filter-card"><div className="attendance-filter-title"><div><span className="attendance-filter-icon"><SlidersHorizontal size={15}/></span><div><h2>Sheet setup</h2><p>Choose exam and student group.</p></div></div><span className="attendance-filter-note">{category === 'model' ? 'Enrolled students only' : 'Active students'}</span></div>
      <div className="attendance-filter-grid"><label>Class *<select value={filters.classId} onChange={(e) => { const classId = e.target.value; setFilters({ ...filters, classId, examId: '', sectionId: '' }); setData((current) => ({ ...current, exam: undefined, sections: [], students: [], subjects: [], routines: [], assignments: [], schoolName: '' })) }}><option value="">Select class</option>{(data.classes || []).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label>Exam *<select value={filters.examId} disabled={!filters.classId} onChange={(e) => { const examId = e.target.value; setFilters({ ...filters, examId, sectionId: '' }); void loadExam(examId) }}><option value="">Select exam</option>{classExams.map((exam) => <option key={exam.id} value={exam.id}>{exam.name} · {exam.starts_on}</option>)}</select></label>{data.exam && <><label>Section<select value={filters.sectionId} onChange={(e) => setFilters({ ...filters, sectionId: e.target.value })}><option value="">All sections</option>{data.sections.map((section) => <option key={section.id} value={section.id}>{section.name}</option>)}</select></label><label>Group<select value={filters.group} onChange={(e) => setFilters({ ...filters, group: e.target.value })}><option value="">All groups</option>{['Common', 'Science', 'Humanities', 'Business Studies'].map((group) => <option key={group}>{group}</option>)}</select></label><label>Gender<select value={filters.gender} onChange={(e) => setFilters({ ...filters, gender: e.target.value })}><option value="">All genders</option><option>Male</option><option>Female</option><option>Other</option></select></label><label>Start roll<input type="number" min="0" value={filters.startRoll} onChange={(e) => setFilters({ ...filters, startRoll: e.target.value })} placeholder="Any"/></label><label>End roll<input type="number" min="0" value={filters.endRoll} onChange={(e) => setFilters({ ...filters, endRoll: e.target.value })} placeholder="Any"/></label><label>Room number<input value={filters.roomNo} maxLength={40} onChange={(e) => setFilters({ ...filters, roomNo: e.target.value })} placeholder="Optional"/></label></>}</div>
      {data.exam && <div className="attendance-options"><label><input type="checkbox" checked={showSummary} onChange={(e) => setShowSummary(e.target.checked)}/>Include total present row</label><label><input type="checkbox" checked={signatures} onChange={(e) => setSignatures(e.target.checked)}/>Include invigilator signature row</label></div>}
    </div>
    {loading && <div className="data-card attendance-empty">Loading exam attendance…</div>}
    {!loading && !data.exam && <div className="data-card attendance-empty"><strong>Select a class and exam</strong><span>The printable register includes the exam subjects and routine dates.</span></div>}
    {!loading && data.exam && <><div className="attendance-roster-toolbar"><div><strong>Attendance sheet preview</strong><span>{students.length} students · {orderedSubjects.length} paper columns</span></div><label className="attendance-search"><Search size={14}/><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a student or roll"/></label></div>
      {students.length && orderedSubjects.length ? <div className="data-card attendance-preview-card"><div className="attendance-print-header"><div><span>DIGIVERSE · EXAM SERVICES</span><h2>{data.schoolName}</h2><strong>EXAMINEE ATTENDANCE SHEET</strong></div><div className="attendance-header-meta"><span><b>Exam</b>{data.exam.name}</span><span><b>Class</b>{data.exam.class_name}</span><span><b>Section</b>{data.sections.find((item) => item.id === filters.sectionId)?.name || 'All sections'}</span><span><b>Group</b>{filters.group || 'All groups'}</span><span><b>Room</b>{filters.roomNo || '—'}</span></div></div><div className="attendance-table-scroll"><table className="data-table attendance-table"><thead><tr><th className="attendance-sl">No.</th><th className="attendance-student">Student name</th><th className="attendance-roll">Roll</th>{orderedSubjects.map((subject) => <th className="attendance-paper" key={subject.subject_id}><strong>{subject.subject_name}</strong>{subject.subject_code && <small>{subject.subject_code}</small>}<small>{subjectDate(subject.subject_id)}</small></th>)}</tr></thead><tbody>{students.map((student, index) => <tr key={student.id}><td>{index + 1}</td><td><strong>{student.full_name}</strong>{student.full_name_bn && <small>{student.full_name_bn}</small>}</td><td>{student.roll_number}</td>{orderedSubjects.map((subject) => <td className="attendance-mark-cell" key={subject.subject_id}></td>)}</tr>)}</tbody>{(showSummary || signatures) && <tfoot>{showSummary && <tr><th colSpan={3}>Total present students</th>{orderedSubjects.map((subject) => <td key={subject.subject_id}></td>)}</tr>}{signatures && <tr><th colSpan={3}>Invigilator signature</th>{orderedSubjects.map((subject) => <td key={subject.subject_id}></td>)}</tr>}</tfoot>}</table></div><div className="attendance-print-foot">Printed {new Intl.DateTimeFormat('en-BD', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Dhaka' }).format(new Date())} · DigiVerse</div></div> : <div className="data-card attendance-empty"><strong>{students.length ? 'No exam subjects are assigned' : 'No students match these filters'}</strong><span>{students.length ? 'Assign subjects to the exam before generating its attendance sheet.' : 'Adjust the class, section, group, gender, or roll filters.'}</span></div>}
    </>}
  </section>
}
