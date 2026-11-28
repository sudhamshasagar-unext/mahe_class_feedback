import { useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import Sidebar from '../components/Sidebar'
import Header from '../components/Header'
import { useAuth } from '../auth/AuthContext'

export default function AdminLayout() {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const { logout } = useAuth()
  const location = useLocation()

  const closeSidebar = () => setSidebarOpen(false)

  return (
    <div className="h-screen w-full overflow-hidden flex bg-[#F5F7FA]">

      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-[260px] flex-none h-full">
        <div className="w-full h-full overflow-y-auto">
          <Sidebar onLogout={logout} />
        </div>
      </aside>

      {/* Mobile Overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/50 lg:hidden"
          onClick={closeSidebar}
        />
      )}

      {/* Mobile Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-[270px] h-full overflow-y-auto transition-transform duration-300 lg:hidden ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <Sidebar
          onClose={closeSidebar}
          onLogout={logout}
        />
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 h-full flex flex-col overflow-hidden">

        <Header
          pathname={location.pathname}
          onMenuClick={() => setSidebarOpen(true)}
        />

        <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
          <Outlet />
        </div>

      </main>

    </div>
  )
}