"use client";

import React, { ReactNode } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Table primitives.
 *
 * The standard is: 40px header row, 44px body rows (`compact` = 36px),
 * 16px horizontal cell padding, a muted header with sentence-case labels, and
 * a hairline row divider. Sortable headers are real buttons with aria-sort so
 * the sort state is announced.
 */

export type SortDirection = "asc" | "desc";

export function TableContainer({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "relative w-full overflow-x-auto rounded-surface border border-border bg-card scrollbar-thin",
        className
      )}
    >
      {children}
    </div>
  );
}

export function Table({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <table className={cn("w-full caption-bottom border-collapse text-left text-sm", className)}>
      {children}
    </table>
  );
}

export function TableHeader({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <thead className={cn("border-b border-border bg-muted/60 [&_tr]:border-b-0", className)}>
      {children}
    </thead>
  );
}

export interface TableHeadProps extends React.ThHTMLAttributes<HTMLTableCellElement> {
  children?: ReactNode;
  /** Supply to make the header a sort control. */
  sortDirection?: SortDirection | null;
  onSort?: () => void;
  align?: "left" | "center" | "right";
}

export function TableHead({
  children,
  className,
  colSpan,
  rowSpan,
  sortDirection,
  onSort,
  align = "left",
  ...props
}: TableHeadProps) {
  const alignment =
    align === "right" ? "text-right" : align === "center" ? "text-center" : "text-left";

  return (
    <th
      scope="col"
      aria-sort={
        sortDirection === "asc"
          ? "ascending"
          : sortDirection === "desc"
            ? "descending"
            : onSort
              ? "none"
              : undefined
      }
      className={cn(
        "h-10 select-none whitespace-nowrap px-4 align-middle text-xs font-semibold text-muted-foreground",
        alignment,
        className
      )}
      colSpan={colSpan}
      rowSpan={rowSpan}
      {...props}
    >
      {onSort ? (
        <button
          type="button"
          onClick={onSort}
          className={cn(
            "group -mx-1 inline-flex items-center gap-1.5 rounded-control px-1 py-1 transition-colors hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/40",
            sortDirection && "text-foreground"
          )}
        >
          {children}
          {sortDirection === "asc" ? (
            <ArrowUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          ) : sortDirection === "desc" ? (
            <ArrowDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <ArrowUpDown
              className="h-3.5 w-3.5 shrink-0 opacity-40 transition-opacity group-hover:opacity-100"
              aria-hidden="true"
            />
          )}
        </button>
      ) : (
        children
      )}
    </th>
  );
}

/**
 * @deprecated Use `TableHead`. Retained because several pages import it.
 */
export function TableHeaderCell({
  children,
  className,
  ...props
}: React.ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      scope="col"
      className={cn(
        "h-10 select-none whitespace-nowrap px-4 text-left align-middle text-xs font-semibold text-muted-foreground",
        className
      )}
      {...props}
    >
      {children}
    </th>
  );
}

export function TableBody({ children, className }: { children: ReactNode; className?: string }) {
  return <tbody className={cn("divide-y divide-border", className)}>{children}</tbody>;
}

export interface TableRowProps {
  children: ReactNode;
  className?: string;
  onClick?: () => void;
  selected?: boolean;
}

export function TableRow({ children, className, onClick, selected }: TableRowProps) {
  return (
    <tr
      onClick={onClick}
      tabIndex={onClick ? 0 : undefined}
      role={onClick ? "button" : undefined}
      onKeyDown={
        onClick
          ? (event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      aria-selected={selected || undefined}
      data-state={selected ? "selected" : undefined}
      className={cn(
        "transition-colors hover:bg-muted/50 data-[state=selected]:bg-muted",
        onClick &&
          "cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/40",
        className
      )}
    >
      {children}
    </tr>
  );
}

export interface TableCellProps extends React.TdHTMLAttributes<HTMLTableCellElement> {
  children?: ReactNode;
  /** `compact` trims the row to 36px for dense reference tables. */
  density?: "comfortable" | "compact";
  align?: "left" | "center" | "right";
}

export function TableCell({
  children,
  className,
  density = "comfortable",
  align = "left",
  ...props
}: TableCellProps) {
  const alignment =
    align === "right" ? "text-right" : align === "center" ? "text-center" : "text-left";

  return (
    <td
      className={cn(
        "px-4 align-middle text-sm text-foreground",
        density === "compact" ? "py-2" : "py-3",
        alignment,
        className
      )}
      {...props}
    >
      {children}
    </td>
  );
}

/** Full-width message row for empty and error states inside a table body. */
export function TableEmptyRow({
  colSpan,
  children,
}: {
  colSpan: number;
  children: ReactNode;
}) {
  return (
    <tr>
      <td colSpan={colSpan} className="px-4 py-12 text-center">
        {children}
      </td>
    </tr>
  );
}
