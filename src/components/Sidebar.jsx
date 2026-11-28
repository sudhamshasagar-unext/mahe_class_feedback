import { NavLink, useNavigate } from 'react-router-dom'
import {
  GraduationCap,
  LayoutDashboard,
  CalendarDays,
  CalendarCheck2,
  ClipboardList,
  MessageSquare,
  ChartNoAxesCombined,
  FileSpreadsheet,
  LogOut,
  X,
} from 'lucide-react'
import bgImage from '../assets/bg.jpeg'

const navigation = [
  {
    label: 'OVERVIEW',
    items: [
      {
        name: 'Dashboard',
        path: '/dashboard',
        icon: LayoutDashboard,
      },
    ],
  },
  {
    label: 'FEEDBACK MANAGEMENT',
    items: [
      {
        name: 'Sessions',
        path: '/sessions',
        icon: CalendarDays,
      },
      {
        name: 'Completed Sessions',
        path: '/completed-sessions',
        icon: CalendarCheck2,
      },
      {
        name: 'Questions',
        path: '/questions',
        icon: ClipboardList,
      },
      {
        name: 'Responses',
        path: '/responses',
        icon: MessageSquare,
      },
    ],
  },
  {
    label: 'ANALYTICS',
    items: [
      {
        name: 'Insights',
        path: '/analytics',
        icon: ChartNoAxesCombined,
      },
      {
        name: 'Reports',
        path: '/reports',
        icon: FileSpreadsheet,
      },
    ],
  },
]

export default function Sidebar({
  onClose,
  onLogout,
}) {
  const navigate = useNavigate()

  return (
    <div className="relative h-full flex flex-col overflow-hidden bg-[#102B50] text-white border-r border-white/15 shadow-xl select-none">
      {/* Subtle Campus Backdrop + Frosted Navy Glass Layer */}
      <div
        className="pointer-events-none absolute inset-0 bg-cover bg-center bg-no-repeat opacity-20 scale-105"
        style={{ backgroundImage: `url(${bgImage})` }}
      />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#102B50]/90 via-[#102B50]/85 to-[#091A33]/95 backdrop-blur-xl" />

      {/* Brand */}
      <div className="relative z-10 h-[64px] shrink-0 flex items-center justify-between px-4 border-b border-white/10 bg-white/[0.03]">
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-xl bg-white/95 flex items-center justify-center text-[#102B50] shadow-md ring-1 ring-white/40">
            <GraduationCap size={20} />
          </div>

          <div>
            <h1 className="text-sm font-extrabold tracking-wide text-white">
              MAHE
            </h1>
            <p className="text-[10px] text-blue-200/80 font-medium">
              Class Feedback Portal
            </p>
          </div>
        </div>

        <button
          onClick={onClose}
          className="lg:hidden rounded-lg p-1.5 text-blue-200 hover:bg-white/10 hover:text-white transition-colors"
          aria-label="Close sidebar"
        >
          <X size={18} />
        </button>
      </div>

      {/* Navigation */}
      <nav className="relative z-10 flex-1 min-h-0 overflow-y-auto px-3 py-4 space-y-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {navigation.map((group) => (
          <div key={group.label}>
            <p className="px-3 mb-2 text-[9px] font-bold tracking-[1.5px] text-blue-200/50 uppercase">
              {group.label}
            </p>

            <div className="space-y-1">
              {group.items.map((item) => {
                const Icon = item.icon

                return (
                  <NavLink
                    key={item.path}
                    to={item.path}
                    onClick={onClose}
                    className={({ isActive }) =>
                      `group flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-xs transition-all duration-150 ${
                        isActive
                          ? 'bg-white/95 text-[#102B50] font-bold shadow-md ring-1 ring-white/60 backdrop-blur-md'
                          : 'text-blue-100/80 font-medium hover:bg-white/10 hover:text-white border border-transparent hover:border-white/10'
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <Icon
                          size={16}
                          className={
                            isActive
                              ? 'text-[#102B50]'
                              : 'text-blue-200/75 group-hover:text-white transition-colors'
                          }
                        />
                        <span>{item.name}</span>
                      </>
                    )}
                  </NavLink>
                )
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Footer */}
      <div className="relative z-10 shrink-0 p-3 border-t border-white/10 bg-white/[0.02] backdrop-blur-md">
        <button
          onClick={() => {
            onLogout()
            navigate('/login', { replace: true })
          }}
          className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-xs font-medium text-blue-100/90 border border-white/10 bg-white/[0.04] hover:bg-red-500/20 hover:border-red-300/30 hover:text-white transition-all cursor-pointer"
        >
          <LogOut size={15} />
          <span>Sign Out</span>
        </button>

        <p className="mt-2.5 text-center text-[9px] tracking-wide text-blue-200/40">
          MAHE Feedback Management
        </p>
      </div>
    </div>
  )
}