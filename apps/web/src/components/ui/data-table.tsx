"use client";

import React, { useEffect, useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import {
  SortDirection,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
} from "./table";
import { Pagination } from "./pagination";
import { SearchField } from "./search-field";
import { EmptyState } from "./empty-state";
import { SkeletonTable } from "./loading-state";

/**
 * DataTable - the standard way to present a list of records.
 *
 * Handles the parts every list needs and that pages otherwise re-implement:
 * column definition, sorting, search, pagination, loading, empty and error
 * states, a trailing action column, and a stacked layout for narrow screens.
 *
 * Sorting, search and pagination are client-side by default. For server-driven
 * lists pass `pagination` and leave `data` as the current page - the component
 * then renders exactly what it is given.
 */

export interface DataTableColumn<T> {
  /** Stable identifier, also used as the React key and the sort key. */
  key: string;
  header: React.ReactNode;
  /** Cell renderer. Falls back to the raw `row[key]` value. */
  cell?: (row: T, rowIndex: number) => React.ReactNode;
  /**
   * Value used for sorting and searching. Required for a column to be
   * sortable when `cell` is a custom renderer.
   */
  accessor?: (row: T) => unknown;
  sortable?: boolean;
  align?: "left" | "center" | "right";
  /** Hide the column below this breakpoint to keep narrow screens readable. */
  hideBelow?: "sm" | "md" | "lg" | "xl";
  /** Exclude this column from the search index. */
  searchable?: boolean;
  className?: string;
  headerClassName?: string;
}

export interface DataTableEmptyState {
  title: string;
  description?: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
}

export interface DataTableProps<T> {
  data: T[];
  columns: DataTableColumn<T>[];
  getRowId?: (row: T, index: number) => string;
  isLoading?: boolean;
  /** Skeleton row count while loading. */
  loadingRows?: number;
  error?: string | null;
  empty?: DataTableEmptyState;
  /** Enable the client-side search box. */
  searchable?: boolean;
  searchPlaceholder?: string;
  /** Controls rendered after the search box: filters, bulk actions, exports. */
  toolbar?: React.ReactNode;
  /** Client-side page size. Ignored when `pagination` is supplied. */
  pageSize?: number;
  pageSizeOptions?: number[];
  /** Server-driven pagination. When set, `data` must already be one page. */
  pagination?: {
    page: number;
    pageSize: number;
    total: number;
    onPageChange: (page: number) => void;
    onPageSizeChange?: (pageSize: number) => void;
  };
  onRowClick?: (row: T) => void;
  /** Renders a trailing action column. */
  rowActions?: (row: T) => React.ReactNode;
  /** `cards` stacks each row as a label/value block below `md`. */
  mobileLayout?: "scroll" | "cards";
  density?: "comfortable" | "compact";
  /** Accessible name for the table. */
  caption?: string;
  className?: string;
}

const HIDE_BELOW: Record<NonNullable<DataTableColumn<unknown>["hideBelow"]>, string> = {
  sm: "hidden sm:table-cell",
  md: "hidden md:table-cell",
  lg: "hidden lg:table-cell",
  xl: "hidden xl:table-cell",
};

function toComparable(value: unknown): number | string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number") return Number.isNaN(value) ? null : value;
  if (typeof value === "boolean") return value ? 1 : 0;
  return String(value);
}

function compare(a: unknown, b: unknown): number {
  const left = toComparable(a);
  const right = toComparable(b);
  if (left === null && right === null) return 0;
  // Nulls always sort last so empty cells do not crowd the top of a list.
  if (left === null) return 1;
  if (right === null) return -1;
  if (typeof left === "number" && typeof right === "number") return left - right;
  return String(left).localeCompare(String(right), undefined, { numeric: true, sensitivity: "base" });
}

export function DataTable<T>({
  data,
  columns,
  getRowId,
  isLoading = false,
  loadingRows = 5,
  error,
  empty,
  searchable = false,
  searchPlaceholder = "Search records…",
  toolbar,
  pageSize: initialPageSize = 25,
  pageSizeOptions = [10, 25, 50, 100],
  pagination,
  onRowClick,
  rowActions,
  mobileLayout = "scroll",
  density = "comfortable",
  caption,
  className,
}: DataTableProps<T>) {
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDirection, setSortDirection] = useState<SortDirection>("asc");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(initialPageSize);

  const columnByKey = useMemo(
    () => new Map(columns.map((column) => [column.key, column])),
    [columns]
  );

  const readValue = (row: T, column: DataTableColumn<T>): unknown => {
    if (column.accessor) return column.accessor(row);
    return (row as Record<string, unknown>)[column.key];
  };

  const searched = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return data;
    return data.filter((row) =>
      columns.some((column) => {
        if (column.searchable === false) return false;
        const value = readValue(row, column);
        if (value === null || value === undefined) return false;
        return String(value).toLowerCase().includes(needle);
      })
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, columns, query]);

  const sorted = useMemo(() => {
    if (!sortKey) return searched;
    const column = columnByKey.get(sortKey);
    if (!column) return searched;
    const factor = sortDirection === "asc" ? 1 : -1;
    return [...searched].sort((a, b) => compare(readValue(a, column), readValue(b, column)) * factor);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searched, sortKey, sortDirection, columnByKey]);

  // A new search or a shrinking result set must not leave the viewer stranded
  // on a page that no longer exists.
  useEffect(() => {
    setPage(1);
  }, [query, data.length]);

  const total = pagination ? pagination.total : sorted.length;
  const visibleRows = pagination
    ? sorted
    : sorted.slice((page - 1) * pageSize, page * pageSize);

  function toggleSort(key: string) {
    if (sortKey !== key) {
      setSortKey(key);
      setSortDirection("asc");
      return;
    }
    if (sortDirection === "asc") {
      setSortDirection("desc");
      return;
    }
    setSortKey(null);
  }

  const colSpan = columns.length + (rowActions ? 1 : 0);
  const showToolbar = searchable || toolbar;

  if (isLoading) {
    return <SkeletonTable rows={loadingRows} />;
  }

  const emptyState = empty ?? {
    title: "No records yet",
    description: "Records will appear here once they are created.",
  };

  return (
    <div className={cn("flex w-full flex-col gap-3", className)}>
      {showToolbar && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          {searchable ? (
            <SearchField
              value={query}
              onValueChange={setQuery}
              placeholder={searchPlaceholder}
              containerClassName="sm:max-w-xs"
              aria-label={searchPlaceholder}
            />
          ) : (
            <span />
          )}
          {toolbar && <div className="flex flex-wrap items-center gap-2">{toolbar}</div>}
        </div>
      )}

      {error ? (
        <div
          role="alert"
          className="rounded-surface border border-destructive/30 bg-destructive/5 px-4 py-8 text-center"
        >
          <p className="text-sm font-medium text-destructive">Could not load these records</p>
          <p className="mt-1 text-sm text-muted-foreground">{error}</p>
        </div>
      ) : visibleRows.length === 0 ? (
        <div className="rounded-surface border border-border bg-card">
          <EmptyState
            title={query.trim() ? "No matching records" : emptyState.title}
            description={
              query.trim()
                ? `Nothing matched "${query.trim()}". Try a different search.`
                : (emptyState.description ?? "")
            }
            icon={emptyState.icon}
            actionButton={query.trim() ? undefined : emptyState.action}
          />
        </div>
      ) : (
        <>
          {/* Table view */}
          <TableContainer className={cn(mobileLayout === "cards" && "hidden md:block")}>
            <Table>
              {caption && <caption className="sr-only">{caption}</caption>}
              <TableHeader>
                <tr>
                  {columns.map((column) => (
                    <TableHead
                      key={column.key}
                      align={column.align}
                      sortDirection={sortKey === column.key ? sortDirection : null}
                      onSort={
                        column.sortable && (column.accessor || !column.cell)
                          ? () => toggleSort(column.key)
                          : undefined
                      }
                      className={cn(
                        column.hideBelow && HIDE_BELOW[column.hideBelow],
                        column.headerClassName
                      )}
                    >
                      {column.header}
                    </TableHead>
                  ))}
                  {rowActions && (
                    <TableHead align="right" className="w-px">
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  )}
                </tr>
              </TableHeader>
              <TableBody>
                {visibleRows.map((row, index) => (
                  <TableRow
                    key={getRowId ? getRowId(row, index) : index}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                  >
                    {columns.map((column) => (
                      <TableCell
                        key={column.key}
                        align={column.align}
                        density={density}
                        className={cn(
                          column.hideBelow && HIDE_BELOW[column.hideBelow],
                          column.className
                        )}
                      >
                        {column.cell
                          ? column.cell(row, index)
                          : String(readValue(row, column) ?? "-")}
                      </TableCell>
                    ))}
                    {rowActions && (
                      <TableCell align="right" density={density} className="w-px">
                        {rowActions(row)}
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>

          {/* Stacked view for narrow screens */}
          {mobileLayout === "cards" && (
            <ul className="flex flex-col gap-2 md:hidden">
              {visibleRows.map((row, index) => (
                <li
                  key={getRowId ? getRowId(row, index) : index}
                  className={cn(
                    "rounded-surface border border-border bg-card p-4",
                    onRowClick && "cursor-pointer transition-colors hover:border-warm-300"
                  )}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                >
                  <dl className="grid grid-cols-1 gap-2">
                    {columns
                      .filter((column) => !column.hideBelow)
                      .map((column, columnIndex) => (
                        <div
                          key={column.key}
                          className={cn(
                            "flex items-baseline justify-between gap-4",
                            columnIndex === 0 && "flex-col items-start gap-0.5"
                          )}
                        >
                          <dt className="text-overline">{column.header}</dt>
                          <dd className="min-w-0 text-sm text-foreground">
                            {column.cell
                              ? column.cell(row, index)
                              : String(readValue(row, column) ?? "-")}
                          </dd>
                        </div>
                      ))}
                  </dl>
                  {rowActions && (
                    <div className="mt-3 flex justify-end border-t border-border pt-3">
                      {rowActions(row)}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {(pagination || sorted.length > pageSize) && total > 0 && (
        <Pagination
          page={pagination ? pagination.page : page}
          pageSize={pagination ? pagination.pageSize : pageSize}
          total={total}
          onPageChange={pagination ? pagination.onPageChange : setPage}
          onPageSizeChange={
            pagination?.onPageSizeChange
              ? pagination.onPageSizeChange
              : (next) => {
                  setPageSize(next);
                  setPage(1);
                }
          }
          pageSizeOptions={pageSizeOptions}
          isLoading={isLoading}
        />
      )}
    </div>
  );
}
