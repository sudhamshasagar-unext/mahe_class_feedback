import { Menu, Bell, UserCircle } from 'lucide-react'
import { useAuth } from '../auth/AuthContext'

const PAGE_TITLES = {
  '/dashboard': 'Dashboard',
  '/sessions': 'Session Management',
  '/questions': 'Question Management',
  '/responses': 'Feedback Responses',
  '/analytics': 'Analytics & Insights',
  '/reports': 'Reports Centre',
}

export default function Header({ onMenuClick, pathname }) {
  const { user } = useAuth()

  const title = PAGE_TITLES[pathname] || 'MAHE Feedback Portal'

  return (
    <header className="h-[64px] shrink-0 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between select-none">

      <div className="flex items-center gap-3">

        <button
          onClick={onMenuClick}
          className="lg:hidden h-8 w-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-600"
          aria-label="Open navigation"
        >
          <Menu size={18} />
        </button>

        <div>
          <h2 className="text-xs sm:text-sm font-bold text-slate-900">
            {title}
          </h2>

          <p className="hidden sm:block text-[10px] text-slate-400">
            MAHE / {title}
          </p>
        </div>

      </div>

      <div className="flex items-center gap-3">

        <div className="hidden sm:flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
          <span className="text-[10px] font-semibold text-emerald-700">
            Admin Portal
          </span>
        </div>

        <button
          type="button"
          className="relative text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-50 transition-colors"
          aria-label="Notifications"
        >
          <Bell size={18} />
        </button>

        <div className="flex items-center gap-2 border-l border-slate-200 pl-3">

          <UserCircle size={26} className="text-[#102B50]" />

          <div className="hidden sm:block max-w-[140px]">
            <p className="text-xs font-semibold text-slate-800 truncate">
              {user?.displayName || 'Administrator'}
            </p>
            <p className="text-[10px] text-slate-400 truncate">
              {user?.email}
            </p>
          </div>

        </div>

      </div>

    </header>
  )
}