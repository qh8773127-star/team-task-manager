import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { teamApi } from "../lib/api";
import Navbar from "../components/Navbar";
import { useNotifications } from "../context/NotificationProvider";
import { normalizeArrayResponse } from "../lib/responseUtils";

const TeamWorkload = () => {
  const { teamId } = useParams();
  const navigate = useNavigate();
  const { logout, isLoggingOut } = useNotifications();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const response = await teamApi.workload(teamId, {
        tz: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      });
      const payload = response.data;
      setData({
        ...payload,
        members: normalizeArrayResponse(payload?.members),
        unassigned: payload?.unassigned && typeof payload.unassigned === "object" ? payload.unassigned : {},
        formerMembers: payload?.formerMembers && typeof payload.formerMembers === "object" ? payload.formerMembers : {},
        summary: payload?.summary && typeof payload.summary === "object" ? payload.summary : {},
      });
    } catch (err) {
      setError(err.response?.data?.error || "Failed to load team workload.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => load(), 0);
    return () => window.clearTimeout(timer);
  }, [teamId]);

  const openBoard = (assignee) => navigate(`/dashboard?teamId=${encodeURIComponent(teamId)}&assignee=${encodeURIComponent(assignee)}`);

  if (loading && !data) return (
    <div className="min-h-screen bg-slate-50">
      <Navbar onLogout={logout} isLoggingOut={isLoggingOut} />
      <main className="mx-auto max-w-6xl p-6"><div className="h-24 animate-pulse rounded-xl bg-slate-200" /></main>
    </div>
  );

  if (error) return (
    <div className="min-h-screen bg-slate-50">
      <Navbar onLogout={logout} isLoggingOut={isLoggingOut} />
      <main className="mx-auto max-w-6xl p-6"><div className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-700">{error}<button onClick={load} className="ml-3 font-bold underline">Retry</button></div></main>
    </div>
  );

  const maxOpen = Math.max(0, ...data.members.map((member) => member.openTotal), data.unassigned.openTotal);

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar onLogout={logout} isLoggingOut={isLoggingOut} />
      <main className="mx-auto max-w-6xl px-4 py-6 md:px-6">
        <h1 className="text-2xl font-bold text-slate-900">Team Workload</h1>
        <p className="mt-1 text-sm text-slate-500">{data.todayYMD} · {data.timezone}</p>
        <section className="mt-5 grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-3 md:grid-cols-6">
          {[["Open", data.summary.openTotal], ["Overdue", data.summary.overdue], ["In Review", data.summary.inReview], ["Blocked", data.summary.blocked], ["Unassigned", data.unassigned.openTotal], ["Completed (7d)", data.summary.completedLast7d]].map(([label, value]) => (
            <div key={label} className="text-center"><p className="text-xs text-slate-500">{label}</p><p className={`mt-1 text-lg font-bold ${label === "Overdue" && value > 0 ? "text-red-600" : "text-slate-900"}`}>{value}</p></div>
          ))}
        </section>

        {data.teamTotalTasks === 0 ? (
          <div className="mt-6 rounded-xl border border-dashed border-slate-300 bg-white py-12 text-center text-slate-500">No tasks yet — create tasks to see team workload</div>
        ) : (
          <div className="mt-6 space-y-2">
            {data.members.map((member) => (
              <button key={member.userId} onClick={() => openBoard(member.userId)} className="flex w-full flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 text-left md:flex-row md:items-center">
                <div className="flex w-full items-center gap-3 md:w-64">
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-100 font-bold text-blue-700">{member.name.charAt(0).toUpperCase()}</span>
                  <div><p className="font-semibold text-slate-900">{member.name}</p><p className="text-xs text-slate-500">{member.role}</p></div>
                </div>
                <div className="flex-1">
                  <div className="flex justify-between text-xs text-slate-500"><span>Open {member.openTotal}</span><span>{member.overdue} overdue</span></div>
                  <div className="mt-2 h-2 rounded-full bg-slate-100"><div className="h-full rounded-full bg-blue-600" style={{ width: `${maxOpen ? (member.openTotal / maxOpen) * 100 : 0}%` }} /></div>
                </div>
                <div className="flex flex-wrap gap-2 text-xs">
                  <span className="rounded-full bg-violet-100 px-2 py-1 text-violet-700">In Review {member.inReview}</span>
                  <span className="rounded-full bg-amber-100 px-2 py-1 text-amber-800">Blocked {member.blocked}</span>
                  <span className="rounded-full bg-green-100 px-2 py-1 text-green-700">Completed 7d {member.completedLast7d}</span>
                </div>
              </button>
            ))}
            <button onClick={() => openBoard("unassigned")} className="w-full rounded-xl border border-slate-200 bg-white p-4 text-left">
              <p className="font-semibold text-slate-900">Unassigned</p>
              <p className="mt-1 text-sm text-slate-500">Open {data.unassigned.openTotal} · Overdue {data.unassigned.overdue} · Blocked {data.unassigned.blocked}</p>
            </button>
          </div>
        )}

        {(data.formerMembers.openTotal > 0 || data.formerMembers.completedLast7d > 0) && (
          <section className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4">
            <h2 className="font-bold text-amber-900">Former Members</h2>
            <p className="mt-1 text-sm text-amber-800">Open {data.formerMembers.openTotal} · Overdue {data.formerMembers.overdue} · Completed 7d {data.formerMembers.completedLast7d}. Reassign open tasks to active team members.</p>
          </section>
        )}
      </main>
    </div>
  );
};

export default TeamWorkload;
