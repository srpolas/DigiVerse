import { useEffect, useMemo, useState } from 'react'
import { Printer, Search, Settings2 } from 'lucide-react'
import './MarkInputSheetPages.css'

type Exam = { id: string; name: string; exam_code: string; class_id: string; category: string; starts_on: string; class_name: string }
type Section = { id: string; name: string }
type Subject = { id: string; subject_id: string; subject_name: string; subject_code: string | null; full_mark: number; pass_mark: number; marking_types: string }
type Student = { id: string; student_code: string; roll_number: string; full_name: string; full_name_bn: string | null; group_name: string; section_id: string | null; section_name: string | null }
type MarkType = { name: string; fullMark: number; passMark: number; convertTo?: number | null; convertPass?: number | null }
type Data = { exams: Exam[]; classes?: Array<{ id: string; name: string }>; exam?: Exam; sections: Section[]; subjects: Subject[]; subject?: Subject; students: Student[]; schoolName: string }
type Filters = { classId: string; examId: string; subjectId: string; group: string; sectionId: string }
const endpoint = (schoolId: string, category: string, examId = '', subjectId = '') => `/api/school/exam-mark-sheets?${new URLSearchParams({ schoolId, category, ...(examId ? { examId } : {}), ...(subjectId ? { subjectId } : {}) })}`
async function json<T>(response: Response): Promise<T> { const result = await response.json() as T & { error?: string }; if (!response.ok) throw new Error(result.error || 'Could not load mark sheet data.'); return result }
function parseTypes(value: string, fullMark: number, passMark: number): MarkType[] {
  try {
    const parsed = JSON.parse(value || '[]') as Array<string | Partial<MarkType> & { totalMark?: number }>
    const types = parsed.flatMap((entry) => {
      if (typeof entry === 'string') return [{ name: entry, fullMark: 100, passMark: 33 }]
      if (typeof entry?.name !== 'string' || !entry.name.trim()) return []
      return [{ name: entry.name.trim(), fullMark: Number(entry.fullMark) || Number(entry.totalMark) || 100, passMark: Number(entry.passMark) || 0, convertTo: entry.convertTo == null ? null : Number(entry.convertTo), convertPass: entry.convertPass == null ? null : Number(entry.convertPass) }]
    }).slice(0, 12)
    return types.length ? types : [{ name: 'Written', fullMark, passMark }]
  } catch { return [{ name: 'Written', fullMark, passMark }] }
}

export function MarkInputSheetPage({ schoolId, category }: { schoolId: string; category: 'main' | 'model' | 'class_test' }) {
  const [data, setData] = useState<Data>({ exams: [], sections: [], subjects: [], students: [], schoolName: '' })
  const [filters, setFilters] = useState<Filters>({ classId: '', examId: '', subjectId: '', group: '', sectionId: '' })
  const [query, setQuery] = useState(''), [fontSize, setFontSize] = useState(9), [markWidth, setMarkWidth] = useState(34), [nameWidth, setNameWidth] = useState(145), [loading, setLoading] = useState(true), [error, setError] = useState('')
  async function loadInitial() {
    setLoading(true); setError('')
    try { const result = await json<Data>(await fetch(endpoint(schoolId, category))); setData({ ...result, sections: [], subjects: [], students: [], schoolName: '' }) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load exams.') }
    finally { setLoading(false) }
  }
  async function loadExam(examId: string, subjectId = '') {
    if (!examId) { setData((current) => ({ ...current, exam: undefined, sections: [], subjects: [], students: [], schoolName: '' })); return }
    setLoading(true); setError('')
    try {
      const result = await json<Data>(await fetch(endpoint(schoolId, category, examId, subjectId)))
      setData(result)
      const selectedId = subjectId || result.subjects[0]?.id || ''
      setFilters((current) => ({ ...current, classId: result.exam?.class_id || current.classId, examId, subjectId: selectedId, sectionId: '' }))
      if (!subjectId && selectedId) await loadExam(examId, selectedId)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load mark sheet data.') }
    finally { setLoading(false) }
  }
  useEffect(() => { setFilters({ classId: '', examId: '', subjectId: '', group: '', sectionId: '' }); void loadInitial() }, [schoolId, category])
  const classExams = useMemo(() => data.exams.filter((exam) => !filters.classId || exam.class_id === filters.classId), [data.exams, filters.classId])
  const markTypes = data.subject ? parseTypes(data.subject!.marking_types, data.subject!.full_mark, data.subject!.pass_mark) : []
  const students = useMemo(() => data.students.filter((student) => (!filters.sectionId || student.section_id === filters.sectionId) && (!filters.group || student.group_name === filters.group) && `${student.full_name} ${student.full_name_bn || ''} ${student.student_code} ${student.roll_number}`.toLowerCase().includes(query.toLowerCase())), [data.students, filters.sectionId, filters.group, query])
  const pages = Math.max(1, Math.ceil(students.length / 60))
  const sheetStyle = { '--mark-font-size': `${fontSize}px`, '--mark-column-width': `${markWidth}px`, '--mark-name-width': `${nameWidth}px` } as React.CSSProperties
  async function changeSubject(subjectId: string) { setFilters({ ...filters, subjectId }); if (filters.examId) await loadExam(filters.examId, subjectId) }

  return <section className="mark-sheet-page settings-page" style={sheetStyle}>
    <div className="settings-heading mark-sheet-page-heading"><div><div className="eyebrow"><span className="eyebrow-line" /> EXAM SERVICES</div><h1>Mark input sheets</h1><p>Generate a printable paper sheet with configured mark components for each student.</p></div>{data.subject && <button className="primary-button mark-print-button" onClick={() => window.print()} disabled={!students.length}><Printer size={15}/>Print sheet</button>}</div>
    {error && <div className="mark-sheet-error" role="alert">{error}</div>}
    <div className="data-card mark-sheet-filter-card"><div className="mark-filter-heading"><span className="mark-filter-icon"><Settings2 size={16}/></span><div><h2>Choose a mark sheet</h2><p>Pick a class, exam, and subject to create the paper register.</p></div></div><div className="mark-filter-grid"><label>Class *<select value={filters.classId} onChange={(e) => { setFilters({ ...filters, classId: e.target.value, examId: '', subjectId: '', sectionId: '' }); setData((current) => ({ ...current, exam: undefined, subjects: [], sections: [], students: [], schoolName: '' })) }}><option value="">Select class</option>{(data.classes || []).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label>Exam *<select value={filters.examId} disabled={!filters.classId} onChange={(e) => { const examId = e.target.value; setFilters({ ...filters, examId, subjectId: '', sectionId: '' }); void loadExam(examId) }}><option value="">Select exam</option>{classExams.map((exam) => <option key={exam.id} value={exam.id}>{exam.name} · {exam.starts_on}</option>)}</select></label><label>Subject *<select value={filters.subjectId} disabled={!data.exam || !data.subjects.length} onChange={(e) => void changeSubject(e.target.value)}><option value="">Select subject</option>{data.subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.subject_name}{subject.subject_code ? ` · ${subject.subject_code}` : ''}</option>)}</select></label>{data.subject && <><label>Group<select value={filters.group} onChange={(e) => setFilters({ ...filters, group: e.target.value })}><option value="">All groups</option>{['Common', 'Science', 'Humanities', 'Business Studies'].map((group) => <option key={group}>{group}</option>)}</select></label><label>Section<select value={filters.sectionId} onChange={(e) => setFilters({ ...filters, sectionId: e.target.value })}><option value="">All sections</option>{data.sections.map((section) => <option key={section.id} value={section.id}>{section.name}</option>)}</select></label></>}</div>
      {data.subject && <div className="mark-sheet-settings"><span>Print layout</span><label>Font <input type="number" min="7" max="14" value={fontSize} onChange={(e) => setFontSize(Number(e.target.value))}/></label><label>Mark column <input type="number" min="24" max="70" value={markWidth} onChange={(e) => setMarkWidth(Number(e.target.value))}/></label><label>Name column <input type="number" min="80" max="250" value={nameWidth} onChange={(e) => setNameWidth(Number(e.target.value))}/></label><button className="quiet-button" onClick={() => window.print()} disabled={!students.length}>Print / PDF</button></div>}
    </div>
    {loading && <div className="data-card mark-sheet-empty">Loading exam and subject records…</div>}
    {!loading && !data.exam && <div className="data-card mark-sheet-empty"><strong>Select a class and exam</strong><span>Mark components come from the subject’s exam configuration.</span></div>}
    {!loading && data.exam && !data.subjects.length && <div className="data-card mark-sheet-empty"><strong>No subjects assigned</strong><span>Add exam subjects before creating a mark input sheet.</span></div>}
    {!loading && data.subject && <><div className="mark-roster-tools"><div><strong>{data.subject!.subject_name}</strong><span>{students.length} eligible students · {markTypes.length} mark components · {pages} page{pages === 1 ? '' : 's'}</span></div><label className="mark-search"><Search size={14}/><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a student or roll"/></label></div>
      {students.length ? <div className="mark-sheet-preview" aria-label="Mark sheet print preview">{Array.from({ length: pages }, (_, pageIndex) => <article className="mark-print-page" key={pageIndex}><header className="mark-print-header"><span>DIGIVERSE · EXAM SERVICES</span><h2>{data.schoolName}</h2><strong>{data.exam!.name}</strong><span>MARK INPUT SHEET</span><div>Class: {data.exam!.class_name} <i/> Section: {data.sections.find((section) => section.id === filters.sectionId)?.name || 'All sections'} <i/> Group: {filters.group || 'All groups'}</div><p>Subject: {data.subject!.subject_name}{data.subject!.subject_code ? ` · ${data.subject!.subject_code}` : ''} <i/> Full mark: {data.subject!.full_mark} <i/> Pass mark: {data.subject!.pass_mark}</p></header><div className="mark-sheet-columns">{[0, 1].map((column) => <div className="mark-sheet-half" key={column}><table className="mark-entry-table"><thead><tr><th className="mark-sl">No.</th><th className="mark-roll">Roll</th><th className="mark-student-name">Student name</th>{markTypes.map((type, index) => <th className="mark-component" key={`${index}-${type.name}`}>{type.name}<small>{type.fullMark}</small></th>)}<th className="mark-total">Total</th></tr></thead><tbody>{Array.from({ length: 30 }, (_, row) => { const studentIndex = pageIndex * 60 + column * 30 + row; const student = students[studentIndex]; return <tr key={row}><td>{student ? studentIndex + 1 : ''}</td><td>{student?.roll_number || ''}</td><td className="mark-student-name">{student?.full_name || ''}</td>{markTypes.map((type, index) => <td className="mark-write-cell" key={`${index}-${type.name}`}></td>)}<td className="mark-write-cell"></td></tr> })}</tbody></table></div>)}</div><footer className="mark-page-signatures"><span>Subject teacher signature</span><span>Head of institution</span></footer><small className="mark-page-number">Page {pageIndex + 1} of {pages}</small></article>)}</div> : <div className="data-card mark-sheet-empty"><strong>No students match this subject and filter</strong><span>Check the section or group, or assign the subject to the selected students.</span></div>}
    </>}
  </section>
}
