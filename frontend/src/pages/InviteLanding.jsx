import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import api from "../lib/axios";
import { inviteApi } from "../lib/api";
import { getAuthMe } from "../lib/authMe";

const InviteLanding = () => {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const token = params.get("token");
  const [preview, setPreview] = useState(null);
  const [auth, setAuth] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const load = async () => {
      try {
        const [previewResult, authResult] = await Promise.allSettled([
          inviteApi.preview(token),
          getAuthMe(),
        ]);
        if (previewResult.status === "fulfilled") setPreview(previewResult.value.data);
        else setError(previewResult.reason?.response?.data?.error || "Invitation could not be loaded.");
        if (authResult.status === "fulfilled") setAuth(authResult.value.data.user);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [token]);

  const loginRedirect = () => {
    navigate("/", { state: { from: { pathname: `/invites/accept`, search: `?token=${encodeURIComponent(token || "")}` } } });
  };
  const registerRedirect = () => {
    navigate("/register", { state: { from: { pathname: "/invites/accept", search: `?token=${encodeURIComponent(token || "")}` } } });
  };

  const resolve = async (action) => {
    if (!preview?.invitationId) {
      setError("The invite link does not identify an invitation.");
      return;
    }
    setBusy(true);
    try {
      await (action === "accept" ? inviteApi.accept(preview.invitationId) : inviteApi.reject(preview.invitationId));
      toast.success(action === "accept" ? "Invitation accepted" : "Invitation rejected");
      navigate("/dashboard");
    } catch (error) {
      if (error.response?.data?.code === "EMAIL_NOT_VERIFIED") {
        toast.error("Verify your email before accepting this invitation.");
        await api.post("/auth/resend-verification").catch(() => null);
        return;
      }
      toast.error(error.response?.data?.error || "Failed to update invitation");
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <div className="min-h-screen flex items-center justify-center">Loading invitation...</div>;
  if (error) return <div className="min-h-screen flex items-center justify-center p-6"><div className="max-w-md text-center"><h1 className="text-xl font-bold text-slate-800">Invitation unavailable</h1><p className="mt-2 text-slate-600">{error}</p></div></div>;

  if (!auth) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border rounded-xl p-6 text-center">
          <h1 className="text-xl font-bold">Join {preview.teamName}</h1>
          <p className="mt-2 text-slate-600">Sign in or create an account with {preview.maskedEmail}.</p>
          <div className="mt-5 flex gap-3">
            <button onClick={loginRedirect} className="flex-1 bg-blue-600 text-white rounded-lg px-4 py-2.5">Sign in</button>
            <button onClick={registerRedirect} className="flex-1 border border-blue-600 text-blue-600 rounded-lg px-4 py-2.5">Register</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-white border rounded-xl p-6">
        <h1 className="text-xl font-bold">Join {preview.teamName}</h1>
        <p className="mt-2 text-slate-600">Invited by {preview.inviterName || "a team member"} as {preview.role.toLowerCase()}.</p>
        <div className="flex gap-3 mt-5">
          <button disabled={busy} onClick={() => resolve("accept")} className="flex-1 bg-green-600 text-white rounded-lg px-4 py-2.5 disabled:opacity-50">Accept</button>
          <button disabled={busy} onClick={() => resolve("reject")} className="flex-1 border rounded-lg px-4 py-2.5 disabled:opacity-50">Reject</button>
        </div>
      </div>
    </div>
  );
};

export default InviteLanding;
