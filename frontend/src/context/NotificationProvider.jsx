import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import api from "../lib/axios";
import { notificationApi } from "../lib/api";
import { useNavigate } from "react-router-dom";
import { API_BASE_URL } from "../config/env";
import { getAuthMe, clearAuthMeCache } from "../lib/authMe";

const NotificationContext = createContext(null);

export const NotificationProvider = ({ children }) => {
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const sourceRef = useRef(null);
  const retryRef = useRef(0);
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
      mergeNotifications(data.items);
      if (nextPage === 1) {
        setNotifications((current) => {
          const liveIds = new Set(data.items.map((item) => item.id));
          return current
            .filter((item) => liveIds.has(item.id) || nextPage !== 1)
            .concat(data.items)
            .filter((item, index, items) => items.findIndex((candidate) => candidate.id === item.id) === index)
            .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        });
      }
      setUnreadCount(data.unreadCount);
      setPage(nextPage);
      setHasMore(data.items.length === 20);
      return true;
    } catch (error) {
      if (error.response?.status === 401) stoppedRef.current = true;
      return false;
    }
  }, [mergeNotifications]);

  useEffect(() => {
    let disposed = false;
    const connect = async () => {
      try {
        await getAuthMe();
      } catch {
        stoppedRef.current = true;
        return;
      }
      if (disposed || stoppedRef.current) return;
      await sync(1);
      const source = new EventSource(`${API_BASE_URL}/notifications/stream`, { withCredentials: true });
      sourceRef.current = source;

      source.onopen = () => {
        retryRef.current = 0;
        sync(1);
      };
      const handleLiveEvent = (event) => {
        const payload = JSON.parse(event.data);
        sync(1);
        toast(payload.message || payload.title || "New notification");
      };
      source.addEventListener("notification", handleLiveEvent);
      source.onerror = () => {
        source.close();
        retryRef.current += 1;
        if (stoppedRef.current || isLoggingOut || retryRef.current > 8) return;
        const delay = Math.min(30_000, 1000 * (2 ** (retryRef.current - 1)));
        window.setTimeout(async () => {
          try {
            await getAuthMe({ force: true });
            if (!disposed) connect();
          } catch (error) {
            if (error.response?.status === 401) stoppedRef.current = true;
          }
        }, delay);
      };
    };
    connect();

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
    } catch {}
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
      } catch {}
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

export const useNotifications = () => useContext(NotificationContext);
