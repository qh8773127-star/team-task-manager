import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { teamApi } from "../lib/api";
import { normalizeArrayResponse } from "../lib/responseUtils";

const TeamAudit = () => {
  const { teamId } = useParams();
  const [items, setItems] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [action, setAction] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = async (nextCursor = null, append = false) => {
    setLoading(true);
    setError("");
    try {
      const { data } = await teamApi.auditLogs(teamId, { action, limit: 30, ...(nextCursor ? { cursor: nextCursor } : {}) });
      setItems((current) => append ? [...current, ...normalizeArrayResponse(data)] : normalizeArrayResponse(data));
      setCursor(data.nextCursor);
      setHasMore(data.hasMore);
    } catch (err) {
      setError(err.response?.data?.error || "Failed to load audit log.");
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    const timer = window.setTimeout(() => load(), 0);
    return () => window.clearTimeout(timer);
  }, [teamId, action]);

  return (
    <main className="min-h-screen bg-slate-50 p-6">
      <div className="mx-auto max-w-4xl">
        <h1 className="text-2xl font-bold text-slate-900">Workspace Audit Log</h1>
        <p className="mt-1 text-sm text-slate-500">Read-only workspace log</p>
        <div className="mt-5 flex flex-wrap gap-2">
          {[["", "All"], ["ROLE_CHANGED", "Roles"], ["MEMBER_REMOVED,MEMBER_LEFT", "Members"], ["INVITE_SENT,INVITE_REVOKED", "Invites"], ["SHARE_LINK_CREATED,SHARE_LINK_REVOKED", "Share Links"], ["OWNERSHIP_TRANSFERRED", "Ownership"]].map(([value, label]) => (
            <button key={value} onClick={() => setAction(value)} className={`rounded-full px-3 py-1.5 text-sm ${action === value ? "bg-blue-600 text-white" : "border bg-white"}`}>{label}</button>
          ))}
        </div>
        {loading && items.length === 0 ? <div className="mt-6 h-24 animate-pulse rounded-xl bg-slate-200" /> : error ? <div className="mt-6 rounded-xl border border-red-200 bg-red-50 p-4 text-red-700">{error}<button onClick={() => load()} className="ml-3 underline">Retry</button></div> :
          <div className="mt-6 space-y-2">
            {items.map((row) => (
              <article key={row.id} className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="font-semibold text-slate-800">{row.action.replaceAll("_", " ")}</p>
                <p className="mt-1 text-sm text-slate-600">{row.actor?.name || "Deleted User"} {row.targetUser?.name ? `→ ${row.targetUser.name}` : ""}</p>
                <time className="mt-2 block text-xs text-slate-400" title={new Date(row.createdAt).toLocaleString()}>{new Date(row.createdAt).toLocaleString()}</time>
              </article>
            ))}
            {hasMore && <button onClick={() => load(cursor, true)} className="w-full rounded-lg border bg-white py-2 text-sm">Load older</button>}
          </div>}
      </div>
    </main>
  );
};

export default TeamAudit;
