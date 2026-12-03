import { useEffect, useMemo, useState } from 'react'
import { Printer, Search } from 'lucide-react'
import './AdmitCardPages.css'

type Exam = { id: string; name: string; exam_code: string; class_id: string; category: string; starts_on: string; ends_on: string | null; class_name: string }
type Section = { id: string; name: string }
type Student = { id: string; student_code: string; roll_number: string; full_name: string; full_name_bn: string | null; gender: string | null; religion: string | null; group_name: string; section_id: string | null; section_name: string | null; photo_object_key: string | null; guardian_name: string | null; father_name: string | null; mother_name: string | null }
type Subject = { subject_id: string; subject_name: string; subject_code: string | null }
type Routine = { id: string; subject_id: string | null; exam_date: string | null; start_time: string | null; end_time: string | null; section_id: string | null; gender: string | null; religion: string | null; roll_range: string | null; room_no: string | null; subject_name: string | null }
type SeatToken = { student_id: string; token_number: string; room_no: string | null }
type AdmitData = { exams: Exam[]; classes?: Array<{ id: string; name: string }>; exam?: Exam; sections: Section[]; students: Student[]; subjects: Subject[]; routines: Routine[]; studentSubjects: Array<{ student_id: string; subject_id: string }>; tokens: SeatToken[]; schoolName: string }
type Filters = { classId: string; examId: string; sectionId: string; groupName: string; gender: string; religion: string }
const groups = ['Common', 'Science', 'Humanities', 'Business Studies']
const religions = ['Islam', 'Hinduism', 'Christianity', 'Buddhism', 'Others']
const endpoint = (schoolId: string, category: string, examId = '') => `/api/school/admit-cards?${new URLSearchParams({ schoolId, category, ...(examId ? { examId } : {}) })}`
async function json<T>(response: Response): Promise<T> { const result = await response.json() as T & { error?: string }; if (!response.ok) throw new Error(result.error || 'Could not load admit card data.'); return result }
const rollValue = (value: string) => { const n = Number(value); return Number.isFinite(n) ? n : -1 }
const rollMatches = (roll: string, range: string) => { const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(range); if (!match) return false; const value = rollValue(roll); return value >= Number(match[1]) && value <= Number(match[2] || match[1]) }
const dateLabel = (date: string | null) => date ? new Intl.DateTimeFormat('en-BD', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Dhaka' }).format(new Date(`${date}T00:00:00+06:00`)) : '—'
const timeLabel = (time: string | null) => time ? new Intl.DateTimeFormat('en-BD', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Dhaka' }).format(new Date(`2000-01-01T${time}:00+06:00`)) : '—'

export function AdmitCardPage({ schoolId, category }: { schoolId: string; category: 'main' | 'model' }) {
  const [exams, setExams] = useState<Exam[]>([]), [classes, setClasses] = useState<Array<{ id: string; name: string }>>([]), [data, setData] = useState<AdmitData | null>(null)
  const [filters, setFilters] = useState<Filters>({ classId: '', examId: '', sectionId: '', groupName: '', gender: '', religion: '' })
  const [query, setQuery] = useState(''), [layout, setLayout] = useState<'one' | 'two'>('one'), [selected, setSelected] = useState<string[]>([]), [loading, setLoading] = useState(true), [error, setError] = useState('')
  async function loadExams() {
    setLoading(true); setError('')
    try { const result = await json<AdmitData>(await fetch(endpoint(schoolId, category))); setExams(result.exams); setClasses(result.classes || []) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load exams.') }
    finally { setLoading(false) }
  }
  async function loadExam(examId: string) {
    if (!examId) { setData(null); return }
    setLoading(true); setError('')
    try { const result = await json<AdmitData>(await fetch(endpoint(schoolId, category, examId))); setData(result); setSelected((result.students || []).map((student) => student.id)) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load admit card records.'); setData(null) }
    finally { setLoading(false) }
  }
  useEffect(() => { setData(null); setFilters({ classId: '', examId: '', sectionId: '', groupName: '', gender: '', religion: '' }); void loadExams() }, [schoolId, category])
  const classExams = useMemo(() => exams.filter((exam) => !filters.classId || exam.class_id === filters.classId), [exams, filters.classId])
  const filteredStudents = useMemo(() => (data?.students || []).filter((student) => (!filters.sectionId || student.section_id === filters.sectionId) && (!filters.groupName || student.group_name === filters.groupName) && (!filters.gender || student.gender === filters.gender) && (!filters.religion || student.religion === filters.religion) && `${student.full_name} ${student.full_name_bn || ''} ${student.student_code} ${student.roll_number}`.toLowerCase().includes(query.toLowerCase())), [data, filters.sectionId, filters.groupName, filters.gender, filters.religion, query])
  const visibleIds = filteredStudents.map((student) => student.id)
  const selectedStudents = filteredStudents.filter((student) => selected.includes(student.id))
  function toggleOne(id: string, checked: boolean) { setSelected((current) => checked ? [...new Set([...current, id])] : current.filter((entry) => entry !== id)) }
  function printCards() { if (!selectedStudents.length) { setError('Select at least one student to print.'); return } setError(''); window.print() }
  function getCardRoutines(student: Student) {
    if (!data) return []
    const assigned = new Set(data.studentSubjects.filter((item) => item.student_id === student.id).map((item) => item.subject_id))
    const studentSubjects = data.subjects.filter((subject) => assigned.size ? assigned.has(subject.subject_id) : true)
    return studentSubjects.map((subject) => ({ subject, routine: data.routines.filter((row) => row.subject_id === subject.subject_id).sort((a, b) => Number(Boolean(b.section_id)) - Number(Boolean(a.section_id)))[0] || null }))
  }
  function getRoom(student: Student) {
    if (!data) return '—'
    const token = data.tokens.find((entry) => entry.student_id === student.id)
    if (token?.room_no) return token.room_no
    const match = data.routines.filter((row) => !row.subject_id && row.roll_range && row.room_no && (!row.section_id || row.section_id === student.section_id) && (!row.gender || row.gender === student.gender) && (!row.religion || row.religion === student.religion) && rollMatches(student.roll_number, row.roll_range))
      .sort((a, b) => (Number(Boolean(b.section_id)) + Number(Boolean(b.gender)) + Number(Boolean(b.religion))) - (Number(Boolean(a.section_id)) + Number(Boolean(a.gender)) + Number(Boolean(a.religion))))[0]
    return match?.room_no || '—'
  }

  return <section className="admit-page settings-page">
    <div className="settings-heading admit-page-heading"><div><div className="eyebrow"><span className="eyebrow-line" /> {category === 'model' ? 'MODEL TEST' : 'EXAM MANAGEMENT'}</div><h1>Admit cards</h1><p>Filter eligible students, preview their exam schedule, and print cards or save them as PDF.</p></div>{data && <button className="primary-button admit-print-button" onClick={printCards} disabled={!selectedStudents.length}><Printer size={15}/>Print {selectedStudents.length ? `${selectedStudents.length} card${selectedStudents.length === 1 ? '' : 's'}` : 'selected'}</button>}</div>
    {error && <div className="admit-error" role="alert">{error}</div>}
    <div className="data-card admit-filter-card"><div className="admit-filter-grid"><label>Class<select value={filters.classId} onChange={(event) => { const classId = event.target.value; setFilters({ ...filters, classId, examId: '', sectionId: '' }); setData(null) }}><option value="">All classes</option>{classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label>Exam<select value={filters.examId} onChange={(event) => { const examId = event.target.value; setFilters({ ...filters, examId, sectionId: '' }); void loadExam(examId) }}><option value="">Select exam</option>{classExams.map((exam) => <option key={exam.id} value={exam.id}>{exam.name} · {exam.class_name}</option>)}</select></label>{data && <><label>Section<select value={filters.sectionId} onChange={(event) => { setFilters({ ...filters, sectionId: event.target.value }); setSelected(data.students.map((student) => student.id)) }}><option value="">All sections</option>{data.sections.map((section) => <option key={section.id} value={section.id}>{section.name}</option>)}</select></label><label>Group<select value={filters.groupName} onChange={(event) => { setFilters({ ...filters, groupName: event.target.value }); setSelected(data.students.map((student) => student.id)) }}><option value="">All groups</option>{groups.map((group) => <option key={group}>{group}</option>)}</select></label><label>Gender<select value={filters.gender} onChange={(event) => { setFilters({ ...filters, gender: event.target.value }); setSelected(data.students.map((student) => student.id)) }}><option value="">All genders</option><option>Male</option><option>Female</option><option>Other</option></select></label><label>Religion<select value={filters.religion} onChange={(event) => { setFilters({ ...filters, religion: event.target.value }); setSelected(data.students.map((student) => student.id)) }}><option value="">All religions</option>{religions.map((religion) => <option key={religion}>{religion}</option>)}</select></label></>}</div></div>
    {loading && <div className="data-card admit-empty">Loading admit card data…</div>}
    {!loading && !data && <div className="data-card admit-empty"><strong>Select a class and exam</strong><span>{category === 'model' ? 'Only students enrolled in the model test receive cards.' : 'Choose an exam to filter students and preview cards.'}</span></div>}
    {!loading && data && <><div className="data-card admit-list-card"><div className="data-card-header"><div><h2>{data.exam?.name} <span>· {data.exam?.class_name}</span></h2><p>{filteredStudents.length} student{filteredStudents.length === 1 ? '' : 's'} match these filters{category === 'model' ? ' and are enrolled' : ''}.</p></div><div className="admit-list-actions"><label className="admit-search"><Search size={14}/><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find student or roll"/></label><button className="quiet-button" onClick={() => setSelected((current) => visibleIds.every((id) => current.includes(id)) ? current.filter((id) => !visibleIds.includes(id)) : [...new Set([...current, ...visibleIds])])}>{visibleIds.length && visibleIds.every((id) => selected.includes(id)) ? 'Clear visible' : 'Select visible'}</button></div></div>
      {filteredStudents.length ? <div className="admit-student-list">{filteredStudents.map((student) => <label className="admit-student-row" key={student.id}><input type="checkbox" checked={selected.includes(student.id)} onChange={(event) => toggleOne(student.id, event.target.checked)}/><span className="admit-row-avatar">{student.full_name.slice(0,1).toUpperCase()}</span><span className="admit-row-info"><strong>{student.full_name}</strong><small>Roll {student.roll_number} · {student.student_code}{student.section_name ? ` · ${student.section_name}` : ''}</small></span><span className="admit-row-room">Room {getRoom(student)}</span></label>)}</div> : <div className="admit-empty-inline">No active students match these filters.</div>}</div>
      <div className="admit-preview-toolbar"><div><strong>Print preview</strong><span>{selectedStudents.length} selected</span></div><div><button className={layout === 'one' ? 'selected' : ''} onClick={() => setLayout('one')}>1 per page</button><button className={layout === 'two' ? 'selected' : ''} onClick={() => setLayout('two')}>2 per page</button><button className="admit-select-print" onClick={printCards} disabled={!selectedStudents.length}><Printer size={14}/> Print / PDF</button></div></div>
      <div className={`admit-card-grid ${layout}`}>
        {selectedStudents.map((student) => { const cardSchedules = getCardRoutines(student); const token = data.tokens.find((entry) => entry.student_id === student.id); return <article className="admit-card-preview is-selected" key={student.id}>
          <div className="admit-card-border"><header className="admit-school-header"><div className="admit-school-mark">{data.schoolName.slice(0,1).toUpperCase() || 'D'}</div><div><span>DIGIVERSE · {category === 'model' ? 'MODEL TEST' : 'EXAMINATION'}</span><h2>{data.schoolName}</h2><small>{data.exam?.class_name} · {data.exam?.name} · {data.exam?.exam_code}</small></div></header>
          <div className="admit-card-title">ADMIT CARD</div><div className="admit-card-student"><div className="admit-student-identity"><div><small>STUDENT NAME</small><strong>{student.full_name}</strong>{student.full_name_bn && <span>{student.full_name_bn}</span>}</div><div className="admit-student-meta"><span><small>ROLL</small><strong>{student.roll_number}</strong></span><span><small>STUDENT ID</small><strong>{student.student_code}</strong></span><span><small>SECTION · GROUP</small><strong>{student.section_name || '—'} · {student.group_name || 'Common'}</strong></span><span><small>ROOM · SEAT</small><strong>{getRoom(student)} · {token?.token_number || student.roll_number}</strong></span></div></div><div className="admit-photo">{student.photo_object_key ? <img src={`/api/school/students/photo?schoolId=${encodeURIComponent(schoolId)}&studentId=${encodeURIComponent(student.id)}`} alt={`${student.full_name} portrait`} onError={(event) => { event.currentTarget.hidden = true }}/> : <span>{student.full_name.slice(0,1).toUpperCase()}</span>}</div></div>
          <div className="admit-schedule-heading">EXAMINATION SCHEDULE</div>{cardSchedules.length ? <table className="admit-schedule-table"><thead><tr><th>Subject</th><th>Date</th><th>Time</th><th>Room</th></tr></thead><tbody>{cardSchedules.map(({ subject, routine }) => <tr key={subject.subject_id}><td><strong>{subject.subject_name}</strong>{subject.subject_code && <small>{subject.subject_code}</small>}</td><td>{dateLabel(routine?.exam_date || null)}</td><td>{routine?.start_time ? `${timeLabel(routine.start_time)} – ${timeLabel(routine.end_time)}` : '—'}</td><td>{getRoom(student)}</td></tr>)}</tbody></table> : <div className="admit-no-schedule">No subjects have been scheduled for this exam.</div>}
          <div className="admit-card-footer"><span>Bring this card and arrive at least 15 minutes before each paper.</span><div><i/>Class teacher<span><i/>Head of institution</span></div></div>
          </div></article> })}
      </div>
    </>}
  </section>
}
