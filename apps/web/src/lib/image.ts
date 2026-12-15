/**
 * Reads an image file, downscales it to a square thumbnail and returns a JPEG
 * data URL. Keeping avatars small means they can live in the existing text
 * columns (School.logo, Teacher.photoUrl) without an upload service.
 */
export async function fileToDataUrl(
  file: File,
  options: { maxSize?: number; quality?: number } = {},
): Promise<string> {
  const { maxSize = 320, quality = 0.82 } = options;
  if (!file.type.startsWith('image/')) {
    throw new Error('Choose an image file (PNG, JPG or WebP).');
  }
  if (file.size > 8 * 1024 * 1024) {
    throw new Error('That image is larger than 8 MB. Please choose a smaller one.');
  }

  const source = await readAsDataUrl(file);
  const image = await loadImage(source);
  const side = Math.min(image.width, image.height);
  const canvas = document.createElement('canvas');
  canvas.width = maxSize;
  canvas.height = maxSize;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not prepare this image.');
  // White background so transparent PNGs do not turn black in JPEG.
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, maxSize, maxSize);
  context.drawImage(
    image,
    (image.width - side) / 2,
    (image.height - side) / 2,
    side,
    side,
    0,
    0,
    maxSize,
    maxSize,
  );
  return canvas.toDataURL('image/jpeg', quality);
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read that file.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('That file is not a valid image.'));
    image.src = src;
  });
}

export function initialsOf(first?: string | null, last?: string | null): string {
  const value = `${first || ''} ${last || ''}`.trim();
  if (!value) return '?';
  return value
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');
}

/**
 * Reads a wide image (for example a school building photograph), preserves its
 * aspect ratio, downscales it to a sensible width for web backgrounds and
 * returns a JPEG data URL stored on the school record.
 */
export async function backgroundToDataUrl(
  file: File,
  options: { maxWidth?: number; maxHeight?: number; quality?: number } = {},
): Promise<string> {
  const { maxWidth = 1600, maxHeight = 1000, quality = 0.76 } = options;
  if (!file.type.startsWith('image/')) {
    throw new Error('Choose an image file (PNG, JPG or WebP).');
  }
  if (file.size > 8 * 1024 * 1024) {
    throw new Error('That image is larger than 8 MB. Please choose a smaller one.');
  }

  const source = await readAsDataUrl(file);
  const image = await loadImage(source);
  const scale = Math.min(1, maxWidth / image.width, maxHeight / image.height);
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not prepare this image.');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', quality);
}
