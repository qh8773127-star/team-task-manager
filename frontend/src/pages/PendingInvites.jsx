import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { inviteApi } from "../lib/api";
import { normalizeArrayResponse } from "../lib/responseUtils";

const PendingInvites = () => {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState({});

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const { data } = await inviteApi.myInvites();
      setItems(normalizeArrayResponse(data));
    } catch (err) {
      setError(err.response?.data?.error || "Failed to load pending invitations.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => load(), 0);
    return () => window.clearTimeout(timer);
  }, []);

  const resolve = async (inviteId, action) => {
    setBusy((value) => ({ ...value, [inviteId]: true }));
    try {
      await (action === "accept" ? inviteApi.accept(inviteId) : inviteApi.reject(inviteId));
      toast.success(action === "accept" ? "Invitation accepted." : "Invitation rejected.");
      await load();
    } catch (err) {
      toast.error(err.response?.data?.error || "Failed to update invitation.");
    } finally {
      setBusy((value) => ({ ...value, [inviteId]: false }));
    }
  };

  return (
    <main className="min-h-screen bg-slate-50 p-6">
      <div className="max-w-3xl mx-auto">
        <h1 className="text-2xl font-bold text-slate-800">Pending Invites</h1>
        {loading ? <div className="mt-6 bg-white border rounded-xl p-8 text-center text-slate-500">Loading pending invites...</div> :
          error ? <div className="mt-6 bg-white border rounded-xl p-8 text-center text-red-600">{error}<button onClick={load} className="block mx-auto mt-2 underline">Retry</button></div> :
          items.length === 0 ? <div className="mt-6 bg-white border rounded-xl p-8 text-center text-slate-500">No pending invitations.</div> :
          <div className="mt-6 space-y-3">
            {items.map((item) => (
              <div key={item.id} className="bg-white border rounded-xl p-4 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                <div>
                  <p className="font-semibold text-slate-800">{item.teamName}</p>
                  <p className="text-sm text-slate-500">Invited as: {item.email} · {item.role} · by {item.inviterName || "a team member"}</p>
                  <p className="text-xs text-slate-500 mt-1">Expires {new Date(item.expiresAt).toLocaleString()}</p>
                </div>
                <div className="flex gap-2">
                  <button disabled={busy[item.id]} onClick={() => resolve(item.id, "accept")} className="bg-green-600 text-white rounded-lg px-3 py-2 text-sm disabled:opacity-50">Accept</button>
                  <button disabled={busy[item.id]} onClick={() => resolve(item.id, "reject")} className="border rounded-lg px-3 py-2 text-sm disabled:opacity-50">Reject</button>
                </div>
              </div>
            ))}
          </div>}
      </div>
    </main>
  );
};

export default PendingInvites;
