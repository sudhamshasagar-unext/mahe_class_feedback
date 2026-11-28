import { useEffect, useState } from 'react'
import {
  doc,
  getDoc,
  setDoc,
  serverTimestamp,
} from 'firebase/firestore'
import { onAuthStateChanged } from 'firebase/auth'
import { auth, db } from '../firebase'
import {
  Plus,
  Save,
  Trash2,
  AlertCircle,
  CheckCircle,
  HelpCircle,
  Sliders,
  Layers,
  Star,
  CheckSquare,
  MessageSquareText,
  Pencil,
} from 'lucide-react'

const CONFIG = doc(db, 'maheFeedbackQuestions', 'current')

const makeQuestion = () => ({
  id: crypto.randomUUID(),
  type: 'rating',
  label: '',
  required: true,
  min: 1,
  max: 5,
  options: [''],
})

const normalizeForCompare = (list = []) =>
  list.map((q, index) => ({
    id: q.id,
    order: index,
    type: q.type || 'rating',
    label: String(q.label || '').trim(),
    required: Boolean(q.required),
    min: q.type === 'rating' ? Number(q.min ?? 1) : null,
    max: q.type === 'rating' ? Number(q.max ?? 5) : null,
    options:
      q.type === 'choice'
        ? (q.options || []).map((x) => String(x || '').trim()).filter(Boolean)
        : [],
  }))

export default function Questions() {
  const [questions, setQuestions] = useState([])
  const [savedSnapshot, setSavedSnapshot] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [messageType, setMessageType] = useState('success')
  const [activeQuestionId, setActiveQuestionId] = useState(null)

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      try {
        setLoading(true)
        setMessage('')

        if (!user) {
          throw new Error('Admin is not authenticated. Please log in again.')
        }

        const adminRef = doc(db, 'maheFeedbackAdmins', user.uid)
        const adminSnap = await getDoc(adminRef)

        if (!adminSnap.exists()) {
          throw new Error('Admin document does not exist for this UID.')
        }

        if (adminSnap.data()?.active !== true) {
          throw new Error('Admin account is inactive.')
        }

        const snap = await getDoc(CONFIG)
        if (snap.exists()) {
          const loaded = snap.data().questions || []
          setQuestions(loaded)
          setSavedSnapshot(JSON.stringify(normalizeForCompare(loaded)))
          if (loaded.length > 0) setActiveQuestionId(loaded[0].id)
        } else {
          setQuestions([])
          setSavedSnapshot(JSON.stringify([]))
        }
      } catch (error) {
        console.error('Question loading failed:', error)
        setMessage(error.message || 'Unable to load questionnaire.')
        setMessageType('error')
      } finally {
        setLoading(false)
      }
    })

    return () => unsubscribe()
  }, [])

  const hasUnsavedChanges =
    JSON.stringify(normalizeForCompare(questions)) !== savedSnapshot

  const update = (id, patch) => {
    setQuestions((current) =>
      current.map((q) => (q.id === id ? { ...q, ...patch } : q))
    )
  }

  const addQuestion = () => {
    const newQ = makeQuestion()
    setQuestions((prev) => [...prev, newQ])
    setActiveQuestionId(newQ.id)
    setMessage('')
  }

  const removeQuestion = (id) => {
    setQuestions((prev) => {
      const filtered = prev.filter((x) => x.id !== id)
      if (activeQuestionId === id) {
        setActiveQuestionId(filtered.length > 0 ? filtered[0].id : null)
      }
      return filtered
    })
  }

  const save = async () => {
    setMessage('')

    if (!questions.length) {
      setMessage('Add at least one question.')
      setMessageType('error')
      return
    }

    if (questions.some((q) => !q.label.trim())) {
      setMessage('Every question needs question text.')
      setMessageType('error')
      return
    }

    if (
      questions.some(
        (q) =>
          q.type === 'choice' &&
          (q.options || []).filter((x) => x.trim()).length < 2
      )
    ) {
      setMessage('Multiple-choice questions need at least two options.')
      setMessageType('error')
      return
    }

    if (
      questions.some(
        (q) =>
          q.type === 'rating' &&
          (!Number.isInteger(Number(q.min)) ||
            !Number.isInteger(Number(q.max)) ||
            Number(q.min) < 0 ||
            Number(q.max) > 10 ||
            Number(q.min) >= Number(q.max))
      )
    ) {
      setMessage(
        'Rating maximum must be greater than minimum. Use values between 0 and 10.'
      )
      setMessageType('error')
      return
    }

    setSaving(true)

    try {
      const cleanedQuestions = normalizeForCompare(questions)

      await setDoc(CONFIG, {
        questions: cleanedQuestions,
        updatedAt: serverTimestamp(),
      })

      setQuestions(cleanedQuestions)
      setSavedSnapshot(JSON.stringify(cleanedQuestions))
      setMessage(
        'Questionnaire saved successfully. It will be used for newly generated feedback links.'
      )
      setMessageType('success')
    } catch (error) {
      console.error('Questionnaire save failed:', error)
      setMessage(error.message || 'Unable to save questionnaire.')
      setMessageType('error')
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#F5F7FA] p-8 text-xs font-medium text-slate-500">
        <div className="flex items-center gap-2">
          <div className="h-4 w-4 animate-spin rounded-full border-2 border-[#102B50] border-t-transparent" />
          Loading questionnaire builder…
        </div>
      </div>
    )
  }

  const activeQuestion =
    questions.find((q) => q.id === activeQuestionId) || questions[0] || null
  const activeIndex = activeQuestion
    ? questions.findIndex((x) => x.id === activeQuestion.id)
    : -1

  const isSaveDisabled = saving || !questions.length || !hasUnsavedChanges

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[#F5F7FA] select-none">
      {/* COMPACT HEADER BAR */}
      <header className="shrink-0 border-b border-slate-200/90 bg-white px-4 py-2.5 sm:px-6">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#102B50] text-white shadow-2xs">
              <Sliders size={15} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xs font-extrabold tracking-tight text-slate-900 sm:text-sm">
                  Feedback Questionnaire
                </h1>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                  {questions.length}{' '}
                  {questions.length === 1 ? 'question' : 'questions'}
                </span>
                {questions.length > 0 && !hasUnsavedChanges && (
                  <span className="hidden items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 border border-emerald-200 sm:inline-flex">
                    <CheckCircle size={10} /> Saved
                  </span>
                )}
              </div>
              <p className="text-[10px] text-slate-400">
                Applied to newly generated student feedback links
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={addQuestion}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-50 active:scale-95 cursor-pointer"
            >
              <Plus size={14} className="text-[#102B50]" />
              <span>Add Question</span>
            </button>

            <button
              type="button"
              disabled={isSaveDisabled}
              onClick={save}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                isSaveDisabled
                  ? 'border border-slate-200 bg-slate-100 text-slate-500 cursor-not-allowed'
                  : 'bg-[#102B50] text-white shadow-sm hover:bg-[#1a3a68] active:scale-95 cursor-pointer'
              }`}
            >
              {saving ? (
                <>
                  <Save size={13} className="animate-pulse" />
                  <span>Saving…</span>
                </>
              ) : !hasUnsavedChanges && questions.length > 0 ? (
                <>
                  <Pencil size={13} />
                  <span>Edit Existing Questions</span>
                </>
              ) : (
                <>
                  <Save size={13} />
                  <span>Save Changes</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* STATUS BANNER */}
      {message && (
        <div className="mx-auto w-full max-w-[1440px] shrink-0 px-4 pt-2.5 sm:px-6">
          <div
            className={`flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium shadow-2xs ${
              messageType === 'error'
                ? 'border border-red-200 bg-red-50 text-red-700'
                : 'border border-emerald-200 bg-emerald-50 text-emerald-800'
            }`}
          >
            {messageType === 'error' ? (
              <AlertCircle size={14} className="shrink-0 text-red-600" />
            ) : (
              <CheckCircle size={14} className="shrink-0 text-emerald-600" />
            )}
            <span>{message}</span>
          </div>
        </div>
      )}

      {/* ASIDE SPLIT WORKSPACE (INTERNAL SCROLL ON EACH PANE) */}
      <div className="mx-auto flex min-h-0 w-full max-w-[1440px] flex-1 flex-col gap-3 overflow-hidden p-3 sm:p-4 lg:flex-row">
        {/* LEFT ASIDE: QUESTION LIST */}
        <aside className="flex max-h-[190px] w-full shrink-0 flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs lg:max-h-none lg:w-80">
          <div className="flex shrink-0 items-center justify-between border-b border-slate-100 bg-slate-50/70 px-3.5 py-2.5">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              <Layers size={12} className="text-[#102B50]" />
              <span>Questions ({questions.length})</span>
            </span>
            <span className="text-[10px] text-slate-400">Select to edit</span>
          </div>

          <div className="flex-1 min-h-0 space-y-1.5 overflow-y-auto p-2">
            {questions.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-400">
                No questions yet. Click &ldquo;Add Question&rdquo;.
              </div>
            ) : (
              questions.map((q, idx) => {
                const isSelected = q.id === activeQuestion?.id
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setActiveQuestionId(q.id)}
                    className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition cursor-pointer ${
                      isSelected
                        ? 'border border-[#102B50]/20 bg-[#102B50] font-bold text-white shadow-2xs'
                        : 'border border-transparent bg-slate-50/60 font-medium text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[10px] font-extrabold ${
                        isSelected
                          ? 'bg-white text-[#102B50]'
                          : 'bg-white text-slate-600 ring-1 ring-slate-200'
                      }`}
                    >
                      {idx + 1}
                    </span>

                    <span className="min-w-0 flex-1 truncate">
                      {q.label.trim() || `Untitled question ${idx + 1}`}
                    </span>

                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                        isSelected
                          ? 'bg-white/15 text-blue-100'
                          : 'bg-white text-slate-500 ring-1 ring-slate-200'
                      }`}
                    >
                      {q.type}
                    </span>
                  </button>
                )
              })
            )}
          </div>
        </aside>

        {/* RIGHT PANE: ACTIVE QUESTION EDITOR */}
        <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs">
          {!activeQuestion ? (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
                <HelpCircle size={22} />
              </div>
              <p className="mt-2.5 text-xs font-bold text-slate-800">
                No question selected
              </p>
              <p className="mt-1 text-[11px] text-slate-400">
                Add a question to configure its prompt, type, and options.
              </p>
            </div>
          ) : (
            <div className="flex-1 min-h-0 space-y-4 overflow-y-auto p-4 sm:p-5">
              {/* EDITOR TOP BAR */}
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <div className="flex items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-blue-50 text-[11px] font-extrabold text-[#102B50]">
                    {activeIndex + 1}
                  </span>
                  <h2 className="text-xs font-extrabold text-slate-900">
                    Question {activeIndex + 1} Settings
                  </h2>
                </div>

                <button
                  type="button"
                  onClick={() => removeQuestion(activeQuestion.id)}
                  className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold text-red-600 transition hover:bg-red-50 cursor-pointer"
                >
                  <Trash2 size={13} />
                  <span>Remove</span>
                </button>
              </div>

              {/* PROMPT */}
              <div className="space-y-1">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Question Prompt <span className="text-red-500">*</span>
                </label>
                <textarea
                  rows={2}
                  value={activeQuestion.label}
                  onChange={(e) =>
                    update(activeQuestion.id, { label: e.target.value })
                  }
                  placeholder="Enter the question shown to students…"
                  className="w-full resize-none rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2 text-xs font-semibold text-slate-900 placeholder:text-slate-400 focus:border-[#102B50] focus:bg-white focus:outline-none"
                />
              </div>

              {/* TYPE & REQUIRED */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Answer Type
                  </label>
                  <select
                    value={activeQuestion.type}
                    onChange={(e) =>
                      update(activeQuestion.id, { type: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus:border-[#102B50] focus:outline-none cursor-pointer"
                  >
                    <option value="rating">Rating Scale</option>
                    <option value="choice">Multiple Choice</option>
                    <option value="text">Written Response</option>
                  </select>
                </div>

                <div className="flex items-end">
                  <label className="flex w-full cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-100/70">
                    <span>Required question</span>
                    <input
                      type="checkbox"
                      checked={Boolean(activeQuestion.required)}
                      onChange={(e) =>
                        update(activeQuestion.id, { required: e.target.checked })
                      }
                      className="h-4 w-4 rounded border-slate-300 text-[#102B50] focus:ring-[#102B50] cursor-pointer"
                    />
                  </label>
                </div>
              </div>

              {/* RATING BOUNDS */}
              {activeQuestion.type === 'rating' && (
                <div className="space-y-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-800">
                      <Star size={13} className="fill-amber-400 text-amber-500" />
                      <span>Scale Range (0–10)</span>
                    </span>
                    <span className="text-[10px] text-slate-400">
                      Min must be less than Max
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Min
                      </label>
                      <input
                        type="number"
                        min="0"
                        max="9"
                        value={activeQuestion.min ?? 1}
                        onChange={(e) =>
                          update(activeQuestion.id, {
                            min: Number(e.target.value),
                          })
                        }
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-center text-xs font-bold text-slate-800 focus:border-[#102B50] focus:outline-none"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Max
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="10"
                        value={activeQuestion.max ?? 5}
                        onChange={(e) =>
                          update(activeQuestion.id, {
                            max: Number(e.target.value),
                          })
                        }
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-center text-xs font-bold text-slate-800 focus:border-[#102B50] focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* MULTIPLE CHOICE OPTIONS */}
              {activeQuestion.type === 'choice' && (
                <div className="space-y-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-800">
                      <CheckSquare size={13} className="text-[#102B50]" />
                      <span>Choice Options</span>
                    </span>
                    <span className="text-[10px] text-slate-400">
                      Minimum 2 options
                    </span>
                  </div>

                  <div className="space-y-2">
                    {(activeQuestion.options || []).map((op, oi) => (
                      <div key={oi} className="flex items-center gap-2">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white text-[10px] font-bold text-slate-500 ring-1 ring-slate-200">
                          {oi + 1}
                        </span>
                        <input
                          value={op}
                          onChange={(e) =>
                            update(activeQuestion.id, {
                              options: (activeQuestion.options || []).map(
                                (x, j) => (j === oi ? e.target.value : x)
                              ),
                            })
                          }
                          placeholder={`Option ${oi + 1}`}
                          className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:border-[#102B50] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            update(activeQuestion.id, {
                              options: (activeQuestion.options || []).filter(
                                (_, j) => j !== oi
                              ),
                            })
                          }
                          className="rounded-lg p-1.5 text-slate-400 transition hover:bg-red-50 hover:text-red-500 cursor-pointer"
                          title="Remove option"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      update(activeQuestion.id, {
                        options: [...(activeQuestion.options || []), ''],
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-3 py-1.5 text-[11px] font-bold text-[#102B50] transition hover:bg-blue-100 cursor-pointer"
                  >
                    <Plus size={12} />
                    <span>Add Option</span>
                  </button>
                </div>
              )}

              {/* WRITTEN RESPONSE NOTE */}
              {activeQuestion.type === 'text' && (
                <div className="flex items-center gap-2.5 rounded-xl border border-blue-100 bg-blue-50/60 p-3 text-xs text-slate-700">
                  <MessageSquareText
                    size={16}
                    className="shrink-0 text-[#102B50]"
                  />
                  <span className="text-[11px]">
                    Students will get a text area to enter open-ended comments.
                  </span>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}