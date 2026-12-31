import { nativeImage } from 'electron';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import faces from '../../resources/avatars.json' with { type: 'json' };
import type { Avatar } from '../shared.ts';

/** Where the characters come from, all of them from the same game so that they look alike. */
const SOURCE = 'https://www.smashbros.com/assets_v2/img/fighter';
/** Width that looks sharp on a 4K TV. */
const WIDTH = 640;
const AT_ONCE = 6;
/** How long to wait before trying again without internet, in milliseconds. */
const RETRY = 10_000;

type Face = (typeof faces)[number];

/** The square of a picture around a point, which is transparent where there is no picture. */
export function squareAround(
  bitmap: Buffer,
  width: number,
  { x, y, size }: Pick<Face, 'x' | 'y' | 'size'>,
): Buffer {
  const height = bitmap.length / 4 / width;
  const [left, top] = [x - (size >> 1), y - (size >> 1)];
  const [from, to] = [Math.max(0, left), Math.min(width, left + size)];
  const square = Buffer.alloc(size * size * 4);
  for (let row = Math.max(0, top); row < Math.min(height, top + size); row++) {
    const place = ((row - top) * size + from - left) * 4;
    bitmap.copy(square, place, (row * width + from) * 4, (row * width + to) * 4);
  }
  return square;
}

/** The faces to choose from. Their pictures are downloaded, and only the face is kept. */
export class Avatars {
  private dir: string;
  private fetching: Promise<void> | null = null;

  constructor(dir: string) {
    this.dir = dir;
  }

  /** The file of a face, which is another one when its picture or its place changes. */
  private path({ id, file, x, y, size }: Face): string {
    const version = createHash('md5').update([file, x, y, size].join()).digest('hex').slice(0, 8);
    return join(this.dir, `${id}-${version}.png`);
  }

  list(): Avatar[] {
    return faces.map((face) => {
      const path = this.path(face);
      const { id, name, color } = face;
      return { id, name, color, picture: existsSync(path) ? pathToFileURL(path).href : null };
    });
  }

  private async fetch(face: Face): Promise<void> {
    const res = await fetch(`${SOURCE}/${face.file}/main.png`);
    if (!res.ok) throw new Error(`The server said ${res.status}.`);
    const image = nativeImage.createFromBuffer(Buffer.from(await res.arrayBuffer()));
    if (image.isEmpty()) return;
    const { width } = image.getSize();
    const { size } = face;
    const bitmap = squareAround(image.toBitmap(), width, face);
    let square = nativeImage.createFromBitmap(bitmap, { width: size, height: size });
    if (size > WIDTH) square = square.resize({ width: WIDTH, quality: 'best' });
    await mkdir(this.dir, { recursive: true });
    await writeFile(`${this.path(face)}.part`, square.toPNG());
    await rename(`${this.path(face)}.part`, this.path(face));
  }

  /** Deletes the pictures that are not used anymore. */
  private async clean(): Promise<void> {
    const used = new Set(faces.map((face) => this.path(face)));
    for (const file of await readdir(this.dir).catch(() => [])) {
      const path = join(this.dir, file);
      if (!used.has(path)) await rm(path, { force: true });
    }
  }

  /** Downloads the pictures that are missing, and tells when there are new ones. */
  fetchAll(onNew: () => void): void {
    const missing = faces.filter((face) => !existsSync(this.path(face)));
    let failed = false;
    const work = async (): Promise<void> => {
      for (let face = missing.shift(); face; face = missing.shift()) {
        await this.fetch(face).then(onNew, (error: Error) => {
          failed = true;
          console.error(error.message);
        });
      }
    };
    this.fetching ??= Promise.all(Array.from({ length: AT_ONCE }, work))
      .then(() => this.clean())
      .finally(() => {
        this.fetching = null;
        if (failed) setTimeout(() => this.fetchAll(onNew), RETRY).unref();
      });
  }
}
