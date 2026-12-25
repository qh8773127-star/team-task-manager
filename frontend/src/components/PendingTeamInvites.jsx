import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { inviteApi } from "../lib/api";
import { normalizeArrayResponse } from "../lib/responseUtils";

const PendingTeamInvites = ({ teamId }) => {
  const [items, setItems] = useState([]);
  const [status, setStatus] = useState("PENDING");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [resending, setResending] = useState({});

  const load = async () => {
    if (!teamId) return;
    setLoading(true);
    setError("");
    try {
      const { data } = await inviteApi.listTeam(teamId, { status, search, page, limit: 20 });
      setItems(normalizeArrayResponse(data));
      setTotal(data.total);
    } catch (err) {
      setError(err.response?.data?.error || "Failed to load invitations.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => load(), 0);
    return () => window.clearTimeout(timer);
  }, [teamId, status, page]);

  const resend = async (inviteId) => {
    setResending((value) => ({ ...value, [inviteId]: true }));
    try {
      const { data } = await inviteApi.resend(teamId, inviteId);
      toast[data.emailSent ? "success" : "error"](data.message);
      await load();
    } catch (err) {
      toast.error(err.response?.data?.error || "Failed to resend invitation.");
    } finally {
      setResending((value) => ({ ...value, [inviteId]: false }));
    }
  };

  const revoke = async (inviteId) => {
    if (!window.confirm("Revoke this pending invitation?")) return;
    try {
      await inviteApi.revoke(teamId, inviteId);
      toast.success("Invitation revoked.");
      await load();
    } catch (err) {
      toast.error(err.response?.data?.error || "Failed to revoke invitation.");
    }
  };

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-bold text-slate-800">Pending Invites <span className="ml-1 text-sm text-blue-600">{status === "PENDING" ? total : ""}</span></h2>
        <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="border rounded-lg px-3 py-2 text-sm">
          {["PENDING", "ALL", "ACCEPTED", "REJECTED", "REVOKED", "EXPIRED"].map((value) => <option key={value} value={value}>{value}</option>)}
        </select>
      </div>
      <div className="mt-3 flex gap-2">
        <input value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => e.key === "Enter" && load()} placeholder="Search invited email" className="flex-1 border rounded-lg px-3 py-2 text-sm" />
        <button onClick={() => { setPage(1); load(); }} className="border rounded-lg px-3 py-2 text-sm">Search</button>
      </div>
      {loading ? <div className="py-8 text-center text-slate-500">Loading invitations...</div> :
        error ? <div className="py-6 text-center"><p className="text-red-600">{error}</p><button onClick={load} className="mt-2 underline">Retry</button></div> :
        items.length === 0 ? <div className="py-8 text-center text-slate-500">No invitations found.</div> :
        <div className="mt-3 divide-y">
          {items.map((item) => (
            <div key={item.id} className="py-3 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
              <div>
                <p className="font-medium text-slate-800">{item.inviteeEmail}</p>
                <p className="text-sm text-slate-500">{item.role} · by {item.inviter?.name || "Team member"} · {new Date(item.createdAt).toLocaleDateString()}</p>
                <p className="text-xs text-slate-500">{item.isExpired ? "Expired" : `Expires ${new Date(item.expiresAt).toLocaleString()}`}</p>
              </div>
              <div className="flex gap-2">
                {item.canResend && <button disabled={resending[item.id]} onClick={() => resend(item.id)} className="border rounded-lg px-3 py-1.5 text-sm disabled:opacity-50">{resending[item.id] ? "Resending..." : "Resend"}</button>}
                {item.canRevoke && <button onClick={() => revoke(item.id)} className="border border-red-200 text-red-600 rounded-lg px-3 py-1.5 text-sm">Revoke</button>}
              </div>
            </div>
          ))}
        </div>}
      {total > 20 && <div className="mt-3 flex justify-between"><button disabled={page === 1} onClick={() => setPage((value) => value - 1)} className="text-sm disabled:opacity-50">Previous</button><button disabled={page * 20 >= total} onClick={() => setPage((value) => value + 1)} className="text-sm disabled:opacity-50">Next</button></div>}
    </section>
  );
};

export default PendingTeamInvites;
