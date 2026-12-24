import { Routes, Route } from "react-router-dom";
import Login from "./pages/Login";
import Register from "./pages/Register";
import Dashboard from "./pages/Dashboard"
import ProtectedRoute from "./components/ProtectedRoute";
import { Toaster } from 'react-hot-toast';
import { NotificationProvider } from "./context/NotificationProvider";
import InviteLanding from "./pages/InviteLanding";
import VerifyEmail from "./pages/VerifyEmail";
import PendingInvites from "./pages/PendingInvites";

function App() {
  return (
    <NotificationProvider>
      <Toaster position="top-right" />
      <Routes>
        <Route path="/" element={<Login />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/invites/accept" element={<InviteLanding />} />
        <Route path="/verify-email" element={<VerifyEmail />} />
        <Route path="/invites" element={<ProtectedRoute><PendingInvites /></ProtectedRoute>} />
        <Route
          path="/dashboard"
          element={
            <ProtectedRoute>
              <Dashboard/>
            </ProtectedRoute>
          }
        />
      </Routes>
    </NotificationProvider>
  );
}

export default App;