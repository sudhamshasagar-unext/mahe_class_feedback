import { useState } from 'react'
import { Navigate } from 'react-router-dom'
import {
  GraduationCap,
  LockKeyhole,
  Mail,
  ArrowRight,
  ShieldCheck,
  LoaderCircle,
  Eye,
  EyeOff,
  Sparkles,
} from 'lucide-react'
import { useAuth } from '../auth/AuthContext'
import bgImage from '../assets/bg.jpeg'

export default function Login() {
  const { user, login } = useAuth()

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  if (user) {
    return <Navigate to="/dashboard" replace />
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setLoading(true)

    try {
      await login(email.trim(), password)
    } catch (err) {
      console.error('Login failed:', err)

      const messages = {
        'auth/invalid-credential': 'Invalid email or password.',
        'auth/user-disabled': 'This administrator account has been disabled.',
        'auth/too-many-requests': 'Too many attempts. Please try again later.',
        'auth/network-request-failed': 'Network error. Please check your connection.',
      }

      setError(messages[err.code] || 'Unable to sign in. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex min-h-dvh w-full flex-col bg-white select-none lg:h-dvh lg:flex-row lg:overflow-hidden">
      {/* MOBILE & TABLET COMPACT CAMPUS HEADER (< 1024px) */}
      <header className="relative h-36 w-full shrink-0 overflow-hidden sm:h-44 lg:hidden">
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
              <ShieldCheck size={11} className="text-[#E5C783]" />
              <span>Admin Portal</span>
            </span>
          </div>

          <p className="text-xs font-bold text-white/95 sm:text-sm">
            Class Feedback Management System
          </p>
        </div>
      </header>

      {/* DESKTOP LEFT PANE: CAMPUS SHOWCASE WITH WAVE DIVIDER (>= 1024px) */}
      <div className="relative hidden h-full flex-1 flex-col justify-between overflow-hidden p-8 xl:p-11 lg:flex">
        <img
          src={bgImage}
          alt="MAHE Campus"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center"
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#091A33]/92 via-[#102B50]/35 to-black/20" />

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
        {/* <div className="relative z-10 max-w-md space-y-2.5 rounded-2xl border border-white/20 bg-slate-950/55 p-6 text-white backdrop-blur-md shadow-xl">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[#E5C783]">
            <Sparkles size={11} />
            <span>Class Feedback Portal</span>
          </div>

          <h2 className="text-xl font-extrabold leading-snug xl:text-2xl">
            Better feedback. Better learning. Better outcomes.
          </h2>

          <p className="text-xs leading-relaxed text-blue-100/85">
            A centralized administrative workspace for managing class schedules, custom questionnaires, and real-time student feedback insights.
          </p>
        </div> */}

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

      {/* RIGHT PANE: COMPACT LOGIN FORM */}
      <main className="flex w-full flex-1 flex-col justify-center bg-white px-5 py-8 sm:px-8 lg:h-full lg:w-[440px] xl:w-[490px] lg:flex-none lg:overflow-y-auto lg:px-10">
        <div className="mx-auto w-full max-w-sm space-y-6">
          {/* Form Header */}
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-200/80 bg-amber-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[#A17A37]">
              <ShieldCheck size={12} />
              <span>Administrator Access</span>
            </div>

            <h2 className="text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl">
              Welcome back
            </h2>

            <p className="text-xs text-slate-500">
              Sign in with your administrator credentials to continue.
            </p>
          </div>

          {/* Login Form */}
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="admin-email"
                className="block text-[11px] font-bold uppercase tracking-wider text-slate-600"
              >
                Email Address
              </label>

              <div className="relative">
                <Mail
                  size={15}
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                />

                <input
                  id="admin-email"
                  type="email"
                  required
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@manipal.edu"
                  className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50/60 pl-10 pr-3.5 text-xs font-medium text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-[#102B50] focus:bg-white focus:ring-2 focus:ring-[#102B50]/10"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="admin-password"
                className="block text-[11px] font-bold uppercase tracking-wider text-slate-600"
              >
                Password
              </label>

              <div className="relative">
                <LockKeyhole
                  size={15}
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                />

                <input
                  id="admin-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50/60 pl-10 pr-10 text-xs font-medium text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-[#102B50] focus:bg-white focus:ring-2 focus:ring-[#102B50]/10"
                />

                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
                >
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>

            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[#102B50] text-xs font-bold text-white shadow-sm transition hover:bg-[#173F70] disabled:opacity-60 active:scale-[0.99] cursor-pointer"
            >
              {loading ? (
                <>
                  <LoaderCircle size={15} className="animate-spin" />
                  <span>Signing in…</span>
                </>
              ) : (
                <>
                  <span>Sign In</span>
                  <ArrowRight size={15} />
                </>
              )}
            </button>
          </form>

          {/* Footer Note */}
          <div className="border-t border-slate-100 pt-4 text-center text-[10px] font-medium text-slate-400">
            MAHE Class Feedback Management System
          </div>
        </div>
      </main>
    </div>
  )
}