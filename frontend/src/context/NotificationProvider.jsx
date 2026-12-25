import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import api from "../lib/axios";
import { notificationApi } from "../lib/api";
import { useNavigate } from "react-router-dom";
import { getAuthMe, clearAuthMeCache } from "../lib/authMe";
import { normalizeArrayResponse } from "../lib/responseUtils";

const NotificationContext = createContext(null);

export const NotificationProvider = ({ children }) => {
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const sourceRef = useRef(null);
  const stoppedRef = useRef(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const mergeNotifications = useCallback((items) => {
    setNotifications((current) => {
      const map = new Map(current.map((item) => [item.id, item]));
      items.forEach((item) => map.set(item.id, item));
      return Array.from(map.values()).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    });
  }, []);

  const sync = useCallback(async (nextPage = 1) => {
    try {
      const { data } = await notificationApi.list({ page: nextPage, limit: 20 });
      mergeNotifications(normalizeArrayResponse(data));
      const items = normalizeArrayResponse(data);
      if (nextPage === 1) {
        setNotifications((current) => {
          const liveIds = new Set(items.map((item) => item.id));
          return current
            .filter((item) => liveIds.has(item.id) || nextPage !== 1)
            .concat(data.items)
            .filter((item, index, items) => items.findIndex((candidate) => candidate.id === item.id) === index)
            .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        });
      }
      setUnreadCount(Number.isFinite(data?.unreadCount) ? data.unreadCount : 0);
      setPage(nextPage);
      setHasMore(items.length === 20);
      return true;
    } catch (error) {
      if (error.response?.status === 401) stoppedRef.current = true;
      return false;
    }
  }, [mergeNotifications]);

  useEffect(() => {
    let disposed = false;
    let pollTimer = null;
    const startPolling = async () => {
      try {
        await getAuthMe();
      } catch (error) {
        if (error.response?.status === 401) stoppedRef.current = true;
        if (!disposed) pollTimer = window.setTimeout(startPolling, 20_000);
        return;
      }
      if (disposed || stoppedRef.current) return;
      await sync(1);
      pollTimer = window.setTimeout(startPolling, 20_000);
    };
    startPolling();

    const onVisibility = () => {
      if (document.visibilityState === "visible") sync(1);
    };
    const onOnline = () => sync(1);
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisibility);
    let channel = null;
    try {
      channel = new BroadcastChannel("auth");
      channel.onmessage = (event) => {
      if (event.data?.type !== "logout") return;
      stoppedRef.current = true;
      sourceRef.current?.close();
      setNotifications([]);
      setUnreadCount(0);
      localStorage.removeItem("userName");
      navigate("/login", { replace: true });
      };
    } catch (error) {
      void error;
    }
    const onStorage = (event) => {
      if (event.key !== "auth_logout") return;
      stoppedRef.current = true;
      sourceRef.current?.close();
      setNotifications([]);
      setUnreadCount(0);
      navigate("/login", { replace: true });
    };
    window.addEventListener("storage", onStorage);
    return () => {
      disposed = true;
      if (pollTimer) window.clearTimeout(pollTimer);
      sourceRef.current?.close();
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("storage", onStorage);
      channel?.close();
    };
  }, [sync]);

  const markRead = async (id) => {
    await notificationApi.markRead(id);
    setNotifications((items) => items.map((item) => item.id === id ? { ...item, isRead: true } : item));
    setUnreadCount((count) => Math.max(0, count - 1));
  };

  const markAllRead = async () => {
    await notificationApi.markAllRead();
    setNotifications((items) => items.map((item) => ({ ...item, isRead: true })));
    setUnreadCount(0);
  };

  const loadMore = () => hasMore && sync(page + 1);

  const logout = async () => {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    stoppedRef.current = true;
    sourceRef.current?.close();
    sourceRef.current = null;
    try {
      await api.post("/auth/logout");
    } finally {
      clearAuthMeCache();
      setNotifications([]);
      setUnreadCount(0);
      setPage(1);
      setHasMore(true);
      localStorage.removeItem("userName");
      sessionStorage.removeItem("user");
      try {
        const channel = new BroadcastChannel("auth");
        channel.postMessage({ type: "logout" });
        channel.close();
      } catch (error) {
        void error;
      }
      localStorage.setItem("auth_logout", String(Date.now()));
      localStorage.removeItem("auth_logout");
      setIsLoggingOut(false);
      navigate("/login", { replace: true });
    }
  };

  return (
    <NotificationContext.Provider value={{ notifications, unreadCount, markRead, markAllRead, loadMore, sync, logout, isLoggingOut }}>
      {children}
    </NotificationContext.Provider>
  );
};

// eslint-disable-next-line react-refresh/only-export-components
export const useNotifications = () => useContext(NotificationContext);
