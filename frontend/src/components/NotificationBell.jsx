import { useState } from "react";
import toast from "react-hot-toast";
import { inviteApi } from "../lib/api";
import { useNotifications } from "../context/NotificationProvider";
import { useNavigate } from "react-router-dom";

const NotificationBell = ({ onTeamAccepted }) => {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState({});
  const { notifications, unreadCount, markRead, markAllRead, loadMore } = useNotifications();

  const resolveInvite = async (notification, action) => {
    if (!notification.invitationId) return;
    setPending((value) => ({ ...value, [notification.invitationId]: true }));
    try {
      await (action === "accept"
        ? inviteApi.accept(notification.invitationId)
        : inviteApi.reject(notification.invitationId));
      await markRead(notification.id);
      await onTeamAccepted?.();
      toast.success(action === "accept" ? "Invitation accepted" : "Invitation rejected");
    } catch (error) {
      const code = error.response?.data?.code;
      if (["INVITE_EXPIRED", "INVITE_ACCEPTED", "INVITE_REJECTED", "INVITE_REVOKED", "INVITE_STATE_CHANGED"].includes(code)) {
        toast.error("This invitation is no longer pending. Refreshing...");
      } else {
        toast.error(error.response?.data?.error || "Failed to update invitation");
      }
    } finally {
      setPending((value) => ({ ...value, [notification.invitationId]: false }));
    }
  };

  return (
    <div className="relative">
      <button onClick={() => setOpen((value) => !value)} className="relative p-2 text-slate-600 hover:bg-slate-100 rounded-full" aria-label="Notifications">
        <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.4-1.4A2 2 0 0118 14.2V11a6 6 0 10-12 0v3.2a2 2 0 01-.6 1.4L4 17h5m6 0a3 3 0 11-6 0" />
        </svg>
        {unreadCount > 0 && (
          <span className="absolute -right-1 -top-1 min-w-5 h-5 px-1 rounded-full bg-red-600 text-white text-xs flex items-center justify-center">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-[22rem] max-h-[70vh] overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-xl z-50">
          <div className="flex justify-between items-center p-3 border-b">
            <h3 className="font-semibold text-slate-800">Notifications</h3>
            <button onClick={markAllRead} className="text-sm text-blue-600 hover:underline">Mark all read</button>
          </div>
          {notifications.length === 0 ? (
            <p className="p-6 text-center text-sm text-slate-500">No notifications</p>
          ) : notifications.map((item) => {
            const actionable = item.invitationStatus === "PENDING" && item.expiresAt && new Date(item.expiresAt) > new Date();
            return (
              <div key={item.id} className={`p-3 border-b ${item.isRead ? "bg-white" : "bg-blue-50"}`}>
                <button onClick={() => {
                  if (!item.isRead) markRead(item.id);
                  const taskId = item.taskId || item.metadata?.taskId;
                  if (taskId) navigate(`/dashboard?taskId=${encodeURIComponent(taskId)}`);
                }} className="w-full text-left">
                  <p className="font-medium text-sm text-slate-800">{item.title}</p>
                  <p className="text-sm text-slate-600 mt-1">{item.message}</p>
                </button>
                {actionable && (
                  <div className="flex gap-2 mt-3">
                    <button disabled={pending[item.invitationId]} onClick={() => resolveInvite(item, "accept")} className="px-3 py-1.5 text-sm rounded bg-green-600 text-white disabled:opacity-50">Accept</button>
                    <button disabled={pending[item.invitationId]} onClick={() => resolveInvite(item, "reject")} className="px-3 py-1.5 text-sm rounded border border-slate-300 disabled:opacity-50">Reject</button>
                  </div>
                )}
              </div>
            );
          })}
          {notifications.length > 0 && (
            <button onClick={loadMore} className="w-full p-3 text-sm text-blue-600 hover:bg-slate-50">Load more</button>
          )}
        </div>
      )}
    </div>
  );
};

export default NotificationBell;
