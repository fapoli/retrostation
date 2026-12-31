import type { System } from '../shared.ts';

const photos = new Map<string, HTMLImageElement>();

export const photoOf = (system: System): string => `assets/consoles/photos/${system.id}.webp`;

/** Loads the photos of the consoles, and keeps them ready to be shown. */
export function loadPhotos(systems: System[]): void {
  for (const system of systems) {
    if (photos.has(system.id)) continue;
    const photo = new Image();
    photo.src = photoOf(system);
    photos.set(system.id, photo);
    photo.decode().catch(() => photos.delete(system.id));
  }
}
