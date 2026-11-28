import { useEffect, useMemo, useState } from 'react'
import { collection, onSnapshot, orderBy, query } from 'firebase/firestore'
import { db } from '../firebase'
import { Eye, X, MessageSquare, Filter, Star, ChevronDown, ChevronUp, FolderOpen } from 'lucide-react'

export default function Responses() {
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState(null)
  const [filter, setFilter] = useState('')
  const [expandedSessions, setExpandedSessions] = useState({})

  useEffect(() => {
    const q = query(
      collection(db, 'maheFeedbackResponses'),
      orderBy('submittedAt', 'desc')
    )
    return onSnapshot(
      q,
      snap => {
        const fetchedRows = snap.docs.map(d => ({ id: d.id, ...d.data() }))
        setRows(fetchedRows)
        
        // Default all session groups to expanded initially
        const allSessions = [...new Set(fetchedRows.map(r => r.sessionName).filter(Boolean))]
        const initialExpanded = {}
        allSessions.forEach(s => { initialExpanded[s] = true })
        setExpandedSessions(initialExpanded)

        setLoading(false)
      },
      e => {
        console.error(e)
        setLoading(false)
      }
    )
  }, [])

  const sessions = useMemo(
    () => [...new Set(rows.map(r => r.sessionName).filter(Boolean))],
    [rows]
  )

  const filtered = rows.filter(
    r => !filter || r.sessionName === filter
  )

  // Helper to compute average rating for a response's answers
  const getResponseAverage = (answers = {}) => {
    const numericValues = Object.values(answers)
      .map(val => Number(val))
      .filter(val => !isNaN(val) && val > 0 && val <= 10)

    if (!numericValues.length) return null
    return (numericValues.reduce((acc, curr) => acc + curr, 0) / numericValues.length).toFixed(1)
  }

  // Compute overall average across filtered responses
  const overallAverage = useMemo(() => {
    const allAverages = filtered
      .map(r => getResponseAverage(r.answers))
      .filter(avg => avg !== null)
      .map(Number)

    if (!allAverages.length) return '—'
    return (allAverages.reduce((acc, curr) => acc + curr, 0) / allAverages.length).toFixed(1)
  }, [filtered])

  // Group filtered rows by session name
  const groupedBySession = useMemo(() => {
    const map = {}
    filtered.forEach(r => {
      const sName = r.sessionName || 'Unassigned Session'
      if (!map[sName]) map[sName] = []
      map[sName].push(r)
    })
    return map
  }, [filtered])

  const toggleSession = (sessionName) => {
    setExpandedSessions(prev => ({
      ...prev,
      [sessionName]: !prev[sessionName]
    }))
  }

  return (
    <div className="flex h-full w-full flex-col overflow-y-auto bg-[#F5F7FA] p-3 sm:p-4 select-none">
      <div className="mx-auto w-full max-w-7xl space-y-3 pb-12">

        {/* HEADER SECTION */}
        <div className="flex flex-col gap-2.5 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs sm:flex-row sm:items-center sm:justify-between">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#A17A37]">
              Feedback Management
            </span>
            <h1 className="text-base sm:text-lg font-extrabold tracking-tight text-slate-900">
              Student Responses
            </h1>
            <p className="text-xs text-slate-500">
              Review and analyze submitted feedback grouped by session.
            </p>
          </div>

          {/* METRIC BADGES */}
          <div className="flex items-center gap-2">
            <div className="inline-flex items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50/50 px-3 py-1.5 shadow-2xs">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                <MessageSquare size={14} />
              </div>
              <div>
                <p className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">Submissions</p>
                <p className="text-xs font-bold text-slate-900">{rows.length}</p>
              </div>
            </div>

            <div className="inline-flex items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50/50 px-3 py-1.5 shadow-2xs">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
                <Star size={14} className="fill-amber-400 text-amber-400" />
              </div>
              <div>
                <p className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">Avg Score</p>
                <p className="text-xs font-bold text-slate-900">{overallAverage}</p>
              </div>
            </div>
          </div>
        </div>

        {/* FILTER BAR */}
        <div className="flex flex-col gap-2 rounded-xl border border-slate-200/80 bg-white p-3 sm:flex-row sm:items-center sm:justify-between shadow-2xs">
          <div className="flex items-center gap-2">
            <Filter size={13} className="text-slate-400" />
            <select
              value={filter}
              onChange={e => setFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white py-1.5 pr-4 pl-2 text-xs font-medium text-slate-700 focus:border-blue-500 focus:outline-none cursor-pointer shadow-2xs"
            >
              <option value="">All Sessions ({rows.length})</option>
              {sessions.map(s => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>

          <span className="text-[11px] text-slate-500">
            Showing <strong className="text-slate-800">{filtered.length}</strong> responses across <strong className="text-slate-800">{Object.keys(groupedBySession).length}</strong> sessions
          </span>
        </div>

        {/* GROUPED SESSIONS ACCORDION LIST */}
        <div className="space-y-2.5">
          {Object.entries(groupedBySession).map(([sessionName, sessionRows]) => {
            const isExpanded = expandedSessions[sessionName] !== false

            // Calculate session average score
            const sessionAverages = sessionRows
              .map(r => getResponseAverage(r.answers))
              .filter(avg => avg !== null)
              .map(Number)

            const sessionAvgScore = sessionAverages.length
              ? (sessionAverages.reduce((acc, curr) => acc + curr, 0) / sessionAverages.length).toFixed(1)
              : '—'

            return (
              <div key={sessionName} className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-2xs">
                
                {/* SESSION HEADER / ACCORDION TOGGLE */}
                <div
                  onClick={() => toggleSession(sessionName)}
                  className="flex flex-wrap items-center justify-between gap-3 bg-slate-50/80 px-3.5 py-2.5 cursor-pointer select-none transition hover:bg-slate-100/70 border-b border-slate-100"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-6 w-6 items-center justify-center rounded-lg bg-blue-100 text-blue-700">
                      <FolderOpen size={13} />
                    </div>
                    <div>
                      <h3 className="text-xs font-bold text-slate-900">{sessionName}</h3>
                      <p className="text-[10px] text-slate-500">
                        Faculty: <span className="font-semibold text-slate-700">{sessionRows[0]?.facultyName || '—'}</span>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5">
                    {/* SESSION STATS BADGES */}
                    <div className="flex items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700 border border-amber-200">
                        <Star size={11} className="fill-amber-400 text-amber-400" />
                        Avg: {sessionAvgScore}
                      </span>
                      <span className="inline-flex items-center rounded-md bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700 border border-blue-200">
                        {sessionRows.length} {sessionRows.length === 1 ? 'Response' : 'Responses'}
                      </span>
                    </div>

                    <div className="text-slate-400">
                      {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                    </div>
                  </div>
                </div>

                {/* SESSION RESPONSES TABLE (COLLAPSIBLE) */}
                {isExpanded && (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[700px] text-left text-xs">
                      <thead className="bg-slate-50/40 text-[9px] font-bold text-slate-400 uppercase tracking-wider border-b border-slate-100">
                        <tr>
                          <th className="px-3.5 py-2">Submitted At</th>
                          <th className="px-3.5 py-2 text-center">Avg Rating</th>
                          <th className="px-3.5 py-2 text-center">Answers Count</th>
                          <th className="px-3.5 py-2 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {sessionRows.map(r => {
                          const avg = getResponseAverage(r.answers)
                          return (
                            <tr key={r.id} className="hover:bg-slate-50/60 transition text-xs">
                              <td className="px-3.5 py-2 whitespace-nowrap text-slate-600 font-medium">
                                {r.submittedAt?.toDate ? r.submittedAt.toDate().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—'}
                              </td>
                              <td className="px-3.5 py-2 text-center">
                                {avg ? (
                                  <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700 border border-amber-200">
                                    <Star size={10} className="fill-amber-400 text-amber-400" />
                                    {avg}
                                  </span>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>
                              <td className="px-3.5 py-2 text-center">
                                <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-blue-50 text-[10px] font-bold text-blue-700">
                                  {Object.keys(r.answers || {}).length}
                                </span>
                              </td>
                              <td className="px-3.5 py-2 text-right">
                                <button
                                  onClick={() => setSelected(r)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[10px] font-semibold text-slate-700 shadow-2xs hover:bg-slate-50 active:scale-95 transition-all cursor-pointer"
                                >
                                  <Eye size={12} />
                                  View Details
                                </button>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )
          })}

          {!loading && !filtered.length && (
            <div className="rounded-2xl border border-slate-200/80 bg-white p-10 text-center text-xs text-slate-400 shadow-2xs">
              No feedback responses received yet.
            </div>
          )}

          {loading && (
            <div className="rounded-2xl border border-slate-200/80 bg-white p-10 text-center text-xs text-slate-400 shadow-2xs">
              Loading responses…
            </div>
          )}
        </div>

        {/* DETAIL MODAL */}
        {selected && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-2xs"
            onClick={() => setSelected(null)}
          >
            <div
              onClick={e => e.stopPropagation()}
              className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl animate-in fade-in zoom-in-95 duration-150"
            >
              <div className="flex items-start justify-between border-b border-slate-100 pb-3">
                <div>
                  <h2 className="text-xs font-bold text-slate-900">Response Details</h2>
                  <p className="mt-0.5 text-[11px] font-medium text-slate-500">
                    {selected.sessionName} <span className="text-slate-300">·</span> {selected.facultyName}
                  </p>
                </div>
                <button
                  onClick={() => setSelected(null)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>

              {/* MODAL SCORE SUMMARY */}
              {getResponseAverage(selected.answers) && (
                <div className="mt-3 flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50/60 p-2.5">
                  <div className="flex items-center gap-2">
                    <Star size={14} className="fill-amber-400 text-amber-400" />
                    <span className="text-[11px] font-bold text-amber-900">Submission Average Score</span>
                  </div>
                  <span className="text-[11px] font-extrabold text-amber-800">
                    {getResponseAverage(selected.answers)} / 5
                  </span>
                </div>
              )}

              <div className="mt-3 space-y-2.5">
                {Object.entries(selected.answers || {}).map(([id, answer], i) => (
                  <div key={id} className="rounded-xl border border-slate-100 bg-slate-50/50 p-3">
                    <div className="flex items-center justify-between">
                      <p className="text-[9px] font-bold text-slate-400 uppercase tracking-wider font-mono">
                        Question {i + 1}
                      </p>
                      {!isNaN(Number(answer)) && Number(answer) > 0 && (
                        <span className="inline-flex items-center gap-1 rounded bg-amber-100/60 px-1.5 py-0.5 text-[9px] font-bold text-amber-800">
                          <Star size={9} className="fill-amber-400 text-amber-400" />
                          {answer}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-xs font-semibold text-slate-800">
                      {String(answer)}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

      </div>
    </div>
  )
}