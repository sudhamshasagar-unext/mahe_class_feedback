import { useEffect, useMemo, useState } from 'react'
import { collection, getDocs, doc, getDoc } from 'firebase/firestore'
import { db } from '../firebase'
import {
  Activity, Users, BookOpen, Star, CalendarDays, Download,
  RefreshCw, TrendingUp, BarChart3, GraduationCap, Filter,
  MessageSquareText, Layers3, Award, AlertCircle
} from 'lucide-react'
import * as XLSX from 'xlsx'

const NAVY = '#102B50'
const GOLD = '#A17A37'
const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']

const toDate = (value) => {
  if (!value) return null
  if (value?.toDate) return value.toDate()
  if (typeof value === 'string' || typeof value === 'number') {
    const d = new Date(value)
    return Number.isNaN(d.getTime()) ? null : d
  }
  return null
}
const text = (v) => String(v ?? '').trim() || 'Not specified'
const average = (values) => values.length ? values.reduce((a, b) => a + b, 0) / values.length : null
const fmt = (v, digits = 1) => v == null || !Number.isFinite(v) ? '—' : v.toFixed(digits)
const monthKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
const monthLabel = (key) => {
  const [year, month] = key.split('-').map(Number)
  return `${MONTHS[month - 1]} ${year}`
}

function MetricCard({ icon: Icon, label, value, detail, accent = 'blue' }) {
  const colors = accent === 'gold'
    ? 'bg-amber-50 text-amber-700'
    : accent === 'green' ? 'bg-emerald-50 text-emerald-700' : 'bg-blue-50 text-blue-700'
  return <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
    <div className="flex items-start justify-between gap-3">
      <div><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
        <p className="mt-2 text-2xl font-extrabold tracking-tight text-slate-900">{value}</p>
        <p className="mt-1 text-[11px] text-slate-400">{detail}</p></div>
      <div className={`rounded-xl p-2.5 ${colors}`}><Icon size={19}/></div>
    </div>
  </div>
}

function BarList({ title, subtitle, rows, valueLabel = 'Average rating', valueSuffix = '/10', empty = 'No data for this selection.' }) {
  const max = Math.max(1, ...rows.map(r => Number(r.value) || 0))
  return <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
    <div className="mb-4"><h3 className="text-sm font-bold text-slate-900">{title}</h3><p className="mt-1 text-[11px] text-slate-500">{subtitle}</p></div>
    {!rows.length ? <div className="py-8 text-center text-xs text-slate-400">{empty}</div> : <div className="space-y-3">
      {rows.slice(0, 10).map((r, i) => <div key={`${r.label}-${i}`}>
        <div className="mb-1.5 flex items-center justify-between gap-3"><span className="min-w-0 truncate text-xs font-semibold text-slate-700">{r.label}</span><span className="shrink-0 text-xs font-bold tabular-nums text-slate-800">{fmt(r.value)} {valueSuffix}</span></div>
        <div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, (Number(r.value) / max) * 100))}%`, background: i === 0 ? GOLD : NAVY }}/></div>
        <p className="mt-1 text-[10px] text-slate-400">{r.count} response{r.count === 1 ? '' : 's'}</p>
      </div>)}
    </div>}
  </section>
}

function TrendChart({ rows }) {
  const width = 720, height = 230, left = 38, right = 14, top = 18, bottom = 38
  const values = rows.map(r => r.value ?? 0)
  const max = Math.max(5, ...values)
  const x = (i) => left + (rows.length <= 1 ? (width - left - right) / 2 : i * (width - left - right) / (rows.length - 1))
  const y = (v) => height - bottom - (v / max) * (height - top - bottom)
  const points = rows.map((r, i) => `${x(i)},${y(r.value ?? 0)}`).join(' ')
  return <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
    <div className="mb-3"><h3 className="text-sm font-bold text-slate-900">Monthly response trend</h3><p className="mt-1 text-[11px] text-slate-500">Submitted feedback volume by month</p></div>
    {!rows.length ? <div className="py-8 text-center text-xs text-slate-400">No monthly data available.</div> : <div className="w-full overflow-x-auto">
      <svg viewBox={`0 0 ${width} ${height}`} className="min-w-[520px] w-full" role="img" aria-label="Monthly response trend chart">
        {[0, .25, .5, .75, 1].map((p) => { const yy = height - bottom - p * (height - top - bottom); return <g key={p}><line x1={left} x2={width-right} y1={yy} y2={yy} stroke="#E8EDF3" strokeDasharray="4 4"/><text x={left-9} y={yy+4} textAnchor="end" fontSize="10" fill="#94A3B8">{Math.round(max*p)}</text></g> })}
        {rows.length > 1 && <polyline points={points} fill="none" stroke={NAVY} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>}
        {rows.map((r,i)=><g key={r.key}><circle cx={x(i)} cy={y(r.value)} r="4" fill={GOLD}/><text x={x(i)} y={height-15} textAnchor="middle" fontSize="10" fill="#64748B">{r.label}</text></g>)}
      </svg>
    </div>}
  </section>
}

export default function Analytics() {
  const [sessions, setSessions] = useState([])
  const [responses, setResponses] = useState([])
  const [ratingQuestions, setRatingQuestions] = useState([])
  const [allQuestions, setAllQuestions] = useState([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  const [programFilter, setProgramFilter] = useState('all')
  const [monthFilter, setMonthFilter] = useState('all')
  const [facultyFilter, setFacultyFilter] = useState('all')
  const [batchFilter, setBatchFilter] = useState('all')
  const [semesterFilter, setSemesterFilter] = useState('all')
  const [courseFilter, setCourseFilter] = useState('all')

  const loadData = async (quiet = false) => {
    if (quiet) setRefreshing(true); else setLoading(true)
    setError('')
    try {
      const [sessionSnap, responseSnap, questionSnap] = await Promise.all([
        getDocs(collection(db, 'maheFeedbackSessions')),
        getDocs(collection(db, 'maheFeedbackResponses')),
        getDoc(doc(db, 'maheFeedbackQuestions', 'current')),
      ])
      setSessions(sessionSnap.docs.map(d => ({ id: d.id, ...d.data() })))
      setResponses(responseSnap.docs.map(d => ({ id: d.id, ...d.data() })))
      const questions = questionSnap.exists() ? questionSnap.data()?.questions || [] : []
      setAllQuestions(questions)
      setRatingQuestions(questions.filter(q => q.type === 'rating'))
    } catch (e) {
      console.error('Analytics loading failed:', e)
      setError(`${e.code ? `${e.code}: ` : ''}${e.message || 'Unable to load analytics data.'}`)
    } finally { setLoading(false); setRefreshing(false) }
  }

  useEffect(() => { loadData() }, [])

  const enriched = useMemo(() => {
    const byToken = new Map()
    sessions.forEach(s => { if (s.feedbackToken) byToken.set(s.feedbackToken, s) })
    const ratingIds = new Set(ratingQuestions.map(q => q.id))
    const maxRating = Math.max(1, ...ratingQuestions.map(q => Number(q.max) || 5))
    return responses.map(r => {
      const session = byToken.get(r.token) || {}
      const date = toDate(r.sessionDateTime) || toDate(session.sessionDateTime) || toDate(r.submittedAt)
      const answers = r.answers && typeof r.answers === 'object' ? r.answers : {}
      const values = Object.entries(answers)
        .filter(([id, value]) => ratingIds.has(id) && value !== '' && value != null && Number.isFinite(Number(value)))
        .map(([, value]) => Number(value))
      const avg = average(values)
      return {
        ...r,
        _session: session,
        _date: date,
        _program: text(r.program || session.program),
        _faculty: text(r.facultyName || session.facultyName),
        _course: text(r.sessionName || session.sessionName),
        _batch: text(r.batch || session.batch),
        _semester: text(r.semester || session.semester),
        _rating: avg,
        _ratingPercent: avg == null ? null : (avg / maxRating) * 100,
        _month: date ? monthKey(date) : 'unknown',
        _answers: answers,
      }
    })
  }, [responses, sessions, ratingQuestions])

  const options = useMemo(() => ({
    programs: [...new Set(sessions.map(s => text(s.program)).filter(x => x !== 'Not specified'))].sort(),
    faculties: [...new Set(enriched.map(r => r._faculty))].sort(),
    batches: [...new Set(enriched.map(r => r._batch))].sort(),
    semesters: [...new Set(enriched.map(r => r._semester))].sort(),
    courses: [...new Set(enriched.map(r => r._course))].sort(),
    months: [...new Set(enriched.map(r => r._month).filter(x => x !== 'unknown'))].sort().reverse(),
  }), [sessions, enriched])

  const filtered = useMemo(() => enriched.filter(r =>
    (programFilter === 'all' || r._program === programFilter) &&
    (monthFilter === 'all' || r._month === monthFilter) &&
    (facultyFilter === 'all' || r._faculty === facultyFilter) &&
    (batchFilter === 'all' || r._batch === batchFilter) &&
    (semesterFilter === 'all' || r._semester === semesterFilter) &&
    (courseFilter === 'all' || r._course === courseFilter)
  ), [enriched, programFilter, monthFilter, facultyFilter, batchFilter, semesterFilter, courseFilter])

  const metrics = useMemo(() => {
    const ratingValues = filtered.filter(r => r._rating != null)
    const sessionTokens = new Set(filtered.map(r => r.token).filter(Boolean))
    const facultyNames = new Set(filtered.map(r => r._faculty).filter(x => x !== 'Not specified'))
    const score = average(ratingValues.map(r => r._rating))
    const normalized = average(ratingValues.map(r => r._ratingPercent))
    return { responses: filtered.length, sessions: sessionTokens.size, faculty: facultyNames.size, score, normalized, rated: ratingValues.length }
  }, [filtered])

  const monthRows = useMemo(() => {
    const map = new Map()
    filtered.forEach(r => { if (r._month === 'unknown') return; map.set(r._month, (map.get(r._month) || 0) + 1) })
    return [...map.entries()].sort(([a],[b]) => a.localeCompare(b)).map(([key,value]) => ({ key, label: monthLabel(key), value }))
  }, [filtered])

  const groupRows = (key) => {
    const map = new Map()
    filtered.forEach(r => {
      const label = r[key]
      if (!map.has(label)) map.set(label, { label, values: [], count: 0 })
      const item = map.get(label); item.count++
      if (r._rating != null) item.values.push(r._rating)
    })
    return [...map.values()].map(x => ({ label: x.label, value: average(x.values), count: x.count }))
      .filter(x => x.value != null).sort((a,b) => b.value - a.value)
  }

  const programRows = useMemo(() => groupRows('_program'), [filtered])
  const facultyRows = useMemo(() => groupRows('_faculty'), [filtered])
  const courseRows = useMemo(() => groupRows('_course'), [filtered])
  const batchRows = useMemo(() => groupRows('_batch'), [filtered])
  const semesterRows = useMemo(() => groupRows('_semester'), [filtered])

  const questionRows = useMemo(() => ratingQuestions.map(q => {
    const values = filtered.map(r => r._answers?.[q.id]).filter(v => v !== '' && v != null && Number.isFinite(Number(v))).map(Number)
    return { label: q.label || 'Untitled rating question', value: average(values), count: values.length, max: q.max || 5 }
  }).filter(q => q.count), [ratingQuestions, filtered])

  const choiceAnalysis = useMemo(() => allQuestions.filter(q => q.type === 'choice').map(q => {
    const counts = new Map((q.options || []).map(option => [option, 0]))
    let total = 0
    filtered.forEach(r => {
      const answer = r._answers?.[q.id]
      if (answer == null || answer === '') return
      const values = Array.isArray(answer) ? answer : [String(answer)]
      values.forEach(value => {
        const key = String(value)
        counts.set(key, (counts.get(key) || 0) + 1)
        total++
      })
    })
    return { id: q.id, label: q.label || 'Untitled choice question', total,
      options: [...counts.entries()].map(([label, count]) => ({ label, count, percent: total ? count / total * 100 : 0 })).sort((a,b) => b.count-a.count) }
  }).filter(q => q.total), [allQuestions, filtered])

  const writtenComments = useMemo(() => {
    const ids = new Set(allQuestions.filter(q => q.type === 'text').map(q => q.id))
    const comments = []
    filtered.forEach(r => ids.forEach(id => {
      const value = r._answers?.[id]
      if (typeof value === 'string' && value.trim()) comments.push({
        comment: value.trim(), course: r._course, faculty: r._faculty,
        date: r._date ? r._date.toLocaleDateString('en-IN') : ''
      })
    }))
    return comments.slice(0, 30)
  }, [allQuestions, filtered])

  const exportExcel = () => {
    const detail = filtered.map(r => ({
      'Session Date': r._date ? r._date.toLocaleDateString('en-IN') : '',
      'Program': r._program,
      'Course': r._course,
      'Faculty': r._faculty,
      'Batch': r._batch,
      'Semester': r._semester,
      'Month': r._month === 'unknown' ? '' : monthLabel(r._month),
      'Rating Average': r._rating == null ? '' : Number(r._rating.toFixed(2)),
      'Response ID': r.id,
    }))
    const summary = [
      { Metric: 'Total responses', Value: metrics.responses },
      { Metric: 'Sessions represented', Value: metrics.sessions },
      { Metric: 'Faculties represented', Value: metrics.faculty },
      { Metric: 'Average rating', Value: metrics.score == null ? '' : Number(metrics.score.toFixed(2)) },
      { Metric: 'Rating responses', Value: metrics.rated },
      { Metric: 'Rating questions used', Value: ratingQuestions.length },
    ]
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summary), 'Overview')
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(detail), 'Response Data')
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(programRows.map(x => ({ Program: x.label, 'Average Rating': x.value, Responses: x.count }))), 'Program Analysis')
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(facultyRows.map(x => ({ Faculty: x.label, 'Average Rating': x.value, Responses: x.count }))), 'Faculty Analysis')
    XLSX.writeFile(wb, `MAHE_Analytics_${new Date().toISOString().slice(0,10)}.xlsx`)
  }

  const resetFilters = () => { setProgramFilter('all'); setMonthFilter('all'); setFacultyFilter('all'); setBatchFilter('all'); setSemesterFilter('all'); setCourseFilter('all') }
  const selectClass = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-medium text-slate-700 outline-none focus:border-blue-400'

  if (loading) return <div className="flex h-full items-center justify-center bg-[#F5F7FA] text-sm text-slate-500"><RefreshCw className="mr-2 animate-spin" size={16}/> Loading analytics...</div>

  return <div className="h-full overflow-y-auto bg-[#F5F7FA] p-3 sm:p-5">
    <div className="mx-auto max-w-[1500px] space-y-4 pb-10">
      <header className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div><div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[1.5px] text-[#A17A37]"><Activity size={13}/> MAHE Class Feedback</div>
          <h1 className="mt-1 text-xl font-extrabold tracking-tight text-slate-900">Advanced Analytics</h1>
          <p className="mt-1 text-xs text-slate-500">Explore feedback performance across programs, months, faculties, courses and semesters.</p></div>
        <div className="flex flex-wrap gap-2"><button onClick={() => loadData(true)} disabled={refreshing} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"><RefreshCw size={14} className={refreshing ? 'animate-spin' : ''}/> Refresh</button>
          <button onClick={exportExcel} disabled={!filtered.length} className="inline-flex items-center gap-2 rounded-xl bg-[#102B50] px-3.5 py-2.5 text-xs font-bold text-white hover:bg-[#1a3a68] disabled:opacity-50"><Download size={14}/> Export Excel</button></div>
      </header>

      {error && <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700"><AlertCircle size={16} className="mt-0.5 shrink-0"/>{error}</div>}
      {ratingQuestions.length === 0 && <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800"><strong>Rating question configuration not found.</strong> Rating averages are withheld until rating questions are configured in Questions. This prevents numeric multiple-choice answers from being mistaken for ratings.</div>}

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-3 flex items-center justify-between"><div className="flex items-center gap-2"><Filter size={15} className="text-[#A17A37]"/><h2 className="text-sm font-bold text-slate-900">Analytics filters</h2></div><button onClick={resetFilters} className="text-[11px] font-semibold text-[#173F70] hover:underline">Clear all</button></div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <label className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Program<select className={selectClass} value={programFilter} onChange={e=>setProgramFilter(e.target.value)}><option value="all">All programs</option>{options.programs.map(x=><option key={x}>{x}</option>)}</select></label>
          <label className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Month<select className={selectClass} value={monthFilter} onChange={e=>setMonthFilter(e.target.value)}><option value="all">All months</option>{options.months.map(x=><option key={x} value={x}>{monthLabel(x)}</option>)}</select></label>
          <label className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Faculty<select className={selectClass} value={facultyFilter} onChange={e=>setFacultyFilter(e.target.value)}><option value="all">All faculties</option>{options.faculties.map(x=><option key={x}>{x}</option>)}</select></label>
          <label className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Batch<select className={selectClass} value={batchFilter} onChange={e=>setBatchFilter(e.target.value)}><option value="all">All batches</option>{options.batches.map(x=><option key={x}>{x}</option>)}</select></label>
          <label className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Semester<select className={selectClass} value={semesterFilter} onChange={e=>setSemesterFilter(e.target.value)}><option value="all">All semesters</option>{options.semesters.map(x=><option key={x}>{x}</option>)}</select></label>
          <label className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Course<select className={selectClass} value={courseFilter} onChange={e=>setCourseFilter(e.target.value)}><option value="all">All courses</option>{options.courses.map(x=><option key={x}>{x}</option>)}</select></label>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard icon={MessageSquareText} label="Total responses" value={metrics.responses.toLocaleString('en-IN')} detail="Within selected filters"/>
        <MetricCard icon={Layers3} label="Sessions evaluated" value={metrics.sessions.toLocaleString('en-IN')} detail="Distinct feedback links" accent="gold"/>
        <MetricCard icon={Users} label="Faculties evaluated" value={metrics.faculty.toLocaleString('en-IN')} detail="Distinct faculty names" accent="green"/>
        <MetricCard icon={Star} label="Average rating" value={metrics.score == null ? '—' : fmt(metrics.score)} detail={`${metrics.rated} responses with rating · raw configured scale`} accent="gold"/>
      </section>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <TrendChart rows={monthRows}/>
        <BarList title="Program-wise comparison" subtitle="Average rating by program; only rating-type questions are included." rows={programRows} empty="No program metadata found in the matching session records."/>
        <BarList title="Faculty-wise comparison" subtitle="Compare faculty feedback averages within the selected filters." rows={facultyRows}/>
        <BarList title="Course-wise comparison" subtitle="Average rating by course / session name." rows={courseRows}/>
        <BarList title="Batch-wise comparison" subtitle="Average rating across batches." rows={batchRows}/>
        <BarList title="Semester-wise comparison" subtitle="Average rating across semesters." rows={semesterRows}/>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-4 flex items-start gap-2"><div className="rounded-lg bg-amber-50 p-2 text-amber-700"><Star size={16}/></div><div><h3 className="text-sm font-bold text-slate-900">Question-level rating analysis</h3><p className="mt-1 text-[11px] text-slate-500">Each configured rating question is analysed independently. Choice and text questions are excluded from averages.</p></div></div>
        {!questionRows.length ? <p className="py-6 text-center text-xs text-slate-400">No rating answers found for the current filters.</p> : <div className="overflow-x-auto"><table className="w-full min-w-[520px] text-left"><thead><tr className="border-b border-slate-100 text-[10px] uppercase tracking-wide text-slate-400"><th className="py-2 pr-3">Rating question</th><th className="py-2 pr-3">Average</th><th className="py-2 pr-3">Responses</th><th className="py-2">Relative score</th></tr></thead><tbody>{questionRows.map((q,i)=><tr key={`${q.label}-${i}`} className="border-b border-slate-50 last:border-0"><td className="py-3 pr-3 text-xs font-semibold text-slate-700">{q.label}</td><td className="py-3 pr-3 text-xs font-bold text-slate-900">{fmt(q.value)} / {q.max}</td><td className="py-3 pr-3 text-xs text-slate-500">{q.count}</td><td className="py-3"><div className="h-2 w-36 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-[#A17A37]" style={{width:`${Math.max(0,Math.min(100,(q.value/q.max)*100))}%`}}/></div></td></tr>)}</tbody></table></div>}
      </section>

      <section className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-3 flex items-center gap-2"><BarChart3 size={16} className="text-[#A17A37]"/><h3 className="text-sm font-bold text-slate-900">Multiple-choice response analysis</h3></div>
          {!choiceAnalysis.length ? <p className="py-6 text-center text-xs text-slate-400">No multiple-choice answers found for the selected filters.</p> : <div className="space-y-5">{choiceAnalysis.map(q=><div key={q.id}><p className="mb-2 text-xs font-semibold text-slate-700">{q.label}</p><div className="space-y-2">{q.options.map(option=><div key={option.label}><div className="mb-1 flex justify-between gap-2 text-[11px]"><span className="truncate text-slate-600">{option.label}</span><span className="font-semibold text-slate-700">{option.count} ({option.percent.toFixed(1)}%)</span></div><div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-[#173F70]" style={{width:`${option.percent}%`}}/></div></div>)}</div></div>)}</div>}
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-3 flex items-center gap-2"><MessageSquareText size={16} className="text-[#A17A37]"/><h3 className="text-sm font-bold text-slate-900">Written feedback comments</h3></div>
          {!writtenComments.length ? <p className="py-6 text-center text-xs text-slate-400">No written comments found for the selected filters.</p> : <div className="max-h-[360px] space-y-2 overflow-y-auto">{writtenComments.map((item,i)=><div key={i} className="rounded-xl bg-slate-50 p-3"><p className="whitespace-pre-wrap text-xs leading-5 text-slate-700">“{item.comment}”</p><p className="mt-2 text-[10px] text-slate-400">{item.course} · {item.faculty}{item.date ? ` · ${item.date}` : ''}</p></div>)}</div>}
          <p className="mt-2 text-[10px] text-slate-400">Showing up to 30 comments. Comments are displayed verbatim, not sentiment-classified.</p>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-4"><div className="flex items-center gap-2"><GraduationCap size={17} className="text-[#A17A37]"/><h3 className="text-sm font-bold text-slate-900">Program data availability</h3></div><p className="mt-2 text-xs leading-5 text-slate-600">Your current session import code does not persist the Program column. Program comparisons will populate for records that contain a <code>program</code> field. Existing records without it appear as “Not specified”.</p></section>
        <section className="rounded-2xl border border-slate-200 bg-white p-4"><div className="flex items-center gap-2"><Award size={17} className="text-[#A17A37]"/><h3 className="text-sm font-bold text-slate-900">How scores are calculated</h3></div><p className="mt-2 text-xs leading-5 text-slate-600">Only answers whose question IDs match the current questionnaire's rating-type questions contribute to rating averages. Multiple-choice and written comments are excluded. Historical questionnaire changes may require storing each session's question snapshot to support fully accurate historical question analysis.</p></section>
      </div>
      <p className="px-1 text-[10px] text-slate-400">Showing {filtered.length.toLocaleString('en-IN')} of {enriched.length.toLocaleString('en-IN')} responses. Monthly trend uses session date when available, otherwise submission date.</p>
    </div>
  </div>
}
