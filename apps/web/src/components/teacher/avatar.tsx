'use client';

import React, { useRef, useState } from 'react';
import { Camera, Loader2, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { initialsOf } from '@/lib/image';
import { uploadFileToStorage } from '@/lib/storage';

export function TeacherAvatar({
  photoUrl,
  firstName,
  lastName,
  size = 64,
  className,
}: {
  photoUrl?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  size?: number;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'shrink-0 overflow-hidden rounded-2xl bg-forest-800 text-ivory-50 ring-1 ring-warm-200',
        'flex items-center justify-center font-bold',
        className,
      )}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.34) }}
    >
      {photoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photoUrl} alt={`${firstName || ''} ${lastName || ''}`.trim()} className="h-full w-full object-cover" />
      ) : (
        <span>{initialsOf(firstName, lastName)}</span>
      )}
    </div>
  );
}

/**
 * Round photo control with camera overlay. The parent owns the value; this
 * component uploads the picked file directly to R2 and reports the asset id.
 */
export function AvatarUploader({
  photoUrl,
  firstName,
  lastName,
  onChange,
  purpose = 'TEACHER_PHOTO',
  disabled = false,
  size = 96,
  label = 'Change photo',
}: {
  photoUrl?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  purpose?: string;
  onChange: (photoAssetId: string | null, photoUrl: string | null) => Promise<void> | void;
  disabled?: boolean;
  size?: number;
  label?: string;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setError('');
    setBusy(true);
    try {
      const uploaded = await uploadFileToStorage(file, { purpose });
      await onChange(uploaded.assetId, uploaded.url);
    } catch (err: any) {
      setError(err?.message || 'Could not use that photo.');
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  return (
    <div className="inline-flex flex-col items-start gap-1.5">
      <div className="group relative" style={{ width: size, height: size }}>
        <TeacherAvatar
          photoUrl={photoUrl}
          firstName={firstName}
          lastName={lastName}
          size={size}
          className="rounded-full"
        />
        {!disabled && (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={busy}
            aria-label={label}
            className="absolute inset-0 flex items-center justify-center rounded-full bg-charcoal-900/55 text-ivory-50 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
          >
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Camera className="h-5 w-5" />}
          </button>
        )}
      </div>
      {!disabled && (
        <div className="flex items-center gap-2 text-[11px] font-semibold">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="text-forest-700 hover:underline"
          >
            {photoUrl ? 'Change photo' : 'Add photo'}
          </button>
          {photoUrl && (
            <button
              type="button"
              onClick={() => onChange(null, null)}
              className="inline-flex items-center gap-1 text-warm-500 hover:text-danger-600"
            >
              <Trash2 className="h-3 w-3" /> Remove
            </button>
          )}
        </div>
      )}
      {error && <p className="max-w-[180px] text-[11px] font-medium text-danger-600">{error}</p>}
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(event) => handleFile(event.target.files?.[0])}
      />
    </div>
  );
}
