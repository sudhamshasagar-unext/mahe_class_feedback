import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { collection, getDocs } from 'firebase/firestore'
import { db } from '../firebase'
import bgImage from '../assets/bg.jpeg'
import {
  CalendarDays,
  MessageSquare,
  Users,
  ChartNoAxesCombined,
  ArrowUpRight,
  UploadCloud,
  FileSpreadsheet,
  ClipboardList,
  BookOpen,
  RefreshCw,
  Activity,
  ChevronRight,
  Sparkles,
  CalendarCheck,
  LoaderCircle,
  MapPin,
  BarChart3,
  Award,
} from 'lucide-react'

const quickActions = [
  {
    title: 'Upload Sessions',
    description: 'Import timetable & generate links',
    path: '/sessions',
    icon: UploadCloud,
    accent: 'bg-blue-50 text-blue-700',
  },
  {
    title: 'Manage Questions',
    description: 'Edit student survey metrics',
    path: '/questions',
    icon: ClipboardList,
    accent: 'bg-amber-50 text-amber-700',
  },
  {
    title: 'View Responses',
    description: 'Inspect feedback submissions',
    path: '/responses',
    icon: MessageSquare,
    accent: 'bg-emerald-50 text-emerald-700',
  },
  {
    title: 'Generate Reports',
    description: 'Download Excel analytics',
    path: '/reports',
    icon: FileSpreadsheet,
    accent: 'bg-violet-50 text-violet-700',
  },
]

const getSessionScore = (answers = {}) => {
  const nums = Object.values(answers)
    .map((v) => Number(v))
    .filter((v) => !Number.isNaN(v) && v > 0 && v <= 10)
  if (!nums.length) return null
  return nums.reduce((a, b) => a + b, 0) / nums.length
}

export default function Dashboard() {
  const [sessions, setSessions] = useState([])
  const [responses, setResponses] = useState([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')

  const loadDashboard = async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true)
      else setLoading(true)
      setError('')

      const [sessionSnapshot, responseSnapshot] = await Promise.all([
        getDocs(collection(db, 'maheFeedbackSessions')),
        getDocs(collection(db, 'maheFeedbackResponses')),
      ])

      setSessions(
        sessionSnapshot.docs.map((item) => ({ id: item.id, ...item.data() }))
      )
      setResponses(
        responseSnapshot.docs.map((item) => ({ id: item.id, ...item.data() }))
      )
    } catch (err) {
      console.error('Dashboard loading failed:', err)
      setError(
        err.code === 'permission-denied'
          ? 'You do not have permission to view dashboard information.'
          : 'Unable to load dashboard data.'
      )
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }

  useEffect(() => {
    loadDashboard()
  }, [])

  const metrics = useMemo(() => {
    const uniqueFaculty = new Set(
      sessions.map((session) => session.facultyName?.trim()).filter(Boolean)
    )

    const ratedValues = []
    responses.forEach((response) => {
      if (!response.answers || typeof response.answers !== 'object') return
      Object.values(response.answers).forEach((answer) => {
        if (typeof answer === 'number' && Number.isFinite(answer)) {
          ratedValues.push(answer)
        }
      })
    })

    const averageRating = ratedValues.length
      ? (
          ratedValues.reduce((sum, value) => sum + value, 0) /
          ratedValues.length
        ).toFixed(2)
      : '—'

    return [
      {
        label: 'Total Sessions',
        value: sessions.length,
        sub: 'Scheduled classes',
        icon: CalendarDays,
        accent: 'bg-blue-50 text-blue-700',
      },
      {
        label: 'Responses',
        value: responses.length,
        sub: 'Total feedback',
        icon: MessageSquare,
        accent: 'bg-emerald-50 text-emerald-700',
      },
      {
        label: 'Faculty',
        value: uniqueFaculty.size,
        sub: 'Active educators',
        icon: Users,
        accent: 'bg-violet-50 text-violet-700',
      },
      {
        label: 'Avg Rating',
        value: averageRating,
        sub: ratedValues.length ? `${ratedValues.length} ratings` : 'No ratings yet',
        icon: ChartNoAxesCombined,
        accent: 'bg-amber-50 text-amber-700',
      },
    ]
  }, [sessions, responses])

  const sessionChartData = useMemo(() => {
    const countsBySession = {}
    const scoresBySession = {}

    responses.forEach((r) => {
      const name = (r.sessionName || 'Unassigned').trim()
      countsBySession[name] = (countsBySession[name] || 0) + 1
      const score = getSessionScore(r.answers)
      if (score !== null) {
        if (!scoresBySession[name]) scoresBySession[name] = []
        scoresBySession[name].push(score)
      }
    })

    sessions.forEach((s) => {
      const name = (s.sessionName || s.courseName || s.course || 'Class session').trim()
      if (!(name in countsBySession)) {
        countsBySession[name] = Number(s.responseCount || 0)
      }
    })

    const entries = Object.entries(countsBySession)
      .map(([name, count]) => {
        const list = scoresBySession[name] || []
        const avg = list.length
          ? (list.reduce((a, b) => a + b, 0) / list.length).toFixed(1)
          : null
        return { name, count, avg }
      })
      .sort((a, b) => b.count - a.count)
      .slice(0, 6)

    const maxCount = Math.max(...entries.map((e) => e.count), 1)
    return entries.map((e) => ({
      ...e,
      pct: Math.round((e.count / maxCount) * 100),
    }))
  }, [sessions, responses])

  const facultyBreakdown = useMemo(() => {
    const map = {}
    responses.forEach((r) => {
      const fac = (r.facultyName || 'Unassigned').trim()
      if (!map[fac]) map[fac] = { name: fac, responses: 0, scores: [] }
      map[fac].responses += 1
      const sc = getSessionScore(r.answers)
      if (sc !== null) map[fac].scores.push(sc)
    })

    const list = Object.values(map)
      .map((f) => ({
        name: f.name,
        responses: f.responses,
        avg: f.scores.length
          ? (f.scores.reduce((a, b) => a + b, 0) / f.scores.length).toFixed(1)
          : '—',
      }))
      .sort((a, b) => b.responses - a.responses)
      .slice(0, 5)

    const maxResp = Math.max(...list.map((x) => x.responses), 1)
    return list.map((x) => ({
      ...x,
      pct: Math.round((x.responses / maxResp) * 100),
    }))
  }, [responses])

  const todayCount = useMemo(() => {
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    return sessions.filter((session) => {
      const date = session.sessionDateTime?.toDate
        ? session.sessionDateTime.toDate()
        : new Date(session.sessionDateTime)
      if (Number.isNaN(date.getTime())) return false
      date.setHours(0, 0, 0, 0)
      return date.getTime() === today.getTime()
    }).length
  }, [sessions])

  const responseRate = sessions.length
    ? ((responses.length / sessions.length) * 100).toFixed(1)
    : '0.0'

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[#F4F6FA] p-3 sm:p-4 select-none">
      {/* ASIDE SPLIT CONTAINER */}
      <div className="mx-auto flex h-full w-full max-w-[1600px] flex-col gap-3 lg:flex-row">
        
        {/* LEFT ASIDE: CAMPUS SHOWCASE & QUICK WORKSPACE */}
        <aside className="flex w-full shrink-0 flex-col gap-3 lg:w-[340px] xl:w-[380px]">
          
          {/* CRISP VISIBLE CAMPUS CARD */}
          <div className="relative h-44 shrink-0 overflow-hidden rounded-2xl border border-slate-200/80 shadow-xs sm:h-48 lg:h-52">
            <img
              src={bgImage}
              alt="MAHE Campus"
              className="h-full w-full object-cover object-center"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#102B50] via-[#102B50]/45 to-transparent" />

            <div className="absolute top-3 left-3 inline-flex items-center gap-1 rounded-full bg-black/45 px-2.5 py-1 text-[10px] font-semibold text-white backdrop-blur-md border border-white/15">
              <MapPin size={11} className="text-[#E5C783]" />
              <span>MAHE Campus</span>
            </div>

            <div className="absolute inset-x-0 bottom-0 p-4 text-white">
              <h1 className="mt-0.5 text-base font-extrabold tracking-tight sm:text-lg">
                Feedback Overview
              </h1>
              <div className="mt-2 flex items-center gap-3 text-[11px] text-blue-100">
                <span className="inline-flex items-center gap-1">
                  <CalendarCheck size={12} className="text-[#E5C783]" />
                  {todayCount} today
                </span>
                <span>·</span>
                <span className="inline-flex items-center gap-1">
                  <Activity size={12} className="text-emerald-300" />
                  {responses.length} submissions
                </span>
              </div>
            </div>
          </div>

          {/* QUICK ACTIONS LIST */}
          <div className="flex flex-1 min-h-0 flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-2xs">
            <div className="space-y-2 overflow-y-auto">
              <div className="flex items-center justify-between px-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Quick Actions
                </span>
                <button
                  onClick={() => loadDashboard(true)}
                  disabled={refreshing || loading}
                  className="inline-flex items-center gap-1 text-[10px] font-bold text-[#102B50] hover:underline disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw size={11} className={refreshing ? 'animate-spin' : ''} />
                  Refresh
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1">
                {quickActions.map((item) => {
                  const Icon = item.icon
                  return (
                    <Link
                      key={item.path}
                      to={item.path}
                      className="group flex items-center justify-between gap-2.5 rounded-xl border border-slate-100 bg-slate-50/70 p-2.5 transition hover:border-[#102B50]/30 hover:bg-white hover:shadow-2xs"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${item.accent}`}>
                          <Icon size={15} />
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-slate-900 group-hover:text-[#102B50]">
                            {item.title}
                          </p>
                          <p className="truncate text-[10px] text-slate-500">
                            {item.description}
                          </p>
                        </div>
                      </div>
                      <ArrowUpRight size={14} className="shrink-0 text-slate-300 transition group-hover:text-[#102B50]" />
                    </Link>
                  )
                })}
              </div>
            </div>

            {/* RATIO METER */}
            <div className="mt-3 shrink-0 border-t border-slate-100 pt-3">
              <div className="flex items-center justify-between text-[11px]">
                <span className="inline-flex items-center gap-1 font-bold text-slate-700">
                  <BookOpen size={13} className="text-[#A17A37]" />
                  Avg Responses / Session
                </span>
                <span className="font-extrabold text-[#102B50]">
                  {loading
                    ? '—'
                    : sessions.length
                      ? (responses.length / sessions.length).toFixed(2)
                      : '0.00'}
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-[#102B50] transition-all"
                  style={{ width: `${Math.min(Number(responseRate), 100)}%` }}
                />
              </div>
              <Link
                to="/analytics"
                className="mt-2.5 flex w-full items-center justify-between rounded-lg bg-[#102B50] px-3 py-2 text-[11px] font-bold text-white transition hover:bg-[#173F70]"
              >
                <span>Explore Full Analytics</span>
                <ChevronRight size={14} />
              </Link>
            </div>
          </div>

        </aside>

        {/* RIGHT MAIN AREA: KPI METRICS + LIVE CHARTS */}
        <main className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
          
          {/* ERROR BANNER */}
          {error && (
            <div className="shrink-0 flex items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-700">
              <span>{error}</span>
              <button onClick={() => loadDashboard(true)} className="font-bold underline cursor-pointer">
                Retry
              </button>
            </div>
          )}

          {/* 4 COMPACT KPI CARDS */}
          <section className="grid shrink-0 grid-cols-2 gap-2.5 xl:grid-cols-4">
            {metrics.map((item) => {
              const Icon = item.icon
              return (
                <div
                  key={item.label}
                  className="flex items-center justify-between rounded-2xl border border-slate-200/80 bg-white px-3.5 py-3 shadow-2xs transition hover:border-blue-200"
                >
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      {item.label}
                    </p>
                    <p className="mt-0.5 text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl">
                      {loading ? (
                        <span className="inline-block h-6 w-12 animate-pulse rounded bg-slate-100" />
                      ) : (
                        item.value
                      )}
                    </p>
                    <p className="truncate text-[10px] text-slate-400">{item.sub}</p>
                  </div>

                  <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${item.accent}`}>
                    <Icon size={18} />
                  </div>
                </div>
              )
            })}
          </section>

          {/* CHARTS SECTION (INTERNAL SCROLL ON SMALL SCREENS, COMPACT GRID ON DESKTOP) */}
          <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto xl:grid-cols-2">
            
            {/* CHART 1: RESPONSES BY SESSION */}
            <section className="flex min-h-[210px] flex-col rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs">
              <div className="flex shrink-0 items-center justify-between border-b border-slate-100 pb-2.5">
                <div className="flex items-center gap-2">
                  <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-50 text-[#102B50]">
                    <BarChart3 size={14} />
                  </div>
                  <div>
                    <h2 className="text-xs font-extrabold text-slate-900">
                      Responses by Session
                    </h2>
                    <p className="text-[10px] text-slate-400">
                      Top sessions by feedback volume
                    </p>
                  </div>
                </div>
                <Link
                  to="/responses"
                  className="inline-flex items-center gap-1 text-[10px] font-bold text-[#102B50] hover:underline"
                >
                  <span>Details</span>
                  <ArrowUpRight size={12} />
                </Link>
              </div>

              {loading ? (
                <div className="flex flex-1 items-center justify-center gap-2 text-xs text-slate-400">
                  <LoaderCircle size={15} className="animate-spin" />
                  <span>Loading chart…</span>
                </div>
              ) : sessionChartData.length === 0 ? (
                <div className="flex flex-1 items-center justify-center text-xs text-slate-400">
                  No session feedback data yet.
                </div>
              ) : (
                <div className="mt-3 flex-1 space-y-2.5 overflow-y-auto pr-1">
                  {sessionChartData.map((item) => (
                    <div key={item.name} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="truncate font-semibold text-slate-800">
                          {item.name}
                        </span>
                        <span className="shrink-0 font-bold text-[#102B50]">
                          {item.count} {item.count === 1 ? 'resp' : 'resps'}
                          {item.avg && (
                            <span className="ml-1.5 rounded bg-amber-50 px-1.5 py-0.5 text-[9px] font-bold text-amber-700 border border-amber-200">
                              ★ {item.avg}
                            </span>
                          )}
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-[#102B50] to-blue-600 transition-all duration-300"
                          style={{ width: `${item.pct}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* CHART 2: FACULTY FEEDBACK & RATING */}
            <section className="flex min-h-[210px] flex-col rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs">
              <div className="flex shrink-0 items-center justify-between border-b border-slate-100 pb-2.5">
                <div className="flex items-center gap-2">
                  <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-50 text-[#A17A37]">
                    <Award size={14} />
                  </div>
                  <div>
                    <h2 className="text-xs font-extrabold text-slate-900">
                      Faculty Response Share
                    </h2>
                    <p className="text-[10px] text-slate-400">
                      Submissions & average score per faculty
                    </p>
                  </div>
                </div>
                <Link
                  to="/analytics"
                  className="inline-flex items-center gap-1 text-[10px] font-bold text-[#102B50] hover:underline"
                >
                  <span>Analytics</span>
                  <ArrowUpRight size={12} />
                </Link>
              </div>

              {loading ? (
                <div className="flex flex-1 items-center justify-center gap-2 text-xs text-slate-400">
                  <LoaderCircle size={15} className="animate-spin" />
                  <span>Loading faculty metrics…</span>
                </div>
              ) : facultyBreakdown.length === 0 ? (
                <div className="flex flex-1 items-center justify-center text-xs text-slate-400">
                  No faculty feedback recorded yet.
                </div>
              ) : (
                <div className="mt-3 flex-1 space-y-2.5 overflow-y-auto pr-1">
                  {facultyBreakdown.map((fac) => (
                    <div key={fac.name} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="truncate font-semibold text-slate-800">
                          {fac.name}
                        </span>
                        <span className="shrink-0 font-bold text-slate-700">
                          {fac.responses}
                          <span className="ml-1.5 rounded bg-emerald-50 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700 border border-emerald-200">
                            Avg {fac.avg}
                          </span>
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-[#A17A37] to-amber-500 transition-all duration-300"
                          style={{ width: `${fac.pct}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

          </div>

        </main>

      </div>
    </div>
  )
}