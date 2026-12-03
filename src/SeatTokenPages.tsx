import { useEffect, useMemo, useState } from 'react'
import { BookOpen, Check, Printer, Search, Settings2, Users } from 'lucide-react'
import './SeatTokenPages.css'

type ClassRow = { id: string; name: string }
type ExamRow = { id: string; class_id: string; exam_code: string; name: string; category: string; starts_on: string; class_name: string }
type SectionRow = { id: string; class_id: string; name: string }
type TokenStudent = { id: string; student_code: string; roll_number: string; full_name: string; full_name_bn: string | null; group_name: string; gender: string | null; religion: string | null; section_id: string | null; section_name: string | null; token_number: string | null; room_no: string | null; enrolled: number }
type SeatTokenResult = { classes: ClassRow[]; exams: ExamRow[]; sections: SectionRow[]; exam: ExamRow | null; organizationName: string; students: TokenStudent[] }
const groups = ['Common', 'Science', 'Humanities', 'Business Studies']
const religions = ['Islam', 'Hinduism', 'Christianity', 'Buddhism', 'Others']
function endpoint(schoolId: string, category: string, params: Record<string, string> = {}) { return `/api/school/seat-tokens?${new URLSearchParams({ schoolId, category, ...params })}` }
async function json<T>(response: Response): Promise<T> { const result = await response.json() as T & { error?: string }; if (!response.ok) throw new Error(result.error || 'Request failed.'); return result }

export function SeatTokenPage({ schoolId, category = 'main' }: { schoolId: string; category?: string }) {
  const [data, setData] = useState<SeatTokenResult>({ classes: [], exams: [], sections: [], exam: null, organizationName: '', students: [] })
  const [classId, setClassId] = useState('')
  const [examId, setExamId] = useState('')
  const [sectionId, setSectionId] = useState('')
  const [groupName, setGroupName] = useState('')
  const [gender, setGender] = useState('')
  const [religion, setReligion] = useState('')
  const [search, setSearch] = useState('')
  const [rooms, setRooms] = useState<Record<string, string>>({})
  const [enrolledIds, setEnrolledIds] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [columns, setColumns] = useState(3)
  const [rowsPerPage, setRowsPerPage] = useState(5)
  const [margin, setMargin] = useState(2)
  const [paper, setPaper] = useState('A4')
  const [showExam, setShowExam] = useState(true)
  const [showClass, setShowClass] = useState(true)
  const [showSection, setShowSection] = useState(true)
  const [showName, setShowName] = useState(true)
  const [showId, setShowId] = useState(true)
  const [showRoom, setShowRoom] = useState(true)

  useEffect(() => { void load({}) }, [schoolId, category])
  async function load(overrides: Partial<{ classId: string; examId: string; sectionId: string; groupName: string; gender: string; religion: string }> = {}) {
    const filter = { classId, examId, sectionId, groupName, gender, religion, ...overrides }
    setLoading(true); setError('')
    try {
      const result = await json<SeatTokenResult>(await fetch(endpoint(schoolId, category, Object.fromEntries(Object.entries(filter).filter(([, value]) => value)))))
      setData(result)
      setRooms(Object.fromEntries(result.students.map((student) => [student.id, student.room_no || ''])))
      setEnrolledIds(result.students.filter((student) => student.enrolled === 1).map((student) => student.id))
      if (result.exam && result.exam.class_id !== filter.classId) setClassId(result.exam.class_id)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load seat tokens.') }
    finally { setLoading(false) }
  }
  function updateFilter(key: 'classId' | 'examId' | 'sectionId' | 'groupName' | 'gender' | 'religion', value: string) {
    const next = { classId, examId, sectionId, groupName, gender, religion, [key]: value }
    if (key === 'classId') { next.examId = ''; next.sectionId = '' }
    if (key === 'examId') next.sectionId = ''
    setClassId(next.classId); setExamId(next.examId); setSectionId(next.sectionId); setGroupName(next.groupName); setGender(next.gender); setReligion(next.religion)
    setNotice(''); void load(next)
  }
  const isModel = data.exam?.category === 'model'
  const visibleStudents = useMemo(() => data.students.filter((student) => (!isModel || enrolledIds.includes(student.id)) && `${student.full_name} ${student.student_code} ${student.roll_number} ${student.full_name_bn || ''}`.toLowerCase().includes(search.toLowerCase())), [data.students, enrolledIds, isModel, search])
  async function saveEnrollment() {
    if (!data.exam) return
    setSaving(true); setError(''); setNotice('')
    try { const result = await json<{ enrolled: number }>(await fetch(`/api/school/seat-tokens/enroll?schoolId=${encodeURIComponent(schoolId)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ examId: data.exam.id, updateIds: data.students.map((student) => student.id), studentIds: enrolledIds }) })); setNotice(`${result.enrolled} students enrolled in this model test.`); await load() }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not update model test enrollment.') }
    finally { setSaving(false) }
  }
  async function saveTokens() {
    if (!data.exam) return
    setSaving(true); setError(''); setNotice('')
    try {
      const result = await json<{ saved: number }>(await fetch(endpoint(schoolId, category), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ examId: data.exam.id, tokens: visibleStudents.map((student) => ({ studentId: student.id, tokenNumber: student.token_number || student.roll_number, roomNo: rooms[student.id] || '' })) }) }))
      setNotice(`Saved ${result.saved} seat tokens and room assignments.`); await load()
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save seat tokens.') }
    finally { setSaving(false) }
  }
  function toggleEnrollment(studentId: string, checked: boolean) { setEnrolledIds((current) => checked ? [...new Set([...current, studentId])] : current.filter((id) => id !== studentId)) }

  return <section className="settings-page seat-token-page" style={{ '--token-columns': columns, '--token-rows': rowsPerPage, '--token-margin': `${margin}mm`, '--token-paper': paper } as React.CSSProperties}>
    <div className="settings-heading"><div><div className="eyebrow"><span className="eyebrow-line" /> EXAM SERVICES</div><h1>{category === 'model' ? 'Model test seat tokens' : category === 'class_test' ? 'Class test seat tokens' : 'Seat tokens'}</h1><p>Filter students, assign rooms, and print individual exam tokens.</p></div>{data.exam && !isModel && <button className="primary-button token-save-top" onClick={() => void saveTokens()} disabled={saving || visibleStudents.length === 0}><Check size={15} /> {saving ? 'Saving…' : 'Save tokens'}</button>}</div>
    {error && <div className="form-error token-message" role="alert">{error}</div>}{notice && <div className="form-success token-message" role="status">{notice}</div>}
    <section className="data-card token-filter-card"><div className="token-filter-heading"><div><h2>Generate tokens</h2><p>Choose an exam and student group. Room numbers are optional.</p></div><span className="token-filter-icon"><Settings2 size={17} /></span></div><div className="token-filter-grid"><label>Class *<select value={classId} onChange={(event) => updateFilter('classId', event.target.value)}><option value="">Select class</option>{data.classes.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></label><label>Exam *<select value={examId} onChange={(event) => updateFilter('examId', event.target.value)} disabled={!classId}><option value="">Select exam</option>{data.exams.map((entry) => <option key={entry.id} value={entry.id}>{entry.name} · {entry.starts_on}</option>)}</select></label><label>House / section<select value={sectionId} onChange={(event) => updateFilter('sectionId', event.target.value)} disabled={!examId}><option value="">All sections</option>{data.sections.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></label><label>Group<select value={groupName} onChange={(event) => updateFilter('groupName', event.target.value)} disabled={!examId}><option value="">All groups</option>{groups.map((group) => <option key={group}>{group}</option>)}</select></label><label>Gender<select value={gender} onChange={(event) => updateFilter('gender', event.target.value)} disabled={!examId}><option value="">All genders</option><option>Male</option><option>Female</option><option>Other</option></select></label><label>Religion<select value={religion} onChange={(event) => updateFilter('religion', event.target.value)} disabled={!examId}><option value="">All religions</option>{religions.map((entry) => <option key={entry}>{entry}</option>)}</select></label></div></section>
    {data.exam && isModel && <section className="data-card model-enrollment-card"><div className="model-enrollment-heading"><div><div className="token-section-kicker">MODEL TEST ENROLLMENT</div><h2>Choose who can receive a token</h2><p>Only enrolled students are included in the printable token sheet.</p></div><button className="primary-button" onClick={() => void saveEnrollment()} disabled={saving}>{saving ? 'Saving…' : `Save enrollment · ${enrolledIds.length}`}</button></div>{data.students.length === 0 ? <div className="token-empty-mini">No active students match the selected filters.</div> : <div className="enrollment-list">{data.students.filter((student) => `${student.full_name} ${student.student_code} ${student.roll_number}`.toLowerCase().includes(search.toLowerCase())).map((student) => <label key={student.id}><input type="checkbox" checked={enrolledIds.includes(student.id)} onChange={(event) => toggleEnrollment(student.id, event.target.checked)} /><span><strong>{student.full_name}</strong><small>Roll {student.roll_number} · {student.student_code}{student.section_name ? ` · ${student.section_name}` : ''}</small></span><em>{student.enrolled ? 'Enrolled' : 'Candidate'}</em></label>)}</div>}</section>}
    {data.exam && !loading && (!isModel || enrolledIds.length > 0) && <section className="token-results"><div className="token-results-heading"><div><div className="token-section-kicker">TOKEN PREVIEW</div><h2>{data.exam.name}</h2><p>{data.exam.class_name} · {visibleStudents.length} {visibleStudents.length === 1 ? 'student' : 'students'} · {data.exam.starts_on}</p></div><div className="token-toolbar"><label className="student-search"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find student or roll" /></label><button className="quiet-button" onClick={() => setSettingsOpen(!settingsOpen)}><Settings2 size={14} /> Layout</button><button className="primary-button token-print-button" onClick={() => window.print()} disabled={!visibleStudents.length}><Printer size={14} /> Print / PDF</button><button className="primary-button token-mobile-save" onClick={() => void saveTokens()} disabled={saving || !visibleStudents.length}><Check size={14} /> Save</button></div></div>
      {settingsOpen && <div className="token-layout-settings"><label>Tokens per row<select value={columns} onChange={(event) => setColumns(Number(event.target.value))}>{[2,3,4].map((count) => <option key={count} value={count}>{count}</option>)}</select></label><label>Rows per page<select value={rowsPerPage} onChange={(event) => setRowsPerPage(Number(event.target.value))}>{[3,4,5,6,7].map((count) => <option key={count} value={count}>{count}</option>)}</select></label><label>Outer spacing (mm)<input type="number" min="0" max="10" value={margin} onChange={(event) => setMargin(Number(event.target.value))} /></label><label>Paper size<select value={paper} onChange={(event) => setPaper(event.target.value)}><option>A4</option><option>Letter</option></select></label><div className="token-visibility-options">{[[showExam,setShowExam,'Exam name'],[showClass,setShowClass,'Class'],[showSection,setShowSection,'Section'],[showName,setShowName,'Student name'],[showId,setShowId,'Student ID'],[showRoom,setShowRoom,'Room']].map(([checked,setter,label]) => <label key={String(label)}><input type="checkbox" checked={checked as boolean} onChange={(event) => (setter as (value: boolean) => void)(event.target.checked)} />{String(label)}</label>)}</div></div>}
      {loading ? <div className="data-empty">Loading seat tokens…</div> : visibleStudents.length === 0 ? <div className="data-empty"><Users size={20} /><strong>No students match these filters</strong><span>Change the filters or enroll students in this model test.</span></div> : <div className={`seat-token-grid ${showExam ? '' : 'hide-token-exam'} ${showClass ? '' : 'hide-token-class'} ${showSection ? '' : 'hide-token-section'} ${showName ? '' : 'hide-token-name'} ${showId ? '' : 'hide-token-id'} ${showRoom ? '' : 'hide-token-room'}`}><div className="seat-token-print-org">{data.organizationName}</div>{visibleStudents.map((student) => <article className="seat-token-wrap" key={student.id}><div className="seat-token"><div className="seat-token-header"><strong className="seat-token-exam">{data.exam!.name}</strong><span className="seat-token-class">{data.exam!.class_name}</span><span className="seat-token-section">{student.section_name || 'No section'}</span></div><div className="seat-number-label">SEAT NO. / ROLL</div><div className="seat-token-number">{student.token_number || student.roll_number}</div><div className="seat-room">ROOM <strong>{rooms[student.id] || '—'}</strong></div><div className="seat-token-student"><strong className="seat-token-name">{student.full_name}</strong><span className="seat-token-id">ID {student.student_code}</span><span className="seat-token-group">{student.group_name || 'Common'}{student.gender ? ` · ${student.gender}` : ''}</span></div><label className="seat-room-edit no-print">Room number<input value={rooms[student.id] || ''} maxLength={40} onChange={(event) => setRooms({ ...rooms, [student.id]: event.target.value })} placeholder="Assign a room" /></label></div></article>)}</div>}</section>}
    {!data.exam && !loading && <div className="data-empty token-prompt"><BookOpen size={20} /><strong>Select a class and exam</strong><span>Exam tokens are generated for active students in the selected class.</span></div>}
  </section>
}
