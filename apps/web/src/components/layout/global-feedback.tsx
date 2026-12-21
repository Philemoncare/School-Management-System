"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  WifiOff,
  X,
  type LucideIcon,
} from "lucide-react";
import { ConfirmHost, PromptHost } from "@/components/ui/confirm-dialog";

export type FeedbackType = "SUCCESS" | "ERROR" | "INFO" | "WARNING" | "OFFLINE";

export interface FeedbackOptions {
  /** Overrides the default type label, e.g. "School approved". */
  title?: string;
  /** Milliseconds before the toast dismisses itself. Use 0 to keep it open. */
  duration?: number;
}

interface FeedbackMessage {
  id: string;
  type: FeedbackType;
  message: string;
  title?: string;
  duration: number;
}

interface ToastMeta {
  label: string;
  icon: LucideIcon;
  role: "status" | "alert";
  iconWrap: string;
  iconColor: string;
  titleColor: string;
  bar: string;
}

const FEEDBACK_EVENT = "schoolma:feedback";
const DEFAULT_DURATION = 5000;
const ERROR_DURATION = 7000;
const MAX_VISIBLE = 4;

const META: Record<FeedbackType, ToastMeta> = {
  SUCCESS: {
    label: "Success",
    icon: CheckCircle2,
    role: "status",
    iconWrap: "bg-success-50",
    iconColor: "text-success-600",
    titleColor: "text-success-800",
    bar: "bg-success-500",
  },
  ERROR: {
    label: "Something went wrong",
    icon: AlertCircle,
    role: "alert",
    iconWrap: "bg-danger-50",
    iconColor: "text-danger-600",
    titleColor: "text-danger-800",
    bar: "bg-danger-500",
  },
  INFO: {
    label: "Notice",
    icon: Info,
    role: "status",
    iconWrap: "bg-forest-50",
    iconColor: "text-forest-700",
    titleColor: "text-forest-800",
    bar: "bg-forest-600",
  },
  WARNING: {
    label: "Heads up",
    icon: AlertTriangle,
    role: "alert",
    iconWrap: "bg-warning-50",
    iconColor: "text-warning-600",
    titleColor: "text-warning-800",
    bar: "bg-warning-500",
  },
  OFFLINE: {
    label: "You're offline",
    icon: WifiOff,
    role: "alert",
    iconWrap: "bg-warm-100",
    iconColor: "text-warm-600",
    titleColor: "text-warm-700",
    bar: "bg-warm-400",
  },
};

/**
 * Show a transient in-app notification. Pages use this instead of window.alert
 * so success and failure feedback is consistent, dismissible, and accessible.
 *
 * The listener lives once per layout, so a page never has to render its own
 * toast host. Feedback survives route changes because the layout does.
 */
export function showFeedback(
  type: FeedbackType,
  message: string,
  options: FeedbackOptions = {},
) {
  if (typeof window === "undefined" || !message) return;
  window.dispatchEvent(
    new CustomEvent(FEEDBACK_EVENT, {
      detail: { type, message, ...options },
    }),
  );
}

export function GlobalFeedback() {
  const [messages, setMessages] = useState<FeedbackMessage[]>([]);
  const [isOffline, setIsOffline] = useState(false);

  const removeMessage = useCallback((id: string) => {
    setMessages((previous) => previous.filter((item) => item.id !== id));
  }, []);

  const addMessage = useCallback(
    (type: FeedbackType, message: string, options: FeedbackOptions = {}) => {
      setMessages((previous) => {
        // Repeated clicks should not stack identical toasts.
        if (previous.some((item) => item.type === type && item.message === message)) {
          return previous;
        }
        const item: FeedbackMessage = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          type,
          message,
          title: options.title,
          duration:
            options.duration ??
            (type === "ERROR" ? ERROR_DURATION : DEFAULT_DURATION),
        };
        return [...previous, item].slice(-MAX_VISIBLE);
      });
    },
    [],
  );

  useEffect(() => {
    const handleOnline = () => {
      setIsOffline(false);
      addMessage("SUCCESS", "You're back online. Everything is up to date.", {
        title: "Connection restored",
      });
    };
    const handleOffline = () => setIsOffline(true);
    const handleFeedback = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          type?: FeedbackType;
          message?: string;
          title?: string;
          duration?: number;
        }>
      ).detail;
      if (!detail?.message) return;
      addMessage(detail.type || "INFO", detail.message, {
        title: detail.title,
        duration: detail.duration,
      });
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    window.addEventListener(FEEDBACK_EVENT, handleFeedback);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener(FEEDBACK_EVENT, handleFeedback);
    };
  }, [addMessage]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMessages([]);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  return (
    <>
      <div
        className="pointer-events-none fixed inset-x-3 bottom-20 z-toast flex flex-col items-stretch gap-2.5 sm:inset-x-auto sm:bottom-6 sm:right-6 sm:w-[380px]"
        aria-live="polite"
        aria-atomic="false"
      >
        {isOffline && (
          <ToastItem
            item={{
              id: "offline",
              type: "OFFLINE",
              message:
                "Your connection dropped. Changes may not save until you're back online.",
              duration: 0,
            }}
            onDismiss={() => setIsOffline(false)}
          />
        )}
        {messages.map((item) => (
          <ToastItem key={item.id} item={item} onDismiss={removeMessage} />
        ))}
      </div>
      <ConfirmHost />
      <PromptHost />
    </>
  );
}

function ToastItem({
  item,
  onDismiss,
}: {
  item: FeedbackMessage;
  onDismiss: (id: string) => void;
}) {
  const meta = META[item.type];
  const Icon = meta.icon;
  const [paused, setPaused] = useState(false);
  const remaining = useRef(item.duration);
  const startedAt = useRef(0);

  useEffect(() => {
    if (!item.duration || paused) return;
    startedAt.current = Date.now();
    const timer = window.setTimeout(() => onDismiss(item.id), remaining.current);
    return () => {
      window.clearTimeout(timer);
      remaining.current = Math.max(
        0,
        remaining.current - (Date.now() - startedAt.current),
      );
    };
  }, [item.duration, item.id, onDismiss, paused]);

  return (
    <div
      role={meta.role}
      className="pointer-events-auto relative flex w-full items-start gap-3 overflow-hidden rounded-surface border border-border bg-card p-3.5 shadow-raised animate-in fade-in slide-in-from-right duration-200"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
    >
      <span
        className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-control ${meta.iconWrap} ${meta.iconColor}`}
        aria-hidden="true"
      >
        <Icon size={18} strokeWidth={2.2} />
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-3">
          <p
            className={`text-2xs font-semibold uppercase tracking-wider ${meta.titleColor}`}
          >
            {item.title || meta.label}
          </p>
          <button
            type="button"
            onClick={() => onDismiss(item.id)}
            className="-mr-1 -mt-1 shrink-0 rounded-control p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/40"
            aria-label="Dismiss notification"
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
        <p className="mt-0.5 break-words text-sm font-medium leading-relaxed text-foreground/90">
          {item.message}
        </p>
      </div>

      {item.duration > 0 && (
        <span
          className={`absolute inset-x-0 bottom-0 h-0.5 origin-left ${meta.bar}`}
          style={{
            animation: `schoolma-toast-progress ${item.duration}ms linear forwards`,
            animationPlayState: paused ? "paused" : "running",
          }}
        />
      )}
    </div>
  );
}
