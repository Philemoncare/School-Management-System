"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Bell,
  Check,
  CheckCheck,
  Info,
  Loader2,
  RefreshCw,
  X,
  type LucideIcon,
} from "lucide-react";
import { useRealtime, useRealtimeEvent } from "@/hooks/use-realtime";
import { apiFetch } from "@/lib/api/client";

interface NotificationItem {
  id: string;
  title: string;
  content: string;
  type?: string;
  notificationType?: string;
  read?: boolean;
  readAt?: string | null;
  createdAt: string;
}

interface NotificationCenterProps {
  /**
   * Where "View all notifications" goes. Pass null on portals that do not have
   * a dedicated notification page yet, so the link never points at the wrong
   * workspace.
   */
  viewAllHref?: string | null;
}

export function NotificationCenter({
  viewAllHref = "/dashboard/notifications",
}: NotificationCenterProps) {
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [markingAll, setMarkingAll] = useState(false);
  const [busyId, setBusyId] = useState("");
  const { socket } = useRealtime();

  const fetchNotifications = useCallback(async () => {
    try {
      setError("");
      setLoading(true);
      const data = await apiFetch("/notifications");
      const items: NotificationItem[] = Array.isArray(data)
        ? data
        : data?.items ?? [];
      setNotifications(items);
      setUnreadCount(
        typeof data?.unreadCount === "number"
          ? data.unreadCount
          : items.filter((item) => !item.read && !item.readAt).length,
      );
    } catch (err: any) {
      setError(err?.message || "Could not load notifications.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchNotifications();
  }, [fetchNotifications]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen]);

  useRealtimeEvent(
    socket,
    "notification.created",
    (newNotification: NotificationItem) => {
      if (!newNotification?.id) return;
      setNotifications((previous) => {
        if (previous.some((item) => item.id === newNotification.id)) {
          return previous;
        }
        return [newNotification, ...previous].slice(0, 50);
      });
      if (!newNotification.read && !newNotification.readAt) {
        setUnreadCount((previous) => previous + 1);
      }
    },
  );

  async function markAsRead(id: string) {
    if (busyId) return;
    setBusyId(id);
    try {
      await apiFetch(`/notifications/${id}/read`, { method: "PATCH" });
      setNotifications((previous) =>
        previous.map((item) =>
          item.id === id
            ? { ...item, read: true, readAt: new Date().toISOString() }
            : item,
        ),
      );
      setUnreadCount((previous) => Math.max(0, previous - 1));
    } catch (err: any) {
      setError(err?.message || "Could not mark the notification as read.");
    } finally {
      setBusyId("");
    }
  }

  async function markAllAsRead() {
    if (markingAll || unreadCount === 0) return;
    setMarkingAll(true);
    setError("");
    try {
      await apiFetch("/notifications/read-all", { method: "PATCH" });
      setNotifications((previous) =>
        previous.map((item) => ({
          ...item,
          read: true,
          readAt: item.readAt ?? new Date().toISOString(),
        })),
      );
      setUnreadCount(0);
    } catch (err: any) {
      setError(err?.message || "Could not mark all notifications as read.");
    } finally {
      setMarkingAll(false);
    }
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setIsOpen((open) => !open)}
        aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ""}`}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        className="relative flex h-10 w-10 items-center justify-center rounded-xl border border-transparent text-muted-foreground transition-colors hover:border-warm-200/80 hover:bg-muted/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-600/40"
      >
        <Bell size={19} strokeWidth={2.1} />
        {unreadCount > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-danger-600 px-1 text-[10px] font-extrabold leading-none text-white ring-2 ring-card">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        <>
          <div
            className="fixed inset-0 z-[60] bg-charcoal-950/20 backdrop-blur-[1px] sm:bg-transparent sm:backdrop-blur-0"
            onClick={() => setIsOpen(false)}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-label="Notifications"
            className="fixed inset-x-3 bottom-3 z-[70] flex max-h-[78vh] flex-col overflow-hidden rounded-2xl border border-warm-200/80 bg-card shadow-2xl shadow-charcoal-950/20 animate-in fade-in slide-in-from-bottom-3 duration-200 sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[390px]"
          >
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-warm-200/70 bg-muted/20 px-4 py-3">
              <div className="flex min-w-0 items-center gap-2">
                <p className="text-sm font-extrabold tracking-tight text-foreground">
                  Notifications
                </p>
                {unreadCount > 0 && (
                  <span className="rounded-full bg-forest-100 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-forest-800">
                    {unreadCount} new
                  </span>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  className="rounded-lg px-2 py-1 text-[10px] font-extrabold uppercase tracking-wide text-forest-700 transition-colors hover:bg-forest-50 hover:text-forest-900 disabled:cursor-not-allowed disabled:opacity-40"
                  onClick={markAllAsRead}
                  disabled={markingAll || unreadCount === 0}
                >
                  {markingAll ? "Marking…" : "Mark all read"}
                </button>
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  aria-label="Close notifications"
                >
                  <X size={15} />
                </button>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="flex shrink-0 items-start gap-2 border-b border-danger-100 bg-danger-50 px-4 py-2.5 text-[11px] font-semibold text-danger-700"
              >
                <AlertCircle size={14} className="mt-0.5 shrink-0" />
                <span className="min-w-0 flex-1">{error}</span>
                <button
                  type="button"
                  onClick={fetchNotifications}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 font-bold text-danger-700 hover:bg-danger-100"
                >
                  <RefreshCw size={11} /> Retry
                </button>
              </div>
            )}

            <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto">
              {loading ? (
                <div className="space-y-3 p-4">
                  {[0, 1, 2].map((row) => (
                    <div key={row} className="flex animate-pulse gap-3">
                      <div className="h-8 w-8 shrink-0 rounded-xl bg-muted" />
                      <div className="min-w-0 flex-1 space-y-2 py-0.5">
                        <div className="h-3 w-2/3 rounded bg-muted" />
                        <div className="h-2.5 w-full rounded bg-muted/70" />
                        <div className="h-2.5 w-1/2 rounded bg-muted/70" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : notifications.length === 0 ? (
                <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-forest-50 text-forest-700">
                    <Bell size={22} />
                  </div>
                  <p className="mt-3 text-sm font-extrabold text-foreground">
                    You&apos;re all caught up
                  </p>
                  <p className="mt-1 max-w-[240px] text-[11px] font-medium leading-relaxed text-muted-foreground">
                    New alerts about your school, billing, and messages will appear here.
                  </p>
                </div>
              ) : (
                notifications.map((notification) => {
                  const unread = !notification.read && !notification.readAt;
                  const busy = busyId === notification.id;
                  return (
                    <button
                      key={notification.id}
                      type="button"
                      onClick={() => unread && markAsRead(notification.id)}
                      disabled={!unread || busy}
                      className={`group flex w-full items-start gap-3 border-b border-warm-200/50 px-4 py-3.5 text-left transition-colors last:border-b-0 ${
                        unread
                          ? "bg-forest-50/35 hover:bg-forest-50/70"
                          : "hover:bg-muted/40"
                      } ${busy ? "opacity-70" : ""}`}
                    >
                      <NotificationIcon
                        type={
                          notification.type ??
                          notification.notificationType ??
                          "INFO"
                        }
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-start justify-between gap-2">
                          <span
                            className={`min-w-0 text-[13px] font-bold leading-snug ${
                              unread ? "text-foreground" : "text-foreground/75"
                            }`}
                          >
                            {notification.title}
                          </span>
                          <span className="shrink-0 pt-0.5 text-[10px] font-semibold text-muted-foreground">
                            {relativeTime(notification.createdAt)}
                          </span>
                        </span>
                        <span className="mt-1 block line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">
                          {notification.content}
                        </span>
                        {unread && (
                          <span className="mt-1.5 inline-flex items-center gap-1.5 text-[9px] font-extrabold uppercase tracking-wider text-forest-700">
                            <span className="h-1.5 w-1.5 rounded-full bg-forest-600" />
                            {busy ? "Marking…" : "Unread"}
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            {viewAllHref && (
              <div className="shrink-0 border-t border-warm-200/70 bg-muted/20 p-2">
                <Link
                  href={viewAllHref}
                  onClick={() => setIsOpen(false)}
                  className="flex items-center justify-center gap-1.5 rounded-xl py-2 text-[11px] font-extrabold uppercase tracking-wide text-forest-700 transition-colors hover:bg-forest-50 hover:text-forest-900"
                >
                  View all notifications
                  <ArrowRight size={13} />
                </Link>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function NotificationIcon({ type }: { type: string }) {
  const config: Record<string, { icon: LucideIcon; className: string }> = {
    SUCCESS: {
      icon: Check,
      className: "bg-success-50 text-success-600",
    },
    WARNING: {
      icon: AlertTriangle,
      className: "bg-warning-50 text-warning-600",
    },
    ERROR: {
      icon: AlertCircle,
      className: "bg-danger-50 text-danger-600",
    },
    INFO: {
      icon: Info,
      className: "bg-forest-50 text-forest-700",
    },
  };
  const { icon: Icon, className } = config[type] ?? config.INFO;

  return (
    <span
      className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${className}`}
    >
      <Icon size={15} strokeWidth={2.2} />
    </span>
  );
}

function relativeTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const diff = Date.now() - date.getTime();
  if (diff < 60_000) return "Just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  if (diff < 604_800_000) return `${Math.floor(diff / 86_400_000)}d ago`;
  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
  });
}
