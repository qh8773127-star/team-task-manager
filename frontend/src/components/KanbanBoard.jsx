import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { DndContext, PointerSensor, KeyboardSensor, closestCorners, useDroppable, useSensor, useSensors } from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy, sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import toast from "react-hot-toast";
import { teamApi, taskApi } from "../lib/api";
import TaskDetailDrawer from "./TaskDetailDrawer";
import { normalizeArrayResponse } from "../lib/responseUtils";

const statuses = ["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE"];
const labels = { TODO: "To Do", IN_PROGRESS: "In Progress", IN_REVIEW: "In Review", DONE: "Done" };

const Card = ({ task, onOpen, onMove, moving }) => {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id: task.id });
  return (
    <article ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
      <div {...attributes} {...listeners} className="cursor-grab active:cursor-grabbing">
        <button onClick={() => onOpen(task)} className="w-full text-left">
          <p className="font-semibold text-slate-900">{task.title}</p>
          <div className="mt-3 flex flex-wrap gap-2 text-xs">
            <span className="rounded-full bg-slate-100 px-2 py-1 font-semibold">{task.priority}</span>
            {task.assignee ? <span className="rounded-full bg-blue-50 px-2 py-1 text-blue-700">{task.assignee.name}</span> : <span className="text-slate-400">Unassigned</span>}
            {task.isBlocked && <span title={task.blockedReason || ""} className="rounded-full border-l-4 border-amber-500 bg-amber-100 px-2 py-1 font-semibold text-amber-800">Blocked</span>}
            {task.subtaskProgress?.total > 0 && <span className={`rounded-full px-2 py-1 ${task.subtaskProgress.completed === task.subtaskProgress.total ? "bg-green-100 text-green-700" : "bg-slate-100 text-slate-600"}`}>✓ {task.subtaskProgress.completed}/{task.subtaskProgress.total}</span>}
            {task.dueDate && <span className={`rounded-full px-2 py-1 ${task.status !== "DONE" && task.isOverdue ? "bg-red-100 text-red-700" : "bg-slate-100 text-slate-600"}`}>{task.status === "IN_REVIEW" && task.isOverdue ? "In Review · Overdue" : new Date(task.dueDate).toISOString().slice(0, 10)}</span>}
            {task.commentCount > 0 && <span className="text-slate-500">{task.commentCount} comments</span>}
            {task.linkCount > 0 && <span className="rounded-full bg-indigo-50 px-2 py-1 font-semibold text-indigo-700">🔗 {task.linkCount}</span>}
          </div>
        </button>
      </div>
      <div className="mt-3 flex items-center justify-between">
        <span className="text-xs text-slate-400">Move to</span>
        <select value={task.status} disabled={moving} onChange={(e) => onMove(task, e.target.value)} className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs">
          {statuses.map((status) => <option key={status} value={status}>{labels[status]}</option>)}
        </select>
      </div>
    </article>
  );
};

const Column = ({ status, tasks, onOpen, onMove, movingIds }) => {
  const { setNodeRef } = useDroppable({ id: `column:${status}` });
  return (
    <section ref={setNodeRef} className="min-w-[280px] max-w-[280px] rounded-xl border border-slate-200 bg-slate-100 p-3">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-bold text-slate-800">{labels[status]}</h2>
        <span className="rounded-full bg-white px-2 py-1 text-xs font-semibold text-slate-500">{tasks.length}</span>
      </div>
      <SortableContext items={tasks.map((task) => task.id)} strategy={verticalListSortingStrategy}>
        <div className="min-h-24 space-y-2">
          {tasks.map((task) => (
            <Card key={task.id} task={task} onOpen={onOpen} onMove={onMove} moving={movingIds.has(task.id)} />
          ))}
          {tasks.length === 0 && <div className="flex min-h-24 items-center justify-center rounded-lg border border-dashed border-slate-300 text-xs text-slate-400">Drop tasks here</div>}
        </div>
      </SortableContext>
    </section>
  );
};

const KanbanBoard = ({ teamId, teamMembers = [], onTaskUpdated }) => {
  const [params, setParams] = useSearchParams();
  const [board, setBoard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState(params.get("search") || "");
  const [debouncedSearch, setDebouncedSearch] = useState(search);
  const [movingIds, setMovingIds] = useState(new Set());
  const [openTask, setOpenTask] = useState(null);
  const abortRef = useRef(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  const filters = useMemo(() => ({
    search: debouncedSearch,
    assignee: params.get("assignee") || "",
    priority: params.get("priority") || "",
    due: params.get("due") || "",
    blocked: params.get("blocked") || "",
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
  }), [debouncedSearch, params]);

  const load = async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError("");
    try {
      const clean = Object.fromEntries(Object.entries(filters).filter(([, value]) => value));
      const { data } = await teamApi.board(teamId, clean, controller.signal);
      const columns = data?.columns && typeof data.columns === "object" ? data.columns : {};
      setBoard({
        ...data,
        columns: Object.fromEntries(statuses.map((status) => [
          status,
          normalizeArrayResponse(columns[status]),
        ])),
      });
    } catch (err) {
      if (err.code !== "ERR_CANCELED") setError(err.response?.data?.error || "Failed to load board.");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };

  useEffect(() => {
    if (!teamId) return;
    const timer = window.setTimeout(() => load(), 0);
    return () => {
      window.clearTimeout(timer);
      abortRef.current?.abort();
    };
  }, [teamId, debouncedSearch, params]);

  const setFilter = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next);
  };

  useEffect(() => {
    const next = new URLSearchParams(params);
    if (debouncedSearch) next.set("search", debouncedSearch);
    else next.delete("search");
    setParams(next, { replace: true });
  }, [debouncedSearch]);

  const activeFilterCount = ["assignee", "priority", "due", "blocked"].filter((key) => params.get(key)).length + (debouncedSearch ? 1 : 0);

  const moveTask = async (task, nextStatus, afterTaskId = null, beforeTaskId = null) => {
    if (!board || movingIds.has(task.id) || task.status === nextStatus && !afterTaskId && !beforeTaskId) return;
    if (nextStatus === "DONE" && task.subtaskProgress) {
      const { completed, total } = task.subtaskProgress;
      if (total > 0 && completed < total &&
          !window.confirm(`${completed} of ${total} subtasks are still incomplete. Mark as Done anyway?`)) {
        return;
      }
    }
    setMovingIds((current) => new Set(current).add(task.id));
    const snapshot = board;
    const optimistic = structuredClone(board);
    for (const status of statuses) optimistic.columns[status] = optimistic.columns[status].filter((item) => item.id !== task.id);
    optimistic.columns[nextStatus].push({ ...task, status: nextStatus });
    setBoard(optimistic);
    try {
      const { data } = await taskApi.move(task.id, { status: nextStatus, afterTaskId, beforeTaskId });
      if (data.rebalanced) await load();
      else await load();
    } catch (err) {
      setBoard(snapshot);
      const code = err.response?.data?.code;
      toast.error(code === "STALE_NEIGHBOR" || code === "STALE_ORDER" ? "Board changed during the move. Refreshing." : err.response?.data?.error || "Move failed.");
      await load();
    } finally {
      setMovingIds((current) => {
        const next = new Set(current);
        next.delete(task.id);
        return next;
      });
    }
  };

  const handleDragEnd = ({ active, over }) => {
    if (!over || !board) return;
    const task = statuses.flatMap((status) => board.columns[status]).find((item) => item.id === active.id);
    if (!task) return;
    let targetStatus = over.id?.toString().startsWith("column:")
      ? over.id.toString().replace("column:", "")
      : statuses.find((status) => board.columns[status].some((item) => item.id === over.id));
    if (!targetStatus) return;
    if (Object.keys(params).length > 0 && debouncedSearch === "" && activeFilterCount === 0) return;
    const targetTasks = board.columns[targetStatus].filter((item) => item.id !== task.id);
    if (targetStatus === task.status && over.id !== task.id) {
      const overIndex = targetTasks.findIndex((item) => item.id === over.id);
      if (overIndex < 0) return;
      const after = targetTasks[overIndex - 1] || null;
      const before = targetTasks[overIndex] || null;
      moveTask(task, targetStatus, after?.id || null, before?.id || null);
    } else {
      moveTask(task, targetStatus, targetTasks[targetTasks.length - 1]?.id || null, null);
    }
  };

  const clearFilters = () => {
    setSearch("");
    setParams({});
  };

  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-3">
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search tasks..." className="min-w-48 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        <select value={params.get("assignee") || ""} onChange={(e) => setFilter("assignee", e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
          <option value="">All assignees</option><option value="me">Assigned to me</option><option value="unassigned">Unassigned</option>
          {teamMembers.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
        </select>
        <select value={params.get("priority") || ""} onChange={(e) => setFilter("priority", e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
          <option value="">All priorities</option><option value="LOW">Low</option><option value="MEDIUM">Medium</option><option value="HIGH">High</option>
        </select>
        <select value={params.get("due") || ""} onChange={(e) => setFilter("due", e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
          <option value="">All due dates</option><option value="overdue">Overdue</option><option value="today">Due Today</option><option value="upcoming">Upcoming</option><option value="no_due_date">No Due Date</option>
        </select>
        <button onClick={() => setFilter("blocked", params.get("blocked") === "true" ? "" : "true")} className={`rounded-lg border px-3 py-2 text-sm ${params.get("blocked") === "true" ? "border-amber-400 bg-amber-100 text-amber-900" : "border-slate-300 text-slate-700"}`}>Blocked only</button>
        {activeFilterCount > 0 && <button onClick={clearFilters} className="rounded-lg border px-3 py-2 text-sm text-blue-600">Clear filters <span className="ml-1 rounded-full bg-blue-100 px-1.5">{activeFilterCount}</span></button>}
      </div>
      {error && <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}<button onClick={load} className="ml-3 font-bold underline">Retry</button></div>}
      {loading && !board ? <div className="flex gap-4 overflow-x-auto">{statuses.map((status) => <div key={status} className="h-64 min-w-[280px] animate-pulse rounded-xl bg-slate-200" />)}</div> :
        board ? (
          <DndContext sensors={sensors} collisionDetection={closestCorners} onDragEnd={handleDragEnd}>
            <div className="flex gap-4 overflow-x-auto pb-4">
              {statuses.map((status) => (
                <Column key={status} status={status} tasks={board.columns[status]} onOpen={setOpenTask} onMove={moveTask} movingIds={movingIds} />
              ))}
            </div>
            {board.doneHasMore && <button className="mt-2 text-sm font-semibold text-blue-600">Load more completed</button>}
          </DndContext>
        ) : null}
      {openTask && <TaskDetailDrawer task={openTask} teamId={teamId} onClose={() => setOpenTask(null)} onTaskUpdated={() => { load(); onTaskUpdated?.(); }} />}
    </div>
  );
};

export default KanbanBoard;
