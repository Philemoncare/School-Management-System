import { apiFetch, ApiError } from '@/lib/api/client';

export interface StorageUploadResult {
  assetId: string;
  /** Display URL (CDN for public assets, short-lived signed URL otherwise). */
  url: string;
  downloadUrl?: string | null;
  asset: any;
}

interface InitUploadResponse {
  assetId: string;
  uploadUrl: string;
  method: 'PUT';
  headers?: Record<string, string>;
  expiresAt?: string;
}

/**
 * Upload a file directly from the browser to Cloudflare R2 using a short-lived
 * presigned URL. Only the tiny init/complete calls go through the SchooMA API;
 * the file bytes never traverse the application server.
 */
export async function uploadFileToStorage(
  file: File,
  options: {
    purpose: string;
    replacesAssetId?: string;
    signal?: AbortSignal;
  },
): Promise<StorageUploadResult> {
  if (!file || !file.size) {
    throw new ApiError('Choose a non-empty file to upload.', 400, 'EMPTY_FILE');
  }
  const mimeType = (file.type || 'application/octet-stream').trim();
  const init = await apiFetch('/storage/uploads/init', {
    method: 'POST',
    body: JSON.stringify({
      purpose: options.purpose,
      fileName: file.name || 'upload',
      mimeType,
      sizeBytes: file.size,
      ...(options.replacesAssetId ? { replacesAssetId: options.replacesAssetId } : {}),
    }),
  }) as InitUploadResponse;

  if (!init?.assetId || !init?.uploadUrl) {
    throw new ApiError('The storage service did not return an upload URL.', 500, 'UPLOAD_INIT_FAILED');
  }

  const uploadUrl =
    typeof window !== 'undefined'
      ? new URL(init.uploadUrl, window.location.origin).toString()
      : init.uploadUrl;

  // Direct PUT to object storage: omit cookies and API auth headers so the
  // browser never leaks SchooMA credentials to the storage origin.
  let putResponse: Response;
  try {
    putResponse = await fetch(uploadUrl, {
      method: init.method || 'PUT',
      headers: init.headers || { 'Content-Type': mimeType },
      body: file,
      credentials: 'omit',
      signal: options.signal,
    });
  } catch (err: any) {
    throw new ApiError(
      err?.name === 'AbortError'
        ? 'Upload cancelled.'
        : 'Could not upload the file to storage. Check your connection and try again.',
      0,
      'NETWORK_ERROR',
    );
  }
  if (!putResponse.ok) {
    throw new ApiError(
      `Upload failed (${putResponse.status}). Please try again.`,
      putResponse.status,
      'UPLOAD_FAILED',
    );
  }

  const completed = await apiFetch(`/storage/uploads/${encodeURIComponent(init.assetId)}/complete`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
  const asset = completed?.asset ?? completed;
  return {
    assetId: init.assetId,
    url: String(asset?.url || ''),
    downloadUrl: asset?.downloadUrl ?? null,
    asset,
  };
}
