"use client";

import React, { useId } from "react";
import { ChevronLeft, ChevronRight, MoreHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";
import { Select } from "./input";

/**
 * Pagination control.
 *
 * Works for both client-side tables (pass the computed slice) and server-driven
 * lists (pass the totals from the API). On narrow screens the page numbers
 * collapse to a "Page X of Y" label so the control never wraps onto two lines.
 */

export interface PaginationProps {
  /** 1-based current page. */
  page: number;
  pageSize: number;
  /** Total number of records, not pages. */
  total: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
  pageSizeOptions?: number[];
  /** Disables the control while a new page is loading. */
  isLoading?: boolean;
  className?: string;
  /** Hide the "Showing x-y of z" summary. */
  hideSummary?: boolean;
}

function buildPages(current: number, last: number): Array<number | "gap"> {
  if (last <= 7) return Array.from({ length: last }, (_, i) => i + 1);

  const pages: Array<number | "gap"> = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(last - 1, current + 1);

  if (start > 2) pages.push("gap");
  for (let page = start; page <= end; page += 1) pages.push(page);
  if (end < last - 1) pages.push("gap");

  pages.push(last);
  return pages;
}

export function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 25, 50, 100],
  isLoading = false,
  className,
  hideSummary = false,
}: PaginationProps) {
  const lastPage = Math.max(1, Math.ceil(total / Math.max(1, pageSize)));
  const safePage = Math.min(Math.max(1, page), lastPage);
  const from = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const to = Math.min(total, safePage * pageSize);
  const pages = buildPages(safePage, lastPage);
  const pageSizeId = useId();

  const navButtonClass =
    "inline-flex h-9 items-center justify-center gap-1 rounded-control border border-input bg-card px-3 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/40 disabled:pointer-events-none disabled:opacity-50";

  return (
    <nav
      aria-label="Pagination"
      className={cn(
        "flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between",
        className
      )}
    >
      <div className="flex items-center gap-3">
        {!hideSummary && (
          <p className="text-sm text-muted-foreground">
            {total === 0 ? (
              "No results"
            ) : (
              <>
                Showing <span className="font-medium text-foreground">{from}</span>-
                <span className="font-medium text-foreground">{to}</span> of{" "}
                <span className="font-medium text-foreground">{total}</span>
              </>
            )}
          </p>
        )}

        {onPageSizeChange && (
          <div className="hidden items-center gap-2 sm:flex">
            <label htmlFor={pageSizeId} className="text-sm text-muted-foreground">
              Rows
            </label>
            <Select
              id={pageSizeId}
              className="h-9 w-20"
              value={String(pageSize)}
              onChange={(event) => onPageSizeChange(Number(event.target.value))}
              options={pageSizeOptions.map((size) => ({
                value: String(size),
                label: String(size),
              }))}
              aria-label="Rows per page"
            />
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 sm:justify-end">
        <button
          type="button"
          className={navButtonClass}
          onClick={() => onPageChange(safePage - 1)}
          disabled={safePage <= 1 || isLoading}
          aria-label="Previous page"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">Previous</span>
        </button>

        <span className="text-sm text-muted-foreground sm:hidden">
          Page <span className="font-medium text-foreground">{safePage}</span> of{" "}
          <span className="font-medium text-foreground">{lastPage}</span>
        </span>

        <ul className="hidden items-center gap-1 sm:flex">
          {pages.map((entry, index) =>
            entry === "gap" ? (
              <li key={`gap-${index}`} aria-hidden="true" className="px-1 text-muted-foreground">
                <MoreHorizontal className="h-4 w-4" />
              </li>
            ) : (
              <li key={entry}>
                <button
                  type="button"
                  onClick={() => onPageChange(entry)}
                  disabled={isLoading}
                  aria-current={entry === safePage ? "page" : undefined}
                  className={cn(
                    "inline-flex h-9 min-w-9 items-center justify-center rounded-control px-2 text-sm font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/40 disabled:pointer-events-none disabled:opacity-50",
                    entry === safePage
                      ? "bg-primary text-primary-foreground"
                      : "text-foreground hover:bg-muted"
                  )}
                >
                  {entry}
                </button>
              </li>
            ),
          )}
        </ul>

        <button
          type="button"
          className={navButtonClass}
          onClick={() => onPageChange(safePage + 1)}
          disabled={safePage >= lastPage || isLoading}
          aria-label="Next page"
        >
          <span className="hidden sm:inline">Next</span>
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </nav>
  );
}
