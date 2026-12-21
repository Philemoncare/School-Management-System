"use client";

import React, { ReactNode, createContext, useContext, useRef } from "react";
import { cn } from "@/lib/utils";

interface TabsContextType {
  activeTab: string;
  onChange?: (id: string) => void;
}

const TabsContext = createContext<TabsContextType | undefined>(undefined);

const listClassName =
  "flex gap-1 overflow-x-auto border-b border-border no-scrollbar";

const triggerClassName =
  "flex items-center gap-2 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/40 disabled:pointer-events-none disabled:opacity-50";

function triggerStateClassName(isActive: boolean) {
  return isActive
    ? "border-primary text-foreground"
    : "border-transparent text-muted-foreground hover:border-border hover:text-foreground";
}

/** Arrow-key navigation shared by both tab APIs. */
function useTabKeyboard(ids: string[], active: string, onSelect: (id: string) => void) {
  const listRef = useRef<HTMLDivElement>(null);

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const enabled = ids.filter(Boolean);
    if (!enabled.length) return;
    const currentIndex = Math.max(0, enabled.indexOf(active));

    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % enabled.length;
    else if (event.key === "ArrowLeft")
      nextIndex = (currentIndex - 1 + enabled.length) % enabled.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = enabled.length - 1;
    if (nextIndex === null) return;

    event.preventDefault();
    const nextId = enabled[nextIndex];
    onSelect(nextId);
    listRef.current
      ?.querySelector<HTMLElement>(`[data-tab-id="${CSS.escape(nextId)}"]`)
      ?.focus();
  }

  return { listRef, onKeyDown };
}

export function Tabs({
  tabs,
  activeTab,
  onChange,
  className,
  children,
  defaultValue,
}: {
  tabs?: { id: string; label: string; icon?: ReactNode; disabled?: boolean }[];
  activeTab?: string;
  onChange?: (id: string) => void;
  className?: string;
  children?: ReactNode;
  defaultValue?: string;
}) {
  const [internalTab, setInternalTab] = React.useState(defaultValue || "");
  const currentTab = activeTab !== undefined ? activeTab : internalTab;
  const setTab = onChange || setInternalTab;
  const { listRef, onKeyDown } = useTabKeyboard(
    (tabs ?? []).map((tab) => tab.id),
    currentTab,
    setTab
  );

  return (
    <TabsContext.Provider value={{ activeTab: currentTab, onChange: setTab }}>
      <div className={cn("w-full", className)}>
        {tabs && (
          <div
            ref={listRef}
            role="tablist"
            onKeyDown={onKeyDown}
            className={cn(listClassName, "mb-4")}
          >
            {tabs.map((tab) => {
              const isActive = tab.id === currentTab;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  data-tab-id={tab.id}
                  id={`tab-${tab.id}`}
                  aria-selected={isActive}
                  aria-controls={`tabpanel-${tab.id}`}
                  tabIndex={isActive ? 0 : -1}
                  disabled={tab.disabled}
                  onClick={() => setTab(tab.id)}
                  className={cn(triggerClassName, triggerStateClassName(isActive))}
                >
                  {tab.icon && <span className="h-4 w-4 shrink-0">{tab.icon}</span>}
                  {tab.label}
                </button>
              );
            })}
          </div>
        )}
        {children}
      </div>
    </TabsContext.Provider>
  );
}

export function TabsList({ children, className }: { children: ReactNode; className?: string }) {
  const listRef = useRef<HTMLDivElement>(null);

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) return;
    const tabs = Array.from(
      listRef.current?.querySelectorAll<HTMLButtonElement>(
        '[role="tab"]:not([disabled])',
      ) ?? [],
    );
    if (tabs.length === 0) return;

    const focusedIndex = tabs.indexOf(document.activeElement as HTMLButtonElement);
    const currentIndex =
      focusedIndex >= 0
        ? focusedIndex
        : Math.max(
            0,
            tabs.findIndex((tab) => tab.getAttribute("aria-selected") === "true"),
          );

    let nextIndex = currentIndex;
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % tabs.length;
    else if (event.key === "ArrowLeft")
      nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = tabs.length - 1;

    event.preventDefault();
    tabs[nextIndex].focus();
    tabs[nextIndex].click();
  }

  return (
    <div
      ref={listRef}
      role="tablist"
      onKeyDown={onKeyDown}
      className={cn(listClassName, "mb-4", className)}
    >
      {children}
    </div>
  );
}

export function TabsTrigger({
  value,
  children,
  className,
  disabled,
}: {
  value: string;
  children: ReactNode;
  className?: string;
  disabled?: boolean;
}) {
  const context = useContext(TabsContext);
  if (!context) throw new Error("TabsTrigger must be used within Tabs");

  const isActive = context.activeTab === value;

  return (
    <button
      type="button"
      role="tab"
      data-tab-id={value}
      id={`tab-${value}`}
      aria-selected={isActive}
      aria-controls={`tabpanel-${value}`}
      tabIndex={isActive ? 0 : -1}
      disabled={disabled}
      onClick={() => context.onChange?.(value)}
      className={cn(triggerClassName, triggerStateClassName(isActive), className)}
    >
      {children}
    </button>
  );
}

export function TabsContent({
  value,
  children,
  className,
}: {
  value: string;
  children: ReactNode;
  className?: string;
}) {
  const context = useContext(TabsContext);
  if (!context) throw new Error("TabsContent must be used within Tabs");

  if (context.activeTab !== value) return null;

  return (
    <div
      role="tabpanel"
      id={`tabpanel-${value}`}
      aria-labelledby={`tab-${value}`}
      tabIndex={0}
      className={cn("focus-visible:outline-hidden", className)}
    >
      {children}
    </div>
  );
}
