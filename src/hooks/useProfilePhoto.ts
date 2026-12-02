import { useEffect, useState } from "react";
import type { PersonRecord } from "../types";

/** Edge of the square thumbnails kept in memory, in pixels (sharp up to an 80 px avatar on retina). */
const THUMBNAIL_SIZE = 160;
/** Photos fetched from the desktop process at the same time. */
const MAX_CONCURRENT = 3;

/** Thumbnail data URL per photo reference; null means "no photo" and is not retried. */
const cache = new Map<string, string | null>();
const inFlight = new Map<string, Promise<string | null>>();
const waiting: Array<() => void> = [];
let running = 0;

function photoKey(person: PersonRecord): string | null {
  return person.profilePhotoPath || person.profilePhotoUrl || null;
}

/** Runs `task` once a slot is free, so a long list does not fire hundreds of downloads at once. */
function enqueue<T>(task: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const run = () => {
      running += 1;
      task()
        .then(resolve, reject)
        .finally(() => {
          running -= 1;
          waiting.shift()?.();
        });
    };
    if (running < MAX_CONCURRENT) run();
    else waiting.push(run);
  });
}

/** Square, centre-cropped JPEG thumbnail of an image, as a data URL. */
function toThumbnail(dataUrl: string): Promise<string | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => {
      const side = Math.min(image.naturalWidth, image.naturalHeight);
      const canvas = document.createElement("canvas");
      canvas.width = THUMBNAIL_SIZE;
      canvas.height = THUMBNAIL_SIZE;
      const context = canvas.getContext("2d");
      if (!context || side === 0) {
        resolve(null);
        return;
      }
      context.drawImage(
        image,
        (image.naturalWidth - side) / 2,
        (image.naturalHeight - side) / 2,
        side,
        side,
        0,
        0,
        THUMBNAIL_SIZE,
        THUMBNAIL_SIZE
      );
      resolve(canvas.toDataURL("image/jpeg", 0.82));
    };
    image.onerror = () => resolve(null);
    image.src = dataUrl;
  });
}

function loadThumbnail(person: PersonRecord, key: string): Promise<string | null> {
  const existing = inFlight.get(key);
  if (existing) return existing;
  const promise = enqueue(async () => {
    const fetchPhoto = window.electronAPI?.firebaseFetchProfilePhoto;
    if (!fetchPhoto) return null;
    try {
      const photo = await fetchPhoto({
        profilePhotoUrl: person.profilePhotoUrl,
        profilePhotoPath: person.profilePhotoPath
      });
      if (!photo?.base64) return null;
      return await toThumbnail(`data:${photo.mimeType || "image/jpeg"};base64,${photo.base64}`);
    } catch {
      // A missing or unreadable photo falls back to the initials.
      return null;
    }
  }).then((thumbnail) => {
    cache.set(key, thumbnail);
    inFlight.delete(key);
    return thumbnail;
  });
  inFlight.set(key, promise);
  return promise;
}

/** Forgets every thumbnail; call when the account or the organisation changes. */
export function clearPhotoCache(): void {
  cache.clear();
  inFlight.clear();
}

/**
 * Thumbnail of a person's NoctuList profile photo, or null while loading and when there is none.
 * Nothing is fetched until `enabled` is true (for example, once the avatar scrolls into view).
 */
export function useProfilePhoto(person: PersonRecord, enabled: boolean): string | null {
  const key = photoKey(person);
  const [loaded, setLoaded] = useState<{ key: string; src: string | null } | null>(null);

  useEffect(() => {
    if (!enabled || !key || cache.has(key)) return;
    let cancelled = false;
    void loadThumbnail(person, key).then((src) => {
      if (!cancelled) setLoaded({ key, src });
    });
    return () => {
      cancelled = true;
    };
    // The photo reference identifies the image; other fields of `person` do not matter here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, key]);

  if (!key) return null;
  if (cache.has(key)) return cache.get(key) ?? null;
  return loaded?.key === key ? loaded.src : null;
}
