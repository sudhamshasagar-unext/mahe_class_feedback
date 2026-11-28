
import { Navigate, Outlet } from 'react-router-dom'
import { useAuth } from './AuthContext'

export default function ProtectedRoute() {
  const { user, loading } = useAuth()

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="text-center">
          <div className="h-9 w-9 border-4 border-slate-200 border-t-[#102B50] rounded-full animate-spin mx-auto" />
          <p className="mt-4 text-xs text-slate-500">
            Verifying administrator access...
          </p>
        </div>
      </div>
    )
  }

  return user
    ? <Outlet />
    : <Navigate to="/login" replace />
}
