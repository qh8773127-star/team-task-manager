import { useEffect, useState } from "react";
import api from "../lib/axios";
import toast from "react-hot-toast";

const SecuritySettings = () => {
  const [sessions, setSessions] = useState([]);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const load = async () => {
    try {
      const { data } = await api.get("/auth/sessions");
      setSessions(data.sessions);
    } catch (error) {
      toast.error(error.response?.data?.error || "Could not load sessions.");
    }
  };
  useEffect(() => {
    const timer = window.setTimeout(() => load(), 0);
    return () => window.clearTimeout(timer);
  }, []);

  const changePassword = async (event) => {
    event.preventDefault();
    setLoading(true);
    try {
      await api.post("/auth/change-password", { currentPassword, newPassword });
      toast.success("Password changed.");
      setCurrentPassword("");
      setNewPassword("");
      await load();
    } catch (error) {
      toast.error(error.response?.data?.error || "Could not change password.");
    } finally {
      setLoading(false);
    }
  };

  const revoke = async (id) => {
    try {
      await api.delete(`/auth/sessions/${id}`);
      await load();
      toast.success("Session revoked.");
    } catch (error) {
      toast.error(error.response?.data?.error || "Could not revoke session.");
    }
  };

  const logoutAll = async () => {
    try {
      await api.post("/auth/logout-all");
      window.location.assign("/login");
    } catch (error) {
      toast.error(error.response?.data?.error || "Could not sign out all devices.");
    }
  };

  return (
    <main className="min-h-screen bg-slate-50 p-6">
      <div className="max-w-3xl mx-auto space-y-6">
        <h1 className="text-2xl font-bold">Account Security</h1>
        <form onSubmit={changePassword} className="bg-white border rounded-xl p-5 space-y-3">
          <h2 className="font-semibold">Change password</h2>
          <input type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} required placeholder="Current password" className="w-full border rounded-lg px-3 py-2" />
          <input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} minLength={10} maxLength={128} required placeholder="New password" className="w-full border rounded-lg px-3 py-2" />
          <button disabled={loading} className="bg-blue-600 text-white rounded-lg px-4 py-2 disabled:opacity-50">{loading ? "Changing..." : "Change password"}</button>
        </form>
        <section className="bg-white border rounded-xl p-5">
          <h2 className="font-semibold mb-3">Active devices</h2>
          {sessions.map((session) => (
            <div key={session.id} className="flex justify-between items-center border-t py-3">
              <div><p className="text-sm font-medium">{session.deviceLabel}</p><p className="text-xs text-slate-500">{session.maskedIp || "IP unavailable"} {session.isCurrent ? "· Current" : ""}</p></div>
              {!session.isCurrent && <button onClick={() => revoke(session.id)} className="text-sm text-red-600">Revoke</button>}
            </div>
          ))}
          <button onClick={logoutAll} className="mt-3 text-sm text-red-600 border border-red-200 rounded-lg px-3 py-2">Sign out of all devices</button>
        </section>
      </div>
    </main>
  );
};

export default SecuritySettings;
