import { useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import Navbar from "../components/Navbar";
import TaskDetailDrawer from "../components/TaskDetailDrawer";
import { taskApi } from "../lib/api";
import { useNotifications } from "../context/NotificationProvider";
import { normalizeArrayResponse } from "../lib/responseUtils";

const priorityClass = {
  HIGH: "bg-red-100 text-red-700",
  MEDIUM: "bg-amber-100 text-amber-700",
  LOW: "bg-slate-100 text-slate-600",
};

const MyTasks = () => {
  const { logout, isLoggingOut } = useNotifications();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [teamId, setTeamId] = useState("");
  const [priority, setPriority] = useState("");
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [includeCompleted, setIncludeCompleted] = useState(false);
  const [pendingIds, setPendingIds] = useState(new Set());
  const [openTask, setOpenTask] = useState(null);
  const abortRef = useRef(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  const load = async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError("");
    try {
      const response = await taskApi.my({
        tz: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
        ...(teamId ? { teamId } : {}),
        ...(priority ? { priority } : {}),
        ...(status ? { status } : {}),
        ...(debouncedSearch ? { search: debouncedSearch } : {}),
        includeCompleted: includeCompleted ? "true" : "false",
        limitPerBucket: 30,
      }, controller.signal);
      const payload = response.data;
      setData({
        ...payload,
        teams: normalizeArrayResponse(payload?.teams),
        buckets: payload?.buckets && typeof payload.buckets === "object" ? payload.buckets : {},
      });
    } catch (err) {
      if (err.code === "ERR_CANCELED") return;
      setError(err.response?.data?.error || "Failed to load your tasks.");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => load(), 0);
    return () => {
      window.clearTimeout(timer);
      abortRef.current?.abort();
    };
  }, [teamId, priority, status, debouncedSearch, includeCompleted]);

  const activeFilters = Boolean(teamId || priority || status || search || includeCompleted);
  const clearFilters = () => {
    setTeamId("");
    setPriority("");
    setStatus("");
    setSearch("");
  };

  const updateStatus = async (task, nextStatus) => {
    if (pendingIds.has(task.id) || task.status === nextStatus) return;
    if (nextStatus === "DONE" && task.subtaskProgress) {
      const { completed, total } = task.subtaskProgress;
      if (total > 0 && completed < total &&
          !window.confirm(`${completed} of ${total} subtasks are still incomplete. Mark as Done anyway?`)) {
        return;
      }
    }
    setPendingIds((current) => new Set(current).add(task.id));
    const snapshot = data;
    try {
      await taskApi.update(task.id, { status: nextStatus });
      await load();
      toast.success("Task status updated");
    } catch (err) {
      setData(snapshot);
      const code = err.response?.status;
      toast.error(code ? `Status update failed (${code}).` : "Status update failed.");
    } finally {
      setPendingIds((current) => {
        const next = new Set(current);
        next.delete(task.id);
        return next;
      });
    }
  };

  const sections = useMemo(() => [
    ["overdue", "Overdue"],
    ["dueToday", "Due Today"],
    ["inReview", "In Review"],
    ["upcoming", "Upcoming"],
    ["noDueDate", "No Due Date"],
    ...(includeCompleted ? [["completed", "Completed"]] : []),
  ], [includeCompleted]);

  const hasAnyTasks = data && Object.values(data.buckets).some((bucket) => bucket.total > 0);

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar onLogout={logout} isLoggingOut={isLoggingOut} />
      <main className="mx-auto max-w-6xl px-4 py-6 md:px-6">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div>
            <p className="text-sm font-semibold text-blue-600">Personal focus</p>
            <h1 className="mt-1 text-2xl font-bold text-slate-900 md:text-3xl">My Tasks</h1>
            {data && <p className="mt-2 text-sm text-slate-500">Today · {data.todayYMD} · {data.timezone}</p>}
          </div>
          {data && (
            <div id="blocked-summary" className="flex flex-wrap gap-2">
              <button onClick={() => document.getElementById("overdue")?.scrollIntoView({ behavior: "smooth" })} className="rounded-full bg-red-50 px-3 py-1.5 text-sm font-semibold text-red-700">Overdue {data.counts.overdue}</button>
              <button onClick={() => document.getElementById("dueToday")?.scrollIntoView({ behavior: "smooth" })} className="rounded-full bg-blue-50 px-3 py-1.5 text-sm font-semibold text-blue-700">Due Today {data.counts.dueToday}</button>
              <button onClick={() => document.getElementById("inReview")?.scrollIntoView({ behavior: "smooth" })} className="rounded-full bg-violet-50 px-3 py-1.5 text-sm font-semibold text-violet-700">In Review {data.counts.inReview}</button>
              <button onClick={() => document.getElementById("upcoming")?.scrollIntoView({ behavior: "smooth" })} className="rounded-full bg-slate-100 px-3 py-1.5 text-sm font-semibold text-slate-700">Upcoming {data.counts.upcoming}</button>
              <button onClick={() => document.getElementById("blocked-summary")?.scrollIntoView({ behavior: "smooth" })} className="rounded-full bg-amber-100 px-3 py-1.5 text-sm font-semibold text-amber-800">Blocked {data.counts.blocked}</button>
            </div>
          )}
        </div>

        <div className="mt-6 grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-5">
          <select value={teamId} onChange={(e) => setTeamId(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
            <option value="">All teams</option>
            {data?.teams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
          </select>
          <select value={priority} onChange={(e) => setPriority(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
            <option value="">All priorities</option>
            <option value="HIGH">High</option><option value="MEDIUM">Medium</option><option value="LOW">Low</option>
          </select>
          <select value={status} onChange={(e) => setStatus(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
            <option value="">All statuses</option>
            <option value="TODO">To Do</option><option value="IN_PROGRESS">In Progress</option><option value="IN_REVIEW">In Review</option><option value="DONE">Done</option>
          </select>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search tasks..." className="rounded-lg border border-slate-300 px-3 py-2 text-sm sm:col-span-2 lg:col-span-1" />
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={includeCompleted} onChange={(e) => setIncludeCompleted(e.target.checked)} />
            Show completed
          </label>
        </div>
        {activeFilters && <button onClick={clearFilters} className="mt-3 text-sm font-semibold text-blue-600">Clear filters</button>}

        {error && <div className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"> <span>{error}</span><button onClick={load} className="ml-3 font-bold underline">Retry</button></div>}
        {loading && !data ? <div className="mt-6 space-y-3">{[1,2,3].map((item) => <div key={item} className="h-20 animate-pulse rounded-xl bg-slate-200" />)}</div> :
          data && (
            <div className="mt-6 space-y-8">
              {!hasAnyTasks && (
                <div className="rounded-xl border border-dashed border-slate-300 bg-white py-12 text-center">
                  <p className="font-semibold text-slate-700">{activeFilters ? "No tasks match your current filters" : "You're all caught up — no assigned tasks yet"}</p>
                  {activeFilters && <button onClick={clearFilters} className="mt-3 text-sm font-semibold text-blue-600">Clear Filters</button>}
                </div>
              )}
              {sections.map(([key, title]) => {
                const bucket = data.buckets[key];
                if (!bucket || bucket.total === 0) return null;
                return (
                  <section id={key} key={key} className="scroll-mt-24">
                    <div className="mb-3 flex items-center justify-between">
                      <h2 className="font-bold text-slate-900">{title} <span className="ml-1 text-sm font-normal text-slate-400">{bucket.total}</span></h2>
                      {bucket.hasMore && <span className="text-xs text-slate-500">Showing {bucket.items.length} of {bucket.total}</span>}
                    </div>
                    <div className="space-y-2">
                      {bucket.items.map((task) => (
                        <article key={task.id} className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 md:flex-row md:items-center md:justify-between">
                          <button onClick={() => setOpenTask(task)} className="min-w-0 flex-1 text-left">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="font-semibold text-slate-900">{task.title}</h3>
                              <span className={`rounded-full px-2 py-1 text-xs font-semibold ${priorityClass[task.priority] || priorityClass.MEDIUM}`}>{task.priority}</span>
                              {task.isOverdue && task.status === "IN_REVIEW" && <span className="rounded-full bg-red-100 px-2 py-1 text-xs font-semibold text-red-700">In Review · Overdue</span>}
                              {task.isOverdue && task.status !== "IN_REVIEW" && <span className="text-xs font-semibold text-red-600">Overdue</span>}
                              {task.isBlocked && <span title={task.blockedReason || ""} className="rounded-full bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-800">Blocked</span>}
                              {task.subtaskProgress?.total > 0 && <span className={`rounded-full px-2 py-1 text-xs ${task.subtaskProgress.completed === task.subtaskProgress.total ? "bg-green-100 text-green-700" : "bg-slate-100 text-slate-600"}`}>✓ {task.subtaskProgress.completed}/{task.subtaskProgress.total}</span>}
                            </div>
                            <div className="mt-2 flex flex-wrap gap-3 text-xs text-slate-500">
                              <span className="rounded-full bg-slate-100 px-2 py-1">{task.team.name}</span>
                              {task.dueDate && <span>Due {new Date(task.dueDate).toISOString().slice(0,10)}</span>}
                              {task.commentCount > 0 && <span>{task.commentCount} comments</span>}
                              {task.linkCount > 0 && <span className="text-indigo-700">🔗 {task.linkCount}</span>}
                            </div>
                          </button>
                          <div className="flex items-center gap-2">
                            {task.status !== "DONE" && <button disabled={pendingIds.has(task.id)} onClick={() => updateStatus(task, "DONE")} className="rounded-lg border border-green-200 px-3 py-2 text-sm font-semibold text-green-700 disabled:opacity-50">{pendingIds.has(task.id) ? "Saving..." : "Mark Done"}</button>}
                            <select
                              value={task.status}
                              disabled={pendingIds.has(task.id)}
                              onChange={(e) => updateStatus(task, e.target.value)}
                              className="rounded-lg border border-slate-300 px-2 py-2 text-sm"
                            >
                              <option value="TODO">To Do</option>
                              <option value="IN_PROGRESS">In Progress</option>
                              <option value="IN_REVIEW">In Review</option>
                              <option value="DONE">Done</option>
                            </select>
                          </div>
                        </article>
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>
          )}
      </main>
      {openTask && <TaskDetailDrawer task={openTask} teamId={openTask.teamId || openTask.team?.id} onClose={() => setOpenTask(null)} onTaskUpdated={load} />}
    </div>
  );
};

export default MyTasks;
