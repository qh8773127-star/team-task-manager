import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { taskApi, teamApi } from "../lib/api";
import { getAuthMe } from "../lib/authMe";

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

  const load = async (nextCursor = null, append = false) => {
    if (!task?.id) return;
    setLoading(true);
    setError("");
    try {
      const { data } = await taskApi.timeline(task.id, { filter, limit: 30, ...(nextCursor ? { cursor: nextCursor } : {}) });
      setItems((current) => append ? [...current, ...data.items] : data.items);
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
