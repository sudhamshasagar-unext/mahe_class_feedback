
import { useLocation, Link } from 'react-router-dom'
import {
  Construction,
  ArrowLeft,
  GraduationCap,
} from 'lucide-react'

const MODULE_INFO = {
  '/sessions': {
    title: 'Session Management',
    description: 'Upload class schedules and generate unique feedback links.',
  },
  '/questions': {
    title: 'Question Management',
    description: 'Configure and manage the student feedback questionnaire.',
  },
  '/responses': {
    title: 'Feedback Responses',
    description: 'View and retrieve all historical student responses.',
  },
  '/analytics': {
    title: 'Analytics & Insights',
    description: 'Analyse class performance and student feedback trends.',
  },
  '/reports': {
    title: 'Reports Centre',
    description: 'Generate weekly, monthly and custom-period reports.',
  },
}

export default function ModulePlaceholder() {
  const location = useLocation()
  const info = MODULE_INFO[location.pathname]

  return (
    <div className="min-h-full flex items-center justify-center p-6">

      <div className="max-w-md w-full text-center">

        <div className="h-16 w-16 mx-auto rounded-2xl bg-[#EEF3F9] text-[#173F70] flex items-center justify-center">
          <Construction size={29} />
        </div>

        <p className="mt-6 text-[10px] font-bold uppercase tracking-[2px] text-[#A17A37]">
          MAHE Class Feedback
        </p>

        <h1 className="mt-3 text-2xl font-bold text-slate-900">
          {info?.title || 'Coming Soon'}
        </h1>

        <p className="mt-3 text-sm text-slate-500 leading-6">
          {info?.description}
        </p>

        <div className="mt-7 inline-flex items-center gap-2 rounded-full bg-amber-50 border border-amber-100 px-4 py-2 text-xs font-semibold text-amber-700">
          <span className="h-2 w-2 rounded-full bg-amber-500" />
          Under Development
        </div>

        <div>
          <Link
            to="/dashboard"
            className="inline-flex items-center gap-2 mt-8 text-xs font-semibold text-[#173F70] hover:text-[#A17A37]"
          >
            <ArrowLeft size={15} />
            Back to Dashboard
          </Link>
        </div>

        <div className="mt-12 flex justify-center items-center gap-2 text-[10px] text-slate-400">
          <GraduationCap size={15} />
          MAHE Class Feedback Portal
        </div>

      </div>

    </div>
  )
}
