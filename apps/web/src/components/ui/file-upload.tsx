"use client";

import React, { useId, useRef, useState } from "react";
import { Upload, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Field } from "./field";

export interface FileUploadProps {
  label?: React.ReactNode;
  /** Comma-separated accept list, e.g. `image/*,.pdf`. */
  accept?: string;
  multiple?: boolean;
  /** Largest accepted file, in bytes. */
  maxSize?: number;
  disabled?: boolean;
  required?: boolean;
  error?: string;
  helperText?: React.ReactNode;
  /** Called with the current selection whenever it changes. */
  onFilesChange?: (files: File[]) => void;
  className?: string;
}

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * File selection with drag-and-drop, validation feedback and a removable
 * file list. It owns no upload logic: the page decides what to do with the
 * files it receives.
 */
export function FileUpload({
  label,
  accept,
  multiple = false,
  maxSize,
  disabled = false,
  required,
  error,
  helperText,
  onFilesChange,
  className,
}: FileUploadProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [rejection, setRejection] = useState<string | null>(null);

  const commit = (next: File[]) => {
    setFiles(next);
    onFilesChange?.(next);
  };

  const handleSelection = (incoming: FileList | null) => {
    if (!incoming || incoming.length === 0) return;
    const candidates = Array.from(incoming);

    const tooLarge = maxSize ? candidates.find((file) => file.size > maxSize) : undefined;
    if (tooLarge) {
      setRejection(`${tooLarge.name} is larger than ${formatSize(maxSize!)}.`);
      return;
    }

    setRejection(null);
    commit(multiple ? [...files, ...candidates] : candidates.slice(0, 1));
  };

  const removeAt = (index: number) => {
    setRejection(null);
    commit(files.filter((_, position) => position !== index));
  };

  const message = error || rejection || undefined;

  return (
    <Field
      label={label}
      required={required}
      error={message}
      helperText={helperText}
      htmlFor={inputId}
    >
      {({ id, describedBy, invalid, required: isRequired }) => (
        <div className={className}>
          <div
            onDragOver={(event) => {
              event.preventDefault();
              if (!disabled) setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setIsDragging(false);
              if (!disabled) handleSelection(event.dataTransfer.files);
            }}
            className={cn(
              "flex flex-col items-center justify-center gap-1 rounded-control border border-dashed border-input bg-card px-4 py-6 text-center transition-colors",
              isDragging && "border-ring bg-muted",
              invalid && "border-destructive",
              disabled && "opacity-60"
            )}
          >
            <Upload className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
            <p className="text-sm text-foreground">
              <button
                type="button"
                disabled={disabled}
                onClick={() => inputRef.current?.click()}
                className="font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/40"
              >
                Choose {multiple ? "files" : "a file"}
              </button>{" "}
              or drag and drop
            </p>
            {accept && (
              <p className="text-xs text-muted-foreground">Accepted: {accept}</p>
            )}
            {maxSize && (
              <p className="text-xs text-muted-foreground">Up to {formatSize(maxSize)}</p>
            )}

            <input
              ref={inputRef}
              id={id}
              type="file"
              accept={accept}
              multiple={multiple}
              disabled={disabled}
              required={isRequired}
              aria-required={isRequired || undefined}
              aria-invalid={invalid || undefined}
              aria-describedby={describedBy}
              onChange={(event) => {
                handleSelection(event.target.files);
                event.target.value = "";
              }}
              className="sr-only"
            />
          </div>

          {files.length > 0 && (
            <ul className="mt-2 space-y-1">
              {files.map((file, index) => (
                <li
                  key={`${file.name}-${index}`}
                  className="flex items-center justify-between gap-3 rounded-control border border-border bg-muted px-3 py-2"
                >
                  <span className="min-w-0 truncate text-sm text-foreground">
                    {file.name}
                    <span className="ml-2 text-xs text-muted-foreground">
                      {formatSize(file.size)}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => removeAt(index)}
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-control text-muted-foreground transition-colors hover:bg-card hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/40"
                    aria-label={`Remove ${file.name}`}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Field>
  );
}
