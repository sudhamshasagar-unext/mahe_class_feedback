
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
} from 'react-router-dom'

import { AuthProvider } from './auth/AuthContext'
import ProtectedRoute from './auth/ProtectedRoute'
import AdminLayout from './layouts/AdminLayout'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import ModulePlaceholder from './pages/ModulePlaceholder'
import Sessions from "./pages/Sessions";
import Questions from './pages/Questions'
import Responses from './pages/Responses'
import Analytics from './pages/Analytics'
import CompletedSessions from './pages/CompletedSessions'
import StudentFeedback from './student/StudentFeedback'
import MsalRedirectHandler from './auth/MsalRedirectHandler'
import './App.css'

function AppRoutes() {
  return (
    <Routes>
      {/* Public Routes */}
      <Route
        path="/login"
        element={<Login />}
      />
      <Route
        path="/feedback/:token"
        element={<StudentFeedback />}
      />
      {/* Protected Administrator Routes */}
      <Route element={<ProtectedRoute />}>
        <Route element={<AdminLayout />}>
          <Route
            path="/"
            element={<Navigate to="/dashboard" replace />}
          />
          <Route
            path="/dashboard"
            element={<Dashboard />}
          />
          <Route
            path="/sessions"
            element={<Sessions/>}
          />
          <Route
            path="/completed-sessions"
            element={<CompletedSessions />}
          />
          <Route path="/questions" element={<Questions />} />
          <Route path="/responses" element={<Responses />} />
          <Route
            path="/analytics"
            element={<Analytics />}
          />
          <Route
            path="/reports"
            element={<ModulePlaceholder />}
          />
        </Route>
      </Route>
      {/* Fallback */}
      <Route
        path="*"
        element={<Navigate to="/" replace />}
      />
    </Routes>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <MsalRedirectHandler />
        <AppRoutes />
      </BrowserRouter>
    </AuthProvider>
  )
}
