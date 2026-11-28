import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore'
import { signInAnonymously } from 'firebase/auth'
import { auth, db } from '../firebase'
import {
  GraduationCap,
  CheckCircle2,
  Star,
  Sparkles,
  Award,
  Smile,
  TrendingUp,
  HeartHandshake,
  Clock3,
  LockKeyhole,
  Calendar,
  User,
  BookOpen,
} from 'lucide-react'
import bgImage from '../assets/bg.jpeg'

function getSessionExpiryDate(sessionDateTime) {
  if (!sessionDateTime) return null
  const date = new Date(sessionDateTime)
  if (Number.isNaN(date.getTime())) return null
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]))
  return new Date(
    Date.UTC(
      Number(values.year),
      Number(values.month) - 1,
      Number(values.day) + 1
    ) -
      330 * 60 * 1000
  )
}

export default function StudentFeedback() {
  const { token } = useParams()
  const [session, setSession] = useState(null)
  const [answers, setAnswers] = useState({})
  const [hoveredRating, setHoveredRating] = useState({})
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [alreadySubmitted, setAlreadySubmitted] = useState(false)
  const [expiresAt, setExpiresAt] = useState(null)
  const [anonymousUid, setAnonymousUid] = useState('')

  useEffect(() => {
    ;(async () => {
      try {
        const credential = await signInAnonymously(auth)
        const uid = credential.user.uid
        setAnonymousUid(uid)

        const snap = await getDoc(doc(db, 'mahePublicFeedbackSessions', token))
        if (!snap.exists() || snap.data().status !== 'active') {
          throw new Error('This feedback link is invalid or inactive.')
        }

        const sessionData = snap.data()
        const calculatedExpiry = sessionData.expiresAt?.toDate
          ? sessionData.expiresAt.toDate()
          : getSessionExpiryDate(sessionData.sessionDateTime)

        if (!calculatedExpiry || calculatedExpiry.getTime() <= Date.now()) {
          throw new Error(
            'This feedback link has expired. Responses are accepted only until midnight IST on the scheduled session date.'
          )
        }

        setExpiresAt(calculatedExpiry)
        setSession(sessionData)

        const responseRef = doc(db, 'maheFeedbackResponses', `${token}_${uid}`)
        const existingResponse = await getDoc(responseRef)
        if (existingResponse.exists()) {
          setAlreadySubmitted(true)
          setSubmitted(true)
        }
      } catch (e) {
        setError(e.message || 'Unable to load feedback form.')
      } finally {
        setLoading(false)
      }
    })()
  }, [token])

  const questions = session?.questionSnapshot || []

  const answeredCount = questions.filter(q => {
    const val = answers[q.id]
    return val !== undefined && String(val).trim() !== ''
  }).length
  const progressPercent = questions.length
    ? Math.round((answeredCount / questions.length) * 100)
    : 0

  const ratingQuestions = questions.filter(q => q.type === 'rating')
  const answeredRatings = ratingQuestions
    .map(q => Number(answers[q.id]))
    .filter(val => !Number.isNaN(val) && val > 0)

  const liveAverage = answeredRatings.length
    ? (
        answeredRatings.reduce((acc, curr) => acc + curr, 0) /
        answeredRatings.length
      ).toFixed(1)
    : null

  const getReactionData = avg => {
    if (!avg) {
      return {
        text: 'Share feedback',
        icon: Sparkles,
        color: 'text-blue-700 bg-blue-50 border-blue-200',
      }
    }
    if (avg >= 4.5) {
      return {
        text: 'Outstanding',
        icon: Award,
        color: 'text-amber-800 bg-amber-50 border-amber-200',
      }
    }
    if (avg >= 3.5) {
      return {
        text: 'Great session',
        icon: Smile,
        color: 'text-emerald-800 bg-emerald-50 border-emerald-200',
      }
    }
    if (avg >= 2.5) {
      return {
        text: 'Good',
        icon: TrendingUp,
        color: 'text-blue-800 bg-blue-50 border-blue-200',
      }
    }
    return {
      text: 'Needs work',
      icon: HeartHandshake,
      color: 'text-rose-800 bg-rose-50 border-rose-200',
    }
  }

  const reaction = getReactionData(liveAverage)
  const ReactionIcon = reaction.icon

  const submit = async e => {
    e.preventDefault()
    setError('')
    for (const q of questions) {
      if (
        q.required &&
        (answers[q.id] === undefined || String(answers[q.id]).trim() === '')
      ) {
        return setError(`Please answer: ${q.label}`)
      }
    }
    setSubmitting(true)
    try {
      if (!anonymousUid) {
        throw new Error('Browser session not ready. Refresh and try again.')
      }

      if (!expiresAt || expiresAt.getTime() <= Date.now()) {
        throw new Error('This feedback link has expired.')
      }

      const responseRef = doc(db, 'maheFeedbackResponses', `${token}_${anonymousUid}`)
      const existingResponse = await getDoc(responseRef)
      if (existingResponse.exists()) {
        setAlreadySubmitted(true)
        setSubmitted(true)
        return
      }

      await setDoc(responseRef, {
        token,
        sessionName: session.sessionName || '',
        facultyName: session.facultyName || '',
        sessionDateTime: session.sessionDateTime || null,
        respondentUid: anonymousUid,
        answers,
        submittedAt: serverTimestamp(),
      })
      setSubmitted(true)
      setAlreadySubmitted(false)
    } catch (e) {
      setError(
        e.code === 'permission-denied'
          ? 'A response has already been submitted for this session.'
          : e.message || 'Submission failed.'
      )
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-dvh w-full items-center justify-center bg-[#091A33] p-4 text-xs font-medium text-white">
        <div className="flex items-center gap-2.5">
          <div className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
          <span>Loading MAHE feedback portal…</span>
        </div>
      </div>
    )
  }

  return (
    <div className="flex min-h-dvh w-full flex-col bg-white select-none lg:h-dvh lg:flex-row lg:overflow-hidden">
      {/* MOBILE & TABLET CAMPUS HEADER (< 1024px) */}
      <header className="relative h-32 w-full shrink-0 overflow-hidden sm:h-40 lg:hidden">
        <img
          src={bgImage}
          alt="MAHE Campus"
          className="h-full w-full object-cover object-center"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#091A33] via-[#102B50]/65 to-black/25" />

        <div className="relative z-10 flex h-full flex-col justify-between p-4 sm:px-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-[#102B50] shadow-md">
                <GraduationCap size={20} />
              </div>
              <div>
                <h1 className="text-sm font-extrabold tracking-wide text-white sm:text-base">
                  MAHE
                </h1>
                <p className="text-[10px] font-medium text-blue-100/90">
                  Manipal Academy of Higher Education
                </p>
              </div>
            </div>

            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-white/20 bg-white/10 px-2.5 py-1 text-[10px] font-semibold text-blue-100 backdrop-blur-sm">
              <LockKeyhole size={11} />
              <span>Anonymous</span>
            </span>
          </div>

          <p className="text-xs font-bold text-white/95 sm:text-sm">
            Student Class Feedback
          </p>
        </div>
      </header>

      {/* DESKTOP LEFT PANE: CAMPUS SHOWCASE WITH WAVE DIVIDER (>= 1024px) */}
      <div className="relative hidden h-full flex-1 flex-col justify-between overflow-hidden p-8 xl:p-10 lg:flex">
        <img
          src={bgImage}
          alt="MAHE Campus"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center"
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#091A33]/90 via-[#102B50]/30 to-black/20" />

        {/* Top Brand Mark */}
        <div className="relative z-10 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white text-[#102B50] shadow-xl">
            <GraduationCap size={24} />
          </div>
          <div>
            <h1 className="text-lg font-extrabold tracking-wide text-white drop-shadow">
              MAHE
            </h1>
            <p className="text-[10px] font-semibold uppercase tracking-widest text-blue-100/90">
              Manipal Academy of Higher Education
            </p>
          </div>
        </div>

        {/* Bottom Caption */}
        <div className="relative z-10 max-w-md rounded-2xl border border-white/20 bg-slate-950/55 p-5 text-white backdrop-blur-md shadow-xl">
          <p className="text-base font-extrabold leading-snug xl:text-lg">
            Student Class Feedback
          </p>
          <p className="mt-1 text-xs leading-relaxed text-blue-100/85">
            Share honest, constructive feedback on your session. Submissions close at midnight IST on the scheduled session date.
          </p>
        </div>

        {/* Organic Wave Edge */}
        <svg
          viewBox="0 0 80 800"
          preserveAspectRatio="none"
          className="pointer-events-none absolute top-0 right-0 z-20 h-full w-12 text-white xl:w-16"
          aria-hidden="true"
        >
          <path
            d="M80,0 L80,800 L20,800 C55,650 5,520 35,380 C62,250 10,130 45,0 Z"
            fill="currentColor"
          />
        </svg>
      </div>

      {/* RIGHT PANE: RESPONSIVE FEEDBACK FORM */}
      <main className="flex w-full flex-1 flex-col bg-white lg:h-full lg:w-[440px] xl:w-[500px] lg:flex-none lg:overflow-hidden">
        {submitted ? (
          <div className="my-auto flex flex-col items-center justify-center space-y-3 p-6 text-center sm:p-10">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
              <CheckCircle2 size={30} />
            </div>
            <h2 className="text-base font-extrabold text-slate-900 sm:text-lg">
              Feedback recorded
            </h2>
            <p className="max-w-xs text-xs leading-relaxed text-slate-600">
              {alreadySubmitted
                ? 'A response from this browser has already been recorded for this session. Duplicate submissions and editing are disabled.'
                : 'Your feedback has been submitted for this session.'}
            </p>
          </div>
        ) : !session ? (
          <div className="my-auto p-6 text-center text-xs font-semibold text-red-600 sm:p-10">
            {error || 'Unable to load feedback form.'}
          </div>
        ) : (
          <form
            onSubmit={submit}
            className="mx-auto flex w-full max-w-2xl flex-1 flex-col lg:h-full lg:max-w-none lg:min-h-0"
          >
            {/* SESSION METADATA HEADER */}
            <div className="shrink-0 space-y-2.5 border-b border-slate-200/90 bg-slate-50/90 p-4 sm:px-6 lg:px-5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#102B50] text-white">
                    <BookOpen size={12} />
                  </span>
                  <h2 className="truncate text-xs font-extrabold text-slate-900 sm:text-sm">
                    {session.sessionName || 'Class Feedback'}
                  </h2>
                </div>

                <span
                  className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${reaction.color}`}
                >
                  <ReactionIcon size={11} />
                  <span>{reaction.text}</span>
                </span>
              </div>

              {/* FACULTY & DATE BADGES */}
              <div className="grid grid-cols-1 gap-2 text-[11px] sm:grid-cols-2">
                <div className="flex min-w-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-slate-700">
                  <User size={12} className="shrink-0 text-[#102B50]" />
                  <span className="truncate font-semibold">
                    {session.facultyName || 'Faculty'}
                  </span>
                </div>

                {session.sessionDateTime && (
                  <div className="flex min-w-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-slate-700">
                    <Calendar size={12} className="shrink-0 text-[#102B50]" />
                    <span className="truncate font-semibold">
                      {new Date(session.sessionDateTime).toLocaleDateString(
                        'en-IN',
                        {
                          timeZone: 'Asia/Kolkata',
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                        }
                      )}
                    </span>
                  </div>
                )}
              </div>

              {/* PROGRESS BAR */}
              {questions.length > 0 && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10px] font-bold text-slate-500">
                    <span>
                      Answered {answeredCount}/{questions.length}
                      {liveAverage !== null ? ` · Avg ${liveAverage}` : ''}
                    </span>
                    <span>{progressPercent}%</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="h-full rounded-full bg-[#102B50] transition-all duration-300"
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* QUESTIONS BODY (SCROLLABLE ON DESKTOP, NATURAL FLOW ON MOBILE/TABLET) */}
            <div className="flex-1 space-y-3 p-4 sm:px-6 lg:min-h-0 lg:overflow-y-auto lg:px-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {!questions.length && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-center text-xs font-semibold text-amber-800">
                  No questionnaire configured for this session yet.
                </div>
              )}

              {questions.map((q, i) => {
                const currentVal = answers[q.id]
                const maxRating = Number(q.max ?? 5)
                const minRating = Number(q.min ?? 1)
                const ratingCount = Math.max(
                  0,
                  Math.min(10, maxRating - minRating + 1)
                )

                return (
                  <section
                    key={q.id}
                    className="space-y-2.5 rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5"
                  >
                    <label className="block text-xs font-bold leading-snug text-slate-800">
                      {i + 1}. {q.label}{' '}
                      {q.required && (
                        <span className="font-extrabold text-red-500">*</span>
                      )}
                    </label>

                    {q.type === 'rating' ? (
                      <div className="grid grid-cols-5 gap-1.5 pt-0.5">
                        {Array.from(
                          { length: ratingCount },
                          (_, n) => minRating + n
                        ).map(v => {
                          const isSelected = currentVal === v
                          const isHovered = (hoveredRating[q.id] || 0) >= v

                          return (
                            <button
                              type="button"
                              key={v}
                              onMouseEnter={() =>
                                setHoveredRating(a => ({ ...a, [q.id]: v }))
                              }
                              onMouseLeave={() =>
                                setHoveredRating(a => ({ ...a, [q.id]: 0 }))
                              }
                              onClick={() =>
                                setAnswers(a => ({ ...a, [q.id]: v }))
                              }
                              className={`flex h-9 w-full items-center justify-center gap-1 rounded-xl border text-xs font-bold transition cursor-pointer ${
                                isSelected
                                  ? 'border-[#102B50] bg-[#102B50] text-white shadow-xs'
                                  : isHovered
                                    ? 'border-amber-400 bg-amber-50 text-amber-700'
                                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                              }`}
                              title={`Rate ${v} of ${maxRating}`}
                            >
                              <Star
                                size={13}
                                className={
                                  isSelected || isHovered
                                    ? 'fill-amber-400 text-amber-400'
                                    : 'text-slate-400'
                                }
                              />
                              <span>{v}</span>
                            </button>
                          )
                        })}
                      </div>
                    ) : q.type === 'choice' ? (
                      <div className="grid grid-cols-1 gap-1.5 pt-0.5 sm:grid-cols-2">
                        {(q.options || []).map(op => {
                          const checked = currentVal === op
                          return (
                            <label
                              key={op}
                              className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-xs font-medium transition ${
                                checked
                                  ? 'border-[#102B50] bg-blue-50/80 font-semibold text-[#102B50]'
                                  : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                              }`}
                            >
                              <input
                                type="radio"
                                name={q.id}
                                checked={checked}
                                onChange={() =>
                                  setAnswers(a => ({ ...a, [q.id]: op }))
                                }
                                className="h-3.5 w-3.5 shrink-0 text-[#102B50] focus:ring-[#102B50]"
                              />
                              <span className="break-words">{op}</span>
                            </label>
                          )
                        })}
                      </div>
                    ) : (
                      <textarea
                        rows={2}
                        value={currentVal || ''}
                        onChange={e =>
                          setAnswers(a => ({ ...a, [q.id]: e.target.value }))
                        }
                        className="w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#102B50] focus:outline-none"
                        placeholder="Write your comments…"
                      />
                    )}
                  </section>
                )
              })}
            </div>

            {/* STICKY FOOTER SUBMIT BAR */}
            <div className="sticky bottom-0 z-10 shrink-0 space-y-2 border-t border-slate-200/90 bg-slate-50/95 p-4 backdrop-blur-sm sm:px-6 lg:static lg:px-5">
              {error && (
                <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                  {error}
                </p>
              )}

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-500">
                  <Clock3 size={12} className="shrink-0 text-amber-600" />
                  <span>Closes midnight IST · 1 per browser</span>
                </span>

                <button
                  type="submit"
                  disabled={submitting || !questions.length}
                  className="w-full rounded-xl bg-[#102B50] px-5 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#1a3a68] disabled:opacity-50 cursor-pointer sm:w-auto"
                >
                  {submitting ? 'Submitting…' : 'Submit Feedback'}
                </button>
              </div>
            </div>
          </form>
        )}
      </main>
    </div>
  )
}