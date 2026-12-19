"use client";

import React, { forwardRef, ReactNode, useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  Field,
  controlClassName,
  controlErrorClassName,
  controlHeightClassName,
} from "./field";

// useLayoutEffect on the client, useEffect during server rendering (where it
// never runs), so the panel can be measured before the browser paints without
// triggering the "useLayoutEffect does nothing on the server" warning.
const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  helperText?: string;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  containerClassName?: string;
  /** Render a multi-line <textarea> instead of an <input>. */
  as?: "input" | "textarea";
  /** Visible text rows when as="textarea". */
  rows?: number;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, helperText, leftIcon, rightIcon, className, containerClassName, id, as, rows, type, required, ...props }, ref) => {
    const controlClass = cn(
      controlClassName,
      as === "textarea" ? "min-h-[88px] py-2" : controlHeightClassName,
      "px-3 w-full",
      leftIcon && "pl-9",
      rightIcon && "pr-9",
      error && controlErrorClassName,
      containerClassName ? className : undefined
    );

    return (
      <Field
        label={label}
        required={required}
        error={error}
        helperText={helperText}
        htmlFor={id}
        className={containerClassName || className}
      >
        {({ id: fieldId, describedBy, invalid, required: isRequired }) => (
          <div className="group relative flex w-full items-center">
            {leftIcon && (
              <span className="pointer-events-none absolute left-3 z-10 text-muted-foreground transition-colors group-focus-within:text-foreground">
                {leftIcon}
              </span>
            )}
            {as === "textarea" ? (
              <textarea
                id={fieldId}
                ref={ref as unknown as React.Ref<HTMLTextAreaElement>}
                rows={rows}
                required={isRequired}
                aria-required={isRequired || undefined}
                aria-invalid={invalid || undefined}
                aria-describedby={describedBy}
                className={controlClass}
                {...(props as unknown as React.TextareaHTMLAttributes<HTMLTextAreaElement>)}
              />
            ) : (
              <input
                id={fieldId}
                ref={ref}
                type={type}
                required={isRequired}
                aria-required={isRequired || undefined}
                aria-invalid={invalid || undefined}
                aria-describedby={describedBy}
                className={controlClass}
                {...props}
              />
            )}
            {rightIcon && (
              <span className="absolute right-3 z-10 text-muted-foreground">{rightIcon}</span>
            )}
          </div>
        )}
      </Field>
    );
  }
);

Input.displayName = "Input";

export interface SelectOption {
  value: string;
  label: string;
  /** Optional second line, e.g. a student number or class code. */
  description?: string;
  /** Extra words that should match a search without being displayed. */
  keywords?: string;
  /** Optional group heading used to bucket long lists. */
  group?: string;
  disabled?: boolean;
}

export interface SelectProps
  extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, "size" | "multiple"> {
  label?: string;
  error?: string;
  helperText?: string;
  options?: SelectOption[];
  placeholder?: string;
  leftIcon?: ReactNode;
  className?: string;
  containerClassName?: string;
  /** Show a filter box inside the panel. Use for lists longer than ~10 items. */
  searchable?: boolean;
  /** Show a loading state and keep the control disabled while options arrive. */
  loading?: boolean;
  /** Copy shown when the list (or the current search) has no matches. */
  emptyMessage?: string;
}

function extractOptionsFromChildren(childrenNode: ReactNode): SelectOption[] {
  const opts: SelectOption[] = [];
  React.Children.forEach(childrenNode, (child) => {
    if (!child) return;
    if (Array.isArray(child)) {
      opts.push(...extractOptionsFromChildren(child));
      return;
    }
    if (React.isValidElement(child)) {
      if (child.type === React.Fragment) {
        opts.push(...extractOptionsFromChildren(child.props.children));
        return;
      }
      const props = child.props as any;
      const val = props.value !== undefined ? props.value : props.children;
      let labelText = "";
      if (Array.isArray(props.children)) {
        labelText = props.children
          .map((c: any) => (typeof c === "string" || typeof c === "number" ? c : ""))
          .join("")
          .trim();
      } else if (props.children !== undefined) {
        labelText = String(props.children);
      } else {
        labelText = String(props.value || "");
      }

      if (val !== undefined) {
        opts.push({
          value: String(val),
          label: labelText || String(val),
          disabled: props.disabled,
        });
      }
    }
  });
  return opts;
}

function toSelectEvent(
  name: string | undefined,
  value: string,
): React.ChangeEvent<HTMLSelectElement> {
  return {
    target: { name, value },
    currentTarget: { name, value },
  } as unknown as React.ChangeEvent<HTMLSelectElement>;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  (
    {
      label,
      error,
      helperText,
      options: optionsProp,
      value,
      defaultValue,
      onChange,
      placeholder = "Select an option",
      leftIcon,
      className,
      containerClassName,
      name,
      id,
      children,
      disabled,
      required,
      title,
      tabIndex,
      searchable = false,
      loading = false,
      emptyMessage,
      "aria-label": ariaLabel,
      "aria-labelledby": ariaLabelledBy,
      "aria-describedby": ariaDescribedBy,
    },
    ref,
  ) => {
    const generatedId = useId();
    const selectId = id || `select-${generatedId.replace(/:/g, "")}`;
    const listboxId = `${selectId}-listbox`;
    const triggerRef = useRef<HTMLButtonElement>(null);
    const panelRef = useRef<HTMLDivElement>(null);
    const searchRef = useRef<HTMLInputElement>(null);
    const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
    const typeahead = useRef("");
    const typeaheadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const [open, setOpen] = useState(false);
    const [mounted, setMounted] = useState(false);
    const [isMobile, setIsMobile] = useState(
      () => typeof window !== "undefined" && window.innerWidth < 640,
    );
    const [activeIndex, setActiveIndex] = useState(-1);
    const [panelStyle, setPanelStyle] = useState<React.CSSProperties>({});
    const [internalValue, setInternalValue] = useState(String(defaultValue ?? ""));
    const [query, setQuery] = useState("");

    const options: SelectOption[] = optionsProp?.length
      ? optionsProp
      : extractOptionsFromChildren(children);
    const selectedValue = value !== undefined ? String(value ?? "") : internalValue;
    const selectedIndex = options.findIndex((option) => option.value === selectedValue);
    const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : undefined;
    const emptyOption = options.find((option) => option.value === "");
    const displayText = selectedOption?.label || emptyOption?.label || placeholder;
    const isDisabled = disabled || loading;

    const filteredOptions = useMemo(() => {
      const needle = query.trim().toLowerCase();
      if (!searchable || !needle) return options;
      return options.filter((option) => {
        const haystack = `${option.label} ${option.description ?? ""} ${option.keywords ?? ""}`.toLowerCase();
        return haystack.includes(needle);
      });
    }, [options, query, searchable]);

    const filteredSelectedIndex = filteredOptions.findIndex(
      (option) => option.value === selectedValue,
    );

    useImperativeHandle(ref, () => triggerRef.current as unknown as HTMLSelectElement, []);

    useEffect(() => setMounted(true), []);

    useEffect(() => {
      if (!open) {
        setActiveIndex(-1);
        setQuery("");
        return;
      }

      const initialIndex =
        filteredSelectedIndex >= 0
          ? filteredSelectedIndex
          : filteredOptions.findIndex((option) => !option.disabled);
      setActiveIndex(initialIndex);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);

    // Keep the highlighted row valid while the search narrows the list.
    useEffect(() => {
      if (!open) return;
      setActiveIndex((current) => {
        if (current >= 0 && current < filteredOptions.length && !filteredOptions[current]?.disabled) {
          return current;
        }
        return filteredOptions.findIndex((option) => !option.disabled);
      });
    }, [filteredOptions, open]);

    useEffect(() => {
      if (!open) return;
      if (searchable) {
        const timer = window.setTimeout(() => searchRef.current?.focus(), 0);
        return () => window.clearTimeout(timer);
      }
      return undefined;
    }, [open, searchable]);

    useEffect(() => {
      if (!open) return;
      optionRefs.current[activeIndex]?.scrollIntoView({ block: "nearest" });
    }, [open, activeIndex]);

    // Position before paint: on a phone the panel must already be the bottom
    // sheet on its first frame, otherwise it renders unpositioned underneath the
    // backdrop and the first tap looks like it did nothing.
    useIsomorphicLayoutEffect(() => {
      if (!open) return;

      const positionPanel = () => {
        const trigger = triggerRef.current;
        if (!trigger) return;

        const mobile = window.innerWidth < 640;
        setIsMobile(mobile);
        if (mobile) {
          setPanelStyle({});
          return;
        }

        const rect = trigger.getBoundingClientRect();
        const spaceBelow = window.innerHeight - rect.bottom - 12;
        const spaceAbove = rect.top - 12;
        const openUp = spaceBelow < 240 && spaceAbove > spaceBelow;
        const width = Math.max(rect.width, 224);
        const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
        const maxHeight = Math.min(360, Math.max(180, openUp ? spaceAbove : spaceBelow));

        setPanelStyle({
          position: "fixed",
          left,
          width,
          maxHeight,
          ...(openUp
            ? { bottom: window.innerHeight - rect.top + 6 }
            : { top: rect.bottom + 6 }),
        });
      };

      positionPanel();
      const handleResize = () => positionPanel();
      window.addEventListener("resize", handleResize);
      window.addEventListener("scroll", handleResize, true);
      return () => {
        window.removeEventListener("resize", handleResize);
        window.removeEventListener("scroll", handleResize, true);
      };
    }, [open]);

    useEffect(() => {
      if (!open || !isMobile) return;
      const previousOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      return () => {
        document.body.style.overflow = previousOverflow;
      };
    }, [open, isMobile]);

    useEffect(() => {
      return () => {
        if (typeaheadTimer.current) clearTimeout(typeaheadTimer.current);
      };
    }, []);

    function updateValue(nextValue: string) {
      if (value === undefined) setInternalValue(nextValue);
      onChange?.(toSelectEvent(name, nextValue));
    }

    function closePanel(restoreFocus = true) {
      setOpen(false);
      setQuery("");
      if (restoreFocus) {
        window.setTimeout(() => triggerRef.current?.focus(), 0);
      }
    }

    function chooseOption(option: SelectOption) {
      if (option.disabled) return;
      updateValue(option.value);
      closePanel();
    }

    function enabledIndex(from: number, direction: 1 | -1) {
      if (!filteredOptions.length) return -1;
      for (let step = 1; step <= filteredOptions.length; step += 1) {
        const index = (from + step * direction + filteredOptions.length) % filteredOptions.length;
        if (!filteredOptions[index].disabled) return index;
      }
      return -1;
    }

    function handleTriggerKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
      if (isDisabled) return;

      if (!open && ["ArrowDown", "ArrowUp", "Enter", " "].includes(event.key)) {
        event.preventDefault();
        setOpen(true);
        return;
      }

      if (!open) return;

      if (event.key === "Escape") {
        event.preventDefault();
        closePanel();
        return;
      }

      if (event.key === "Tab") {
        closePanel(false);
        return;
      }

      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const direction = event.key === "ArrowDown" ? 1 : -1;
        const start = activeIndex >= 0 ? activeIndex : filteredSelectedIndex;
        setActiveIndex(enabledIndex(start, direction));
        return;
      }

      if (event.key === "Home" || event.key === "End") {
        event.preventDefault();
        const start = event.key === "Home" ? -1 : filteredOptions.length;
        setActiveIndex(enabledIndex(start, event.key === "Home" ? 1 : -1));
        return;
      }

      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        if (activeIndex >= 0 && filteredOptions[activeIndex]) {
          chooseOption(filteredOptions[activeIndex]);
        }
        return;
      }

      if (event.key.length === 1 && /\S/.test(event.key)) {
        typeahead.current += event.key.toLowerCase();
        if (typeaheadTimer.current) clearTimeout(typeaheadTimer.current);
        typeaheadTimer.current = setTimeout(() => {
          typeahead.current = "";
        }, 500);

        const match = filteredOptions.findIndex(
          (option) =>
            !option.disabled &&
            option.label.toLowerCase().startsWith(typeahead.current),
        );
        if (match >= 0) setActiveIndex(match);
      }
    }

    function handleSearchKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
      if (event.key === "Escape") {
        event.preventDefault();
        closePanel();
        return;
      }

      if (event.key === "Tab") {
        closePanel(false);
        return;
      }

      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const direction = event.key === "ArrowDown" ? 1 : -1;
        const start = activeIndex >= 0 ? activeIndex : filteredSelectedIndex;
        setActiveIndex(enabledIndex(start, direction));
        return;
      }

      if (event.key === "Enter") {
        event.preventDefault();
        if (activeIndex >= 0 && filteredOptions[activeIndex]) {
          chooseOption(filteredOptions[activeIndex]);
        } else if (filteredOptions.length === 1) {
          chooseOption(filteredOptions[0]);
        }
      }
    }

    const resolvedEmptyMessage =
      emptyMessage ??
      (query.trim() ? `No matches for "${query.trim()}"` : "No options available");

    const panel = open && mounted
      ? createPortal(
          <div className="fixed inset-0 z-select">
            <button
              type="button"
              className={cn(
                "absolute inset-0 cursor-default",
                isMobile ? "bg-charcoal-950/50" : "bg-transparent",
              )}
              onClick={() => closePanel()}
              aria-label="Close options"
              tabIndex={-1}
            />

            <div
              ref={panelRef}
              style={isMobile ? undefined : panelStyle}
              className={cn(
                "flex flex-col overflow-hidden border border-border bg-popover shadow-popover",
                isMobile
                  ? "absolute inset-x-0 bottom-0 max-h-[72vh] rounded-t-surface pb-[env(safe-area-inset-bottom)]"
                  : "rounded-surface",
              )}
            >
              {isMobile && (
                <div className="flex items-center justify-between border-b border-border px-4 py-3">
                  <div className="min-w-0">
                    <p className="text-overline">{label || "Choose an option"}</p>
                    <p className="mt-0.5 truncate text-sm font-medium text-foreground">
                      {displayText}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => closePanel()}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control text-muted-foreground hover:bg-muted hover:text-foreground"
                    aria-label="Close options"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}

              {searchable && !loading && (
                <div className="relative border-b border-border p-2">
                  <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <input
                    ref={searchRef}
                    type="text"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    onKeyDown={handleSearchKeyDown}
                    placeholder="Type to filter options…"
                    aria-label={`Filter ${label || "options"}`}
                    aria-controls={listboxId}
                    aria-autocomplete="list"
                    className={cn(controlClassName, "h-9 pl-9 pr-8")}
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuery("");
                        searchRef.current?.focus();
                      }}
                      className="absolute right-3 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-control text-muted-foreground hover:bg-muted hover:text-foreground"
                      aria-label="Clear filter"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              )}

              <div
                id={listboxId}
                role="listbox"
                aria-label={label || ariaLabel || placeholder}
                aria-busy={loading || undefined}
                className="max-h-[280px] overflow-y-auto p-1 scrollbar-thin"
              >
                {loading ? (
                  <div className="flex items-center justify-center gap-2 px-3 py-6 text-sm text-muted-foreground">
                    <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-border border-t-foreground" />
                    Loading options…
                  </div>
                ) : filteredOptions.length === 0 ? (
                  <p className="px-3 py-6 text-center text-sm text-muted-foreground">
                    {resolvedEmptyMessage}
                  </p>
                ) : (
                  filteredOptions.map((option, index) => {
                    const isSelected = option.value === selectedValue;
                    const isActive = index === activeIndex;
                    const showGroup =
                      Boolean(option.group) && option.group !== filteredOptions[index - 1]?.group;
                    return (
                      <React.Fragment key={`${option.value}-${index}`}>
                        {showGroup && (
                          <p className="px-2 pb-1 pt-2 text-overline">{option.group}</p>
                        )}
                        <button
                          ref={(node) => {
                            optionRefs.current[index] = node;
                          }}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          disabled={option.disabled}
                          onMouseEnter={() => setActiveIndex(index)}
                          onClick={() => chooseOption(option)}
                          className={cn(
                            "my-0.5 flex min-h-[38px] w-full cursor-pointer items-center justify-between gap-3 rounded-control px-2 py-1.5 text-left text-sm transition-colors",
                            isSelected
                              ? "bg-accent font-medium text-accent-foreground"
                              : "text-foreground hover:bg-muted",
                            isActive && !isSelected && !option.disabled && "bg-muted",
                            option.disabled && "cursor-not-allowed opacity-50",
                          )}
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block truncate">{option.label}</span>
                            {option.description && (
                              <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                                {option.description}
                              </span>
                            )}
                          </span>
                          {isSelected && <Check className="h-4 w-4 shrink-0 text-primary" />}
                        </button>
                      </React.Fragment>
                    );
                  })
                )}
              </div>
            </div>
          </div>,
          document.body,
        )
      : null;

    return (
      <Field
        label={label}
        required={required}
        error={error}
        helperText={helperText}
        htmlFor={selectId}
        className={containerClassName || className}
      >
        {({ describedBy, invalid, required: isRequired }) => (
          <>
            {name && <input type="hidden" name={name} value={selectedValue} />}
            <div className="relative w-full">
              {leftIcon && (
                <span className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-muted-foreground">
                  {leftIcon}
                </span>
              )}
              <button
                ref={triggerRef}
                id={selectId}
                type="button"
                role="combobox"
                aria-haspopup="listbox"
                aria-expanded={open}
                aria-controls={listboxId}
                aria-labelledby={ariaLabelledBy}
                aria-describedby={ariaDescribedBy || describedBy}
                aria-label={!label ? ariaLabel || placeholder : undefined}
                aria-required={isRequired || undefined}
                aria-invalid={invalid || undefined}
                aria-busy={loading || undefined}
                disabled={isDisabled}
                onClick={() => setOpen((current) => !current)}
                onKeyDown={handleTriggerKeyDown}
                tabIndex={tabIndex}
                title={title}
                className={cn(
                  controlClassName,
                  controlHeightClassName,
                  "flex w-full cursor-pointer items-center gap-2 py-2 pl-3 pr-9 text-left",
                  leftIcon && "pl-9",
                  !selectedValue && "text-muted-foreground",
                  error && controlErrorClassName,
                  containerClassName ? className : undefined,
                )}
              >
                <span className="min-w-0 flex-1 truncate">
                  {loading ? "Loading options…" : displayText}
                </span>
                {loading ? (
                  <span className="absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin rounded-full border-2 border-border border-t-foreground" />
                ) : (
                  <ChevronDown
                    className={cn(
                      "absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground transition-transform",
                      open && "rotate-180",
                    )}
                  />
                )}
              </button>
            </div>
            {panel}
          </>
        )}
      </Field>
    );
  },
);

Select.displayName = "Select";
