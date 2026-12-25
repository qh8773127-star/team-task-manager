import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { taskApi, teamApi } from "../lib/api";
import { getAuthMe } from "../lib/authMe";
import { normalizeArrayResponse } from "../lib/responseUtils";

const activityText = (item) => {
  const actor = item.actor?.name || "Deleted User";
  const metadata = item.metadata || {};
  switch (item.action) {
    case "TASK_CREATED": return `${actor} created this task`;
    case "STATUS_CHANGED": return `${actor} changed status from ${metadata.from || "None"} → ${metadata.to || "None"}`;
    case "ASSIGNEE_CHANGED":
      return metadata.toName ? `${actor} assigned this task to ${metadata.toName}` : `${actor} unassigned this task`;
    case "PRIORITY_CHANGED": return `${actor} changed priority from ${metadata.from || "None"} → ${metadata.to || "None"}`;
    case "DUE_DATE_CHANGED":
      return metadata.to ? `${actor} changed due date from ${metadata.from || "None"} → ${metadata.to}` : `${actor} removed due date`;
    case "TITLE_CHANGED": return `${actor} renamed this task`;
    case "DESCRIPTION_UPDATED": return `${actor} updated description`;
    case "TASK_BLOCKED": return `${actor} blocked this task${metadata.reason ? `: "${metadata.reason}"` : ""}`;
    case "TASK_UNBLOCKED": return `${actor} unblocked this task${metadata.clearedBy === "task_completed" ? " automatically when marked Done" : ""}`;
    case "SUBTASK_ADDED": return `${actor} added subtask "${metadata.title || "Untitled"}"`;
    case "SUBTASK_COMPLETED": return `${actor} completed subtask "${metadata.title || "Untitled"}"`;
    case "SUBTASK_REOPENED": return `${actor} reopened subtask "${metadata.title || "Untitled"}"`;
    case "SUBTASK_REMOVED": return `${actor} removed subtask "${metadata.title || "Untitled"}"`;
    case "LINK_ADDED": return `${actor} added link "${metadata.label || "Deliverable"}" (${metadata.hostname || "link"})`;
    case "LINK_REMOVED": return `${actor} removed link "${metadata.label || "Deliverable"}" (${metadata.hostname || "link"})`;
    default: return `${actor} updated this task`;
  }
};

const TaskDetailDrawer = ({ task, teamId, onClose, onTaskUpdated }) => {
  const [items, setItems] = useState([]);
  const [filter, setFilter] = useState("all");
  const [cursor, setCursor] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [body, setBody] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [editBody, setEditBody] = useState("");
  const [currentUser, setCurrentUser] = useState(null);
  const [canModerate, setCanModerate] = useState(false);
  const [subtasks, setSubtasks] = useState([]);
  const [subtaskProgress, setSubtaskProgress] = useState({ completed: 0, total: 0 });
  const [subtaskTitle, setSubtaskTitle] = useState("");
  const [blockReason, setBlockReason] = useState(task?.blockedReason || "");
  const [showBlockForm, setShowBlockForm] = useState(false);
  const [subtaskBusy, setSubtaskBusy] = useState(new Set());
  const [links, setLinks] = useState([]);
  const [linkLabel, setLinkLabel] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [linkError, setLinkError] = useState("");

  const load = async (nextCursor = null, append = false) => {
    if (!task?.id) return;
    setLoading(true);
    setError("");
    try {
      const { data } = await taskApi.timeline(task.id, { filter, limit: 30, ...(nextCursor ? { cursor: nextCursor } : {}) });
      setItems((current) => append
        ? [...current, ...normalizeArrayResponse(data)]
        : normalizeArrayResponse(data));
      setCursor(data.nextCursor);
      setHasMore(data.hasMore);
    } catch (err) {
      setError(err.response?.data?.error || "Failed to load timeline.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!task) return;
    const timer = window.setTimeout(() => load(), 0);
    taskApi.subtasks(task.id).then(({ data }) => {
      setSubtasks(normalizeArrayResponse(data));
      setSubtaskProgress(data.progress);
    }).catch(() => null);
    taskApi.links(task.id).then(({ data }) => setLinks(data.items)).catch(() => null);
    Promise.all([getAuthMe(), teamApi.getTeamMembers(teamId)])
      .then(([auth, members]) => {
        setCurrentUser(auth.data.user);
        const member = members.data.find((item) => item.id === auth.data.user.id);
        setCanModerate(member?.role === "OWNER" || member?.role === "ADMIN");
      })
      .catch(() => null);
    return () => window.clearTimeout(timer);
  }, [task?.id, filter]);

  const submitComment = async () => {
    if (!body.trim() || submitting) return;
    setSubmitting(true);
    try {
      await taskApi.createComment(task.id, { body });
      setBody("");
      await load();
      onTaskUpdated?.();
      toast.success("Comment added");
    } catch (err) {
      toast.error(err.response?.data?.error || "Failed to add comment");
    } finally {
      setSubmitting(false);
    }
  };

  const saveEdit = async (commentId) => {
    if (!editBody.trim()) return toast.error("Comment cannot be empty");
    try {
      await taskApi.updateComment(task.id, commentId, editBody);
      setEditingId(null);
      await load();
      onTaskUpdated?.();
      toast.success("Comment updated");
    } catch (err) {
      toast.error(err.response?.data?.error || "Failed to update comment");
    }
  };

  const deleteComment = async (commentId) => {
    if (!window.confirm("Delete this comment?")) return;
    try {
      await taskApi.deleteComment(task.id, commentId);
      await load();
      onTaskUpdated?.();
      toast.success("Comment deleted");
    } catch (err) {
      toast.error(err.response?.data?.error || "Failed to delete comment");
    }
  };

  const refreshSubtasks = async () => {
    try {
      const { data } = await taskApi.subtasks(task.id);
      setSubtasks(data.items);
      setSubtaskProgress(data.progress);
      onTaskUpdated?.();
    } catch (err) {
      toast.error(err.response?.data?.error || "Failed to refresh checklist.");
    }
  };

  const setBlocked = async (isBlocked) => {
    if (isBlocked && (blockReason.trim().length < 3 || blockReason.trim().length > 500)) {
      toast.error("Blocked reason must be 3 to 500 characters.");
      return;
    }
    try {
      await taskApi.block(task.id, isBlocked ? { isBlocked: true, reason: blockReason } : { isBlocked: false });
      setShowBlockForm(false);
      await load();
      onTaskUpdated?.();
      toast.success(isBlocked ? "Task blocked" : "Task unblocked");
    } catch (err) {
      toast.error(err.response?.data?.error || "Failed to update blocked status.");
    }
  };

  const addSubtask = async () => {
    if (!subtaskTitle.trim()) return;
    try {
      await taskApi.createSubtask(task.id, { title: subtaskTitle });
      setSubtaskTitle("");
      await refreshSubtasks();
      await load();
    } catch (err) {
      toast.error(err.response?.data?.error || "Failed to add subtask.");
    }
  };

  const toggleSubtask = async (subtask) => {
    if (subtaskBusy.has(subtask.id)) return;
    setSubtaskBusy((current) => new Set(current).add(subtask.id));
    const snapshot = subtasks;
    setSubtasks((items) => items.map((item) => item.id === subtask.id
      ? { ...item, isCompleted: !item.isCompleted }
      : item));
    try {
      await taskApi.updateSubtask(task.id, subtask.id, { isCompleted: !subtask.isCompleted });
      await refreshSubtasks();
      await load();
    } catch (err) {
      setSubtasks(snapshot);
      toast.error(err.response?.data?.error || "Failed to update subtask.");
    } finally {
      setSubtaskBusy((current) => {
        const next = new Set(current);
        next.delete(subtask.id);
        return next;
      });
    }
  };

  const deleteSubtask = async (subtask) => {
    try {
      await taskApi.deleteSubtask(task.id, subtask.id);
      await refreshSubtasks();
      await load();
    } catch (err) {
      toast.error(err.response?.data?.error || "Failed to remove subtask.");
    }
  };

  const moveSubtask = async (subtask, direction) => {
    const index = subtasks.findIndex((item) => item.id === subtask.id);
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= subtasks.length) return;
    const target = subtasks[targetIndex];
    const after = direction < 0 ? subtasks[targetIndex - 1] || null : target;
    const before = direction < 0 ? target : subtasks[targetIndex + 1] || null;
    try {
      await taskApi.moveSubtask(task.id, subtask.id, {
        afterSubtaskId: after?.id || null,
        beforeSubtaskId: before?.id || null,
      });
      await refreshSubtasks();
    } catch (err) {
      toast.error(err.response?.data?.error || "Failed to reorder subtask.");
    }
  };

  const isSafeHttpUrl = (value) => {
    try {
      const url = new URL(value);
      return url.protocol === "http:" || url.protocol === "https:";
    } catch {
      return false;
    }
  };

  const addLink = async () => {
    setLinkError("");
    if (!linkLabel.trim() || !isSafeHttpUrl(linkUrl)) {
      setLinkError("Enter a label and a valid HTTP/HTTPS URL.");
      return;
    }
    try {
      await taskApi.createLink(task.id, { label: linkLabel, url: linkUrl });
      setLinkLabel("");
      setLinkUrl("");
      const { data } = await taskApi.links(task.id);
      setLinks(normalizeArrayResponse(data));
      await load();
      onTaskUpdated?.();
    } catch (err) {
      setLinkError(err.response?.data?.error || "Failed to add link.");
    }
  };

  const removeLink = async (link) => {
    if (!window.confirm(`Remove "${link.label}"?`)) return;
    try {
      await taskApi.deleteLink(task.id, link.id);
      setLinks((items) => items.filter((item) => item.id !== link.id));
      await load();
      onTaskUpdated?.();
    } catch (err) {
      toast.error(err.response?.data?.error || "Failed to remove link.");
    }
  };

  if (!task) return null;
  return (
    <div className="fixed inset-0 z-[60] flex justify-end bg-slate-950/30" role="dialog" aria-modal="true">
      <button aria-label="Close" className="absolute inset-0" onClick={onClose} />
      <aside className="relative h-full w-full max-w-xl overflow-y-auto bg-white shadow-xl">
        <div className="sticky top-0 z-10 border-b bg-white px-5 py-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-blue-600">Task</p>
              <h2 className="mt-1 text-xl font-bold text-slate-900">{task.title}</h2>
            </div>
            <button onClick={onClose} className="rounded-lg border px-3 py-2 text-sm">Close</button>
          </div>
          <div className="mt-4 flex gap-2">
            {["all", "comments", "activity"].map((value) => (
              <button key={value} onClick={() => setFilter(value)} className={`rounded-lg px-3 py-2 text-sm ${filter === value ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-700"}`}>
                {value[0].toUpperCase() + value.slice(1)}
              </button>
            ))}
          </div>
        </div>

        {task.isBlocked && (
          <div className="mx-5 mt-4 rounded-xl border border-amber-300 bg-amber-50 p-4">
            <p className="font-semibold text-amber-900">Blocked</p>
            <p className="mt-1 whitespace-pre-wrap break-words text-sm text-amber-900">{task.blockedReason}</p>
            <button onClick={() => setBlocked(false)} className="mt-3 rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm font-semibold text-amber-900">Unblock Task</button>
            <button onClick={() => setShowBlockForm(true)} className="ml-2 mt-3 rounded-lg px-3 py-2 text-sm font-semibold text-amber-800">Edit Reason</button>
          </div>
        )}
        {!task.isBlocked && task.status !== "DONE" && (
          showBlockForm ? (
            <div className="mx-5 mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4">
              <textarea value={blockReason} onChange={(e) => setBlockReason(e.target.value)} maxLength={500} rows={3} placeholder="Why is this task blocked?" className="w-full rounded-lg border border-amber-200 px-3 py-2 text-sm" />
              <div className="mt-2 flex items-center justify-between">
                <span className="text-xs text-amber-700">{blockReason.length}/500</span>
                <div className="flex gap-2">
                  <button onClick={() => setShowBlockForm(false)} className="rounded border px-3 py-1.5 text-sm">Cancel</button>
                  <button onClick={() => setBlocked(true)} className="rounded bg-amber-600 px-3 py-1.5 text-sm font-semibold text-white">Block Task</button>
                </div>
              </div>
            </div>
          ) : (
            <button onClick={() => setShowBlockForm(true)} className="mx-5 mt-4 rounded-lg border border-amber-300 px-3 py-2 text-sm font-semibold text-amber-800">Mark as Blocked</button>
          )
        )}

        <div className="mx-5 mt-5 rounded-xl border border-slate-200 p-4">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-slate-900">Checklist</h3>
            <span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-600">{subtaskProgress.completed}/{subtaskProgress.total}</span>
          </div>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-blue-600" style={{ width: `${subtaskProgress.total ? (subtaskProgress.completed / subtaskProgress.total) * 100 : 0}%` }} />
          </div>
          <div className="mt-4 space-y-2">
            {subtasks.map((subtask) => (
              <div key={subtask.id} className="flex items-center gap-2 rounded-lg border border-slate-100 px-3 py-2">
                <input type="checkbox" checked={subtask.isCompleted} disabled={subtaskBusy.has(subtask.id)} onChange={() => toggleSubtask(subtask)} />
                <span className={`flex-1 whitespace-pre-wrap break-words text-sm ${subtask.isCompleted ? "text-slate-400 line-through" : "text-slate-700"}`}>{subtask.title}</span>
                <button onClick={() => moveSubtask(subtask, -1)} className="text-xs text-slate-500" aria-label="Move subtask up">↑</button>
                <button onClick={() => moveSubtask(subtask, 1)} className="text-xs text-slate-500" aria-label="Move subtask down">↓</button>
                <button onClick={() => deleteSubtask(subtask)} className="text-xs text-red-600">Remove</button>
              </div>
            ))}
          </div>
          <div className="mt-3 flex gap-2">
            <input value={subtaskTitle} onChange={(e) => setSubtaskTitle(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") addSubtask(); }} maxLength={200} placeholder="Add a subtask..." className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <button onClick={addSubtask} disabled={subtaskProgress.total >= 50} className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">Add</button>
          </div>
          {subtaskProgress.total >= 50 && <p className="mt-2 text-xs text-red-600">50/50 subtask limit reached.</p>}
        </div>

        <div className="mx-5 mt-5 rounded-xl border border-slate-200 p-4">
          <h3 className="font-bold text-slate-900">Deliverables & Proof Links</h3>
          <div className="mt-3 space-y-2">
            {links.map((link) => (
              <div key={link.id} className="flex items-center gap-3 rounded-lg border border-slate-100 px-3 py-2">
                {isSafeHttpUrl(link.url) ? (
                  <a href={link.url} target="_blank" rel="noopener noreferrer" className="flex-1 text-sm font-semibold text-blue-700">{link.label} <span className="block text-xs font-normal text-slate-400">{link.hostname}</span></a>
                ) : <span className="flex-1 text-sm text-slate-500">{link.label}</span>}
                {(link.createdBy?.id === currentUser?.id || canModerate) && <button onClick={() => removeLink(link)} className="text-xs text-red-600">Remove</button>}
              </div>
            ))}
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_1.5fr_auto]">
            <input value={linkLabel} onChange={(e) => setLinkLabel(e.target.value)} maxLength={100} placeholder="Label" className="rounded-lg border px-3 py-2 text-sm" />
            <input value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} placeholder="https://..." className="rounded-lg border px-3 py-2 text-sm" />
            <button onClick={addLink} className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white">Add Link</button>
          </div>
          {linkError && <p className="mt-2 text-xs text-red-600">{linkError}</p>}
        </div>

        <div className="px-5 py-5">
          {loading && items.length === 0 ? <div className="py-10 text-center text-slate-500">Loading timeline...</div> :
            error ? <div className="py-8 text-center"><p className="text-red-600">{error}</p><button onClick={() => load()} className="mt-2 underline">Retry</button></div> :
            items.length === 0 ? <div className="py-10 text-center text-slate-500">No comments yet. Start the discussion here.</div> :
            <div className="space-y-4">
              {items.map((item) => item.type === "activity" ? (
                <div key={`activity-${item.id}`} className="flex gap-3 rounded-lg bg-slate-50 px-3 py-3 text-sm text-slate-600">
                  <span className="mt-0.5 h-2 w-2 flex-none rounded-full bg-blue-500" />
                  <p>{activityText(item)}</p>
                </div>
              ) : (
                <article key={`comment-${item.id}`} className="rounded-xl border border-slate-200 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold text-slate-800">{item.author?.name || "Deleted User"}</p>
                      <p className="text-xs text-slate-400" title={new Date(item.createdAt).toLocaleString()}>{new Date(item.createdAt).toLocaleString()}</p>
                    </div>
                    {(item.author?.id === currentUser?.id || canModerate) && (
                      <div className="flex gap-2 text-xs">
                        {item.author?.id === currentUser?.id && <button onClick={() => { setEditingId(item.id); setEditBody(item.body); }} className="text-blue-600">Edit</button>}
                        <button onClick={() => deleteComment(item.id)} className="text-red-600">Delete</button>
                      </div>
                    )}
                  </div>
                  {editingId === item.id ? (
                    <div className="mt-3">
                      <textarea value={editBody} onChange={(e) => setEditBody(e.target.value)} maxLength={2000} className="w-full resize-y rounded-lg border px-3 py-2" />
                      <div className="mt-2 flex gap-2">
                        <button onClick={() => saveEdit(item.id)} className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white">Save</button>
                        <button onClick={() => setEditingId(null)} className="rounded border px-3 py-1.5 text-sm">Cancel</button>
                      </div>
                    </div>
                  ) : <p className="mt-3 whitespace-pre-wrap break-words text-sm text-slate-700">{item.body}{item.editedAt ? " (edited)" : ""}</p>}
                </article>
              ))}
            </div>}
          {hasMore && <button disabled={loading} onClick={() => load(cursor, true)} className="mt-5 w-full rounded-lg border py-2 text-sm">Load older</button>}
        </div>

        <div className="sticky bottom-0 border-t bg-white px-5 py-4">
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === "Enter") submitComment();
            }}
            maxLength={2000}
            rows={3}
            placeholder="Write a comment..."
            className="w-full resize-none rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <div className="mt-2 flex items-center justify-between">
            <span className={`text-xs ${body.length > 1800 ? "text-red-600" : "text-slate-400"}`}>{body.length}/2000</span>
            <button disabled={!body.trim() || submitting} onClick={submitComment} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
              {submitting ? "Posting..." : "Post comment"}
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
};

export default TaskDetailDrawer;
