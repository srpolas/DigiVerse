import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, CalendarDays, Clock3, DoorOpen, Plus, Save, Trash2 } from 'lucide-react'
import './ExamRoutinePages.css'

type Exam = { id: string; name: string; exam_code: string; class_id: string; class_name: string; category: string; starts_on: string }
type Subject = { id: string; name: string }
type Routine = { id: string; subject_id: string | null; exam_date: string | null; start_time: string | null; end_time: string | null; section_id: string | null; gender: string | null; religion: string | null; roll_range: string | null; room_no: string | null }
type Section = { id: string; name: string }
type Student = { id: string; roll_number: string; section_id: string | null; gender: string | null; religion: string | null }
type RoomForm = { sectionId: string; gender: string; religion: string; rollRange: string; roomNo: string }
const categoryLabel: Record<string, string> = { main: 'Main exam', model: 'Model test', class_test: 'Class test' }
const api = (schoolId: string, category: string, examId = '') => `/api/school/exam-routines?${new URLSearchParams({ schoolId, category, ...(examId ? { examId } : {}) })}`
async function json<T>(response: Response): Promise<T> { const value = await response.json() as T & { error?: string }; if (!response.ok) throw new Error(value.error || 'Could not complete request.'); return value }
const blankRoom = (): RoomForm => ({ sectionId: '', gender: '', religion: '', rollRange: '', roomNo: '' })

export function ExamRoutinePage({ schoolId, category }: { schoolId: string; category: 'main' | 'model' | 'class_test' }) {
  const [exams, setExams] = useState<Exam[]>([]), [exam, setExam] = useState<Exam | null>(null)
  const [subjects, setSubjects] = useState<Subject[]>([]), [routines, setRoutines] = useState<Routine[]>([]), [sections, setSections] = useState<Section[]>([]), [students, setStudents] = useState<Student[]>([])
  const [schedule, setSchedule] = useState<Record<string, { date: string; start: string; end: string }>>({})
  const [room, setRoom] = useState<RoomForm>(blankRoom()), [loading, setLoading] = useState(true), [saving, setSaving] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('')

  async function loadList() {
    setLoading(true); setError('')
    try { const result = await json<{ exams: Exam[] }>(await fetch(api(schoolId, category))); setExams(result.exams) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load exams.') }
    finally { setLoading(false) }
  }
  async function openExam(selected: Exam) {
    setLoading(true); setError(''); setNotice('')
    try {
      const result = await json<{ exam: Exam; subjects: Subject[]; routines: Routine[]; sections: Section[]; students: Student[] }>(await fetch(api(schoolId, category, selected.id)))
      setExam(result.exam); setSubjects(result.subjects); setRoutines(result.routines); setSections(result.sections); setStudents(result.students)
      const saved = Object.fromEntries(result.routines.filter((row) => row.subject_id).map((row) => [row.subject_id!, { date: row.exam_date || '', start: row.start_time || '', end: row.end_time || '' }]))
      setSchedule(Object.fromEntries(result.subjects.map((subject) => [subject.id, saved[subject.id] || { date: '', start: '', end: '' }])))
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load exam routine.') }
    finally { setLoading(false) }
  }
  useEffect(() => { void loadList() }, [schoolId, category])

  const roomRows = useMemo(() => routines.filter((row) => !row.subject_id), [routines])
  const filteredStudents = useMemo(() => students.filter((student) => (!room.sectionId || student.section_id === room.sectionId) && (!room.gender || student.gender?.toLowerCase() === room.gender.toLowerCase()) && (!room.religion || student.religion?.toLowerCase() === room.religion.toLowerCase())), [students, room.sectionId, room.gender, room.religion])
  const sortedRolls = useMemo(() => filteredStudents.map((student) => Number(student.roll_number)).filter(Number.isFinite).sort((a, b) => a - b), [filteredStudents])
  const suggestedRange = sortedRolls.length ? `${sortedRolls[0]}${sortedRolls.at(-1) !== sortedRolls[0] ? `-${sortedRolls.at(-1)}` : ''}` : ''
  async function saveSchedule() {
    if (!exam) return
    setSaving(true); setError(''); setNotice('')
    try { const schedules = subjects.map((subject) => ({ subjectId: subject.id, examDate: schedule[subject.id]?.date || '', startTime: schedule[subject.id]?.start || '', endTime: schedule[subject.id]?.end || '' })); const result = await json<{ saved: number }>(await fetch(api(schoolId, category), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'schedule', examId: exam.id, schedules }) })); setNotice(`Subject schedule saved (${result.saved} scheduled).`); await openExam(exam) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save subject schedule.') }
    finally { setSaving(false) }
  }
  async function addRoom(event: React.FormEvent) {
    event.preventDefault(); if (!exam) return
    setSaving(true); setError(''); setNotice('')
    try { await json(await fetch(api(schoolId, category), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'room', examId: exam.id, ...room }) })); setRoom(blankRoom()); setNotice('Room allocation added.'); await openExam(exam) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not add room allocation.') }
    finally { setSaving(false) }
  }
  async function deleteRoom(id: string) {
    if (!window.confirm('Remove this room allocation?')) return
    setError(''); try { await json(await fetch(`${api(schoolId, category)}&id=${encodeURIComponent(id)}`, { method: 'DELETE' })); if (exam) await openExam(exam) } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not remove room allocation.') }
  }

  return <section className="exam-routine-page settings-page">
    <div className="settings-heading"><div><div className="eyebrow"><span className="eyebrow-line" /> {categoryLabel[category].toUpperCase()}</div><h1>Exam routines</h1><p>Schedule subject papers and assign rooms by student roll range.</p></div></div>
    {error && <div className="exam-routine-message error" role="alert">{error}</div>}{notice && <div className="exam-routine-message success" role="status">{notice}</div>}
    {!exam ? <div className="data-card exam-routine-list"><div className="data-card-header"><div><h2>Choose an exam</h2><p>{categoryLabel[category]} schedules</p></div></div>{loading ? <div className="data-empty">Loading exams…</div> : exams.length ? <div className="exam-routine-exams">{exams.map((item) => <button className="exam-routine-exam" key={item.id} onClick={() => void openExam(item)}><span className="routine-icon"><CalendarDays size={17}/></span><span className="routine-exam-text"><strong>{item.name}</strong><small>{item.exam_code} · {item.class_name} · {item.starts_on}</small></span><span className="routine-open">Configure →</span></button>)}</div> : <div className="data-empty"><strong>No exams found</strong><span>Create an exam before setting its routine.</span></div>}</div> : <>
      <button className="quiet-button routine-back" onClick={() => { setExam(null); setNotice(''); void loadList() }}><ArrowLeft size={15}/> All exams</button>
      <div className="routine-exam-banner"><span className="routine-icon"><CalendarDays size={18}/></span><div><strong>{exam.name}</strong><small>{exam.exam_code} · {exam.class_name} · {categoryLabel[category]}</small></div><span className="routine-student-count">{students.length} active students</span></div>
      <div className="data-card routine-schedule-card"><div className="data-card-header"><div><h2>Subject date &amp; time</h2><p>Set a paper date and time for each subject assigned to this exam.</p></div><button className="primary-button" onClick={() => void saveSchedule()} disabled={saving || loading}><Save size={15}/>{saving ? 'Saving…' : 'Save schedule'}</button></div>
        {subjects.length ? <div className="routine-subject-list">{subjects.map((subject, index) => <div className="routine-subject-row" key={subject.id}><div className="routine-subject-name"><span>{String(index + 1).padStart(2, '0')}</span><strong>{subject.name}</strong></div><label>Date<input type="date" value={schedule[subject.id]?.date || ''} onChange={(e) => setSchedule({ ...schedule, [subject.id]: { ...schedule[subject.id], date: e.target.value } })}/></label><label><Clock3 size={13}/>Start<input type="time" value={schedule[subject.id]?.start || ''} onChange={(e) => setSchedule({ ...schedule, [subject.id]: { ...schedule[subject.id], start: e.target.value } })}/></label><label><Clock3 size={13}/>End<input type="time" value={schedule[subject.id]?.end || ''} onChange={(e) => setSchedule({ ...schedule, [subject.id]: { ...schedule[subject.id], end: e.target.value } })}/></label></div>)}</div> : <div className="data-empty"><strong>No subjects assigned</strong><span>Assign exam subjects before creating a subject schedule.</span></div>}
      </div>
      <div className="routine-room-layout"><div className="data-card routine-room-card"><div className="data-card-header"><div><h2>Room allocations</h2><p>{roomRows.length} allocation{roomRows.length === 1 ? '' : 's'} · rules match section, gender, religion and roll.</p></div></div>{roomRows.length ? <div className="table-scroll"><table className="data-table routine-room-table"><thead><tr><th>Section</th><th>Gender</th><th>Religion</th><th>Roll range</th><th>Room</th><th></th></tr></thead><tbody>{roomRows.map((row) => <tr key={row.id}><td>{sections.find((section) => section.id === row.section_id)?.name || 'All sections'}</td><td>{row.gender || 'All'}</td><td>{row.religion || 'All'}</td><td><strong>{row.roll_range}</strong></td><td><strong>{row.room_no}</strong></td><td><button className="icon-button routine-delete" aria-label={`Delete room ${row.room_no}`} onClick={() => void deleteRoom(row.id)}><Trash2 size={15}/></button></td></tr>)}</tbody></table></div> : <div className="data-empty"><strong>No rooms assigned yet</strong><span>Use the form to allocate rooms for this exam.</span></div>}</div>
        <form className="data-card routine-room-form" onSubmit={(event) => void addRoom(event)}><div className="routine-form-icon"><DoorOpen size={18}/></div><h2>Assign a room</h2><p>Filter students, then add a roll range and room number.</p>
          <label>Section<select value={room.sectionId} onChange={(e) => setRoom({ ...room, sectionId: e.target.value })}><option value="">All sections</option>{sections.map((section) => <option key={section.id} value={section.id}>{section.name}</option>)}</select></label>
          <div className="routine-filter-pair"><label>Gender<select value={room.gender} onChange={(e) => setRoom({ ...room, gender: e.target.value })}><option value="">All</option><option>Male</option><option>Female</option><option>Other</option></select></label><label>Religion<select value={room.religion} onChange={(e) => setRoom({ ...room, religion: e.target.value })}><option value="">All</option><option>Islam</option><option>Hinduism</option><option>Christianity</option><option>Buddhism</option><option>Others</option></select></label></div>
          <div className="routine-student-hint">{filteredStudents.length} matching students{suggestedRange ? <> · rolls {suggestedRange}<button type="button" onClick={() => setRoom({ ...room, rollRange: suggestedRange })}>Use range</button></> : ''}</div>
          <label>Roll or range<input required value={room.rollRange} onChange={(e) => setRoom({ ...room, rollRange: e.target.value })} placeholder="e.g. 1-25"/></label><label>Room number<input required value={room.roomNo} onChange={(e) => setRoom({ ...room, roomNo: e.target.value })} placeholder="e.g. 301"/></label>
          <button className="primary-button" disabled={saving}><Plus size={15}/>{saving ? 'Saving…' : 'Add allocation'}</button>
        </form></div>
    </>}
  </section>
}
