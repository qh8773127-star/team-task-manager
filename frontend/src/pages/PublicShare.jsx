import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import axios from "axios";
import { API_BASE_URL } from "../config/env";
import { normalizeArrayResponse } from "../lib/responseUtils";

const PublicShare = () => {
  const { token } = useParams();
  const [data, setData] = useState(null);
  const [status, setStatus] = useState("loading");
  const [errorCode, setErrorCode] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [view, setView] = useState("list");

  const load = async () => {
    setStatus("loading");
    setErrorCode("");
    try {
      const response = await axios.get(`${API_BASE_URL}/public/share/${encodeURIComponent(token)}`, {
        timeout: 20_000,
        params: {
          tz: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
          ...(statusFilter ? { status: statusFilter } : {}),
          ...(search.trim() ? { search: search.trim() } : {}),
        },
      });
      const contentType = String(response.headers?.["content-type"] || "").toLowerCase();
      if (contentType.includes("text/html")) {
        throw new Error("Received HTML instead of JSON.");
      }
      const payload = response.data;
      setData({
        ...payload,
        summary: payload?.summary && typeof payload.summary === "object" ? payload.summary : {},
        tasks: normalizeArrayResponse(payload, ["tasks"]),
      });
      setStatus("ready");
    } catch (error) {
      const code = error.response?.data?.error;
      setErrorCode(code || "NETWORK_ERROR");
      setStatus("error");
    }
  };

  useEffect(() => {
    const previousReferrer = document.querySelector('meta[name="referrer"]')?.getAttribute("content");
    const previousRobots = document.querySelector('meta[name="robots"]')?.getAttribute("content");
    const referrer = document.querySelector('meta[name="referrer"]') || document.createElement("meta");
    referrer.name = "referrer";
    referrer.content = "no-referrer";
    if (!referrer.parentNode) document.head.appendChild(referrer);
    const robots = document.querySelector('meta[name="robots"]') || document.createElement("meta");
    robots.name = "robots";
    robots.content = "noindex, nofollow";
    if (!robots.parentNode) document.head.appendChild(robots);
    const timer = window.setTimeout(() => load(), 0);
    return () => {
      window.clearTimeout(timer);
      if (previousReferrer === null) referrer.remove();
      else referrer.setAttribute("content", previousReferrer);
      if (previousRobots === null) robots.remove();
      else robots.setAttribute("content", previousRobots);
    };
  }, [token]);

  useEffect(() => {
    const timer = window.setTimeout(() => load(), 300);
    return () => window.clearTimeout(timer);
  }, [search, statusFilter]);

  const tasks = useMemo(() => data?.tasks || [], [data]);

  if (status === "loading") return <main className="min-h-screen flex items-center justify-center bg-slate-50"><p className="text-slate-500">Loading shared status...</p></main>;
  if (status === "error") {
    const messages = {
      SHARE_LINK_INVALID: "This share link is invalid or no longer exists.",
      SHARE_LINK_REVOKED: "This share link has been revoked by the team.",
      SHARE_LINK_EXPIRED: "This share link has expired. Ask the team for a fresh link.",
      NETWORK_ERROR: "Could not load this shared view.",
    };
    return (
      <main className="min-h-screen flex items-center justify-center bg-slate-50 p-6">
        <div className="max-w-md text-center">
          <h1 className="text-xl font-bold text-slate-900">Shared status unavailable</h1>
          <p className="mt-3 text-slate-600">{messages[errorCode] || messages.NETWORK_ERROR}</p>
          {errorCode === "NETWORK_ERROR" && <button onClick={load} className="mt-5 rounded-lg bg-blue-600 px-4 py-2.5 font-semibold text-white">Retry</button>}
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4">
          <div>
            <p className="font-bold text-blue-600">TeamTask</p>
            <p className="mt-1 text-sm text-slate-600">{data.teamName} · {data.label}</p>
          </div>
          <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-600">Read-Only View</span>
        </div>
      </header>
      <div className="mx-auto max-w-6xl px-5 py-6">
        <section className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-3 md:grid-cols-7">
          {[["Progress", `${data.summary.completionPercent}%`], ["Total", data.summary.total], ["To Do", data.summary.todo], ["In Progress", data.summary.inProgress], ["In Review", data.summary.inReview], ["Done", data.summary.done], ["Overdue", data.summary.overdue]].map(([label, value]) => (
            <div key={label} className="text-center"><p className="text-xs text-slate-500">{label}</p><p className={`mt-1 text-lg font-bold ${label === "Overdue" && value > 0 ? "text-red-600" : "text-slate-900"}`}>{value}</p></div>
          ))}
        </section>
        <div className="mt-5 h-2 overflow-hidden rounded-full bg-slate-200"><div className="h-full bg-blue-600" style={{ width: `${data.summary.completionPercent}%` }} /></div>
        <div className="mt-5 flex flex-col gap-3 sm:flex-row">
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search tasks..." className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          <div className="flex flex-wrap gap-2">
            {[["", "All"], ["TODO", "To Do"], ["IN_PROGRESS", "In Progress"], ["IN_REVIEW", "In Review"], ["DONE", "Done"]].map(([value, label]) => (
              <button key={value} onClick={() => setStatusFilter(value)} className={`rounded-lg px-3 py-2 text-sm ${statusFilter === value ? "bg-blue-600 text-white" : "border border-slate-300 bg-white"}`}>{label}</button>
            ))}
          </div>
          <div className="flex rounded-lg border border-slate-200 bg-white p-1">
            <button onClick={() => setView("list")} className={`rounded px-3 text-sm ${view === "list" ? "bg-slate-800 text-white" : ""}`}>List</button>
            <button onClick={() => setView("board")} className={`rounded px-3 text-sm ${view === "board" ? "bg-slate-800 text-white" : ""}`}>Board</button>
          </div>
        </div>
        {tasks.length === 0 ? (
          <div className="mt-8 rounded-xl border border-dashed border-slate-300 bg-white py-12 text-center text-slate-500">No tasks to show.</div>
        ) : view === "board" ? (
          <div className="mt-6 grid gap-4 md:grid-cols-2">
            {["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE"].map((column) => (
              <section key={column} className="rounded-xl border border-slate-200 bg-slate-100 p-3">
                <h2 className="mb-3 font-bold">{column.replace("_", " ")}</h2>
                {tasks.filter((task) => task.status === column).map((task) => (
                  <article key={task.id} className="mb-2 rounded-lg border border-slate-200 bg-white p-3"><p className="font-semibold">{task.title}</p></article>
                ))}
              </section>
            ))}
          </div>
        ) : (
          <div className="mt-6 space-y-2">
            {tasks.map((task) => (
              <article key={task.id} className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="flex-1 font-semibold">{task.title}</h2>
                  <span className="rounded-full bg-slate-100 px-2 py-1 text-xs">{task.status}</span>
                  <span className="rounded-full bg-slate-100 px-2 py-1 text-xs">{task.priority}</span>
                  {task.isBlocked && <span className="rounded-full bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-800">Blocked</span>}
                </div>
                <div className="mt-2 flex flex-wrap gap-3 text-xs text-slate-500">
                  {task.dueDate && <span className={task.isOverdue ? "font-semibold text-red-600" : ""}>Due {new Date(task.dueDate).toISOString().slice(0,10)}</span>}
                  {task.subtaskProgress && <span>✓ {task.subtaskProgress.completed}/{task.subtaskProgress.total}</span>}
                  {task.assigneeFirstName && <span>{task.assigneeFirstName}</span>}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
      <footer className="border-t border-slate-200 bg-white px-5 py-6 text-center text-sm text-slate-500">
        <a href="/" rel="noreferrer noopener" className="font-semibold text-blue-600">Create your own workspace</a>
      </footer>
    </main>
  );
};

export default PublicShare;
