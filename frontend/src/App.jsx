import { Routes, Route, Navigate } from "react-router-dom";
import Login from "./pages/Login";
import Register from "./pages/Register";
import Dashboard from "./pages/Dashboard"
import ProtectedRoute from "./components/ProtectedRoute";
import { Toaster } from 'react-hot-toast';
import { NotificationProvider } from "./context/NotificationProvider";
import InviteLanding from "./pages/InviteLanding";
import PendingInvites from "./pages/PendingInvites";
import ForgotPassword from "./pages/ForgotPassword";
import ResetPassword from "./pages/ResetPassword";
import SecuritySettings from "./pages/SecuritySettings";
import LandingPage from "./pages/LandingPage";
import MyTasks from "./pages/MyTasks";
import PublicShare from "./pages/PublicShare";
import TeamWorkload from "./pages/TeamWorkload";
import TeamMembers from "./pages/TeamMembers";
import TeamAudit from "./pages/TeamAudit";

function App() {
  return (
    <NotificationProvider>
      <Toaster position="top-right" />
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/share/:token" element={<PublicShare />} />
        <Route path="/login" element={<Login />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/security" element={<ProtectedRoute><SecuritySettings /></ProtectedRoute>} />
        <Route path="/register" element={<Register />} />
        <Route path="/invites/accept" element={<InviteLanding />} />
        <Route path="/verify-email" element={<Navigate to="/dashboard" replace />} />
        <Route path="/invites" element={<ProtectedRoute><PendingInvites /></ProtectedRoute>} />
        <Route
          path="/dashboard"
          element={
            <ProtectedRoute>
              <Dashboard/>
            </ProtectedRoute>
          }
        />
        <Route path="/my-tasks" element={<ProtectedRoute><MyTasks /></ProtectedRoute>} />
        <Route path="/teams/:teamId/workload" element={<ProtectedRoute><TeamWorkload /></ProtectedRoute>} />
        <Route path="/teams/:teamId/members" element={<ProtectedRoute><TeamMembers /></ProtectedRoute>} />
        <Route path="/teams/:teamId/audit-log" element={<ProtectedRoute><TeamAudit /></ProtectedRoute>} />
      </Routes>
    </NotificationProvider>
  );
}

export default App;