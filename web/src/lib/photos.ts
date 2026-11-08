import { useEffect, useState } from 'react';
import { fetchBlob } from './api';

// Profile photos are private: the browser fetches them with the sign-in token and shows them from
// memory. One fetch per person and photo version.

const cache = new Map<string, Promise<string | null>>();

function load(userId: string, version: string): Promise<string | null> {
  const key = `${userId}:${version}`;
  let p = cache.get(key);
  if (!p) {
    p = fetchBlob(`people/${userId}/photo`).then(
      (b) => URL.createObjectURL(b),
      () => null,
    );
    cache.set(key, p);
  }
  return p;
}

/** An object URL for the person's photo, or null while loading or when there is none. */
export function usePhoto(userId: string | null | undefined, version: string | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setUrl(null);
    if (userId && version) void load(userId, version).then((u) => live && setUrl(u));
    return () => {
      live = false;
    };
  }, [userId, version]);
  return url;
}

/** A square JPEG of at most 512 px, so uploads stay small. */
export async function shrinkPhoto(file: File): Promise<Blob> {
  const img = await createImageBitmap(file);
  const side = Math.min(img.width, img.height);
  const size = Math.min(512, side);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  // Centre crop to a square.
  ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not read that image'))), 'image/jpeg', 0.85),
  );
}
