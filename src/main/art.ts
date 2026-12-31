import { nativeImage, type NativeImage } from 'electron';
import { mkdirSync, readdirSync } from 'node:fs';
import { rename, writeFile } from 'node:fs/promises';
import { join, parse } from 'node:path';
import { pathToFileURL } from 'node:url';
import { imageUrl } from './launchbox.ts';
import { inkOf, lightenBlackShapes } from './logo.ts';

/** Widths that look sharp on a TV without keeping the multi-megabyte originals. */
const WIDTH = { art: 1600, logo: 640 };

/** The logo as it can be read on the dark background. */
export function readable(logo: NativeImage): NativeImage {
  const { width, height } = logo.getSize();
  const pixels = logo.toBitmap();
  if (!lightenBlackShapes(pixels, width, height)) return logo;
  return nativeImage.createFromBitmap(pixels, { width, height });
}

/** The logo without the empty border that some have, so that they all line up. */
function trimmed(logo: NativeImage): NativeImage {
  const { width, height } = logo.getSize();
  const ink = inkOf(logo.toBitmap(), width, height);
  return ink ? logo.crop(ink) : logo;
}

/** Downloads a picture. Null when there is none, an error when it is worth trying again. */
async function download(file: string): Promise<Buffer | null> {
  const res = await fetch(imageUrl(file));
  if (res.status === 429 || res.status >= 500) throw new Error(`The server said ${res.status}.`);
  return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
}

/** The local copies of the pictures. */
export class Art {
  private dir: string;
  private saved: Set<string>;
  private tried = new Set<string>();

  constructor(dir: string) {
    mkdirSync(dir, { recursive: true });
    this.dir = dir;
    this.saved = new Set(readdirSync(dir).map((name) => join(dir, name)));
  }

  private path(file: string, kind: 'art' | 'logo'): string {
    return join(this.dir, `${parse(file).name}.${kind === 'art' ? 'jpg' : 'png'}`);
  }

  url(file: string | null, kind: 'art' | 'logo'): string | null {
    if (!file || !this.saved.has(this.path(file, kind))) return null;
    return pathToFileURL(this.path(file, kind)).href;
  }

  /** Whether a picture is still to be downloaded. One that is not there is tried once per run. */
  isMissing(file: string | null, kind: 'art' | 'logo'): boolean {
    return file !== null && !this.url(file, kind) && !this.tried.has(file);
  }

  async fetch(file: string | null, kind: 'art' | 'logo'): Promise<void> {
    if (!file || !this.isMissing(file, kind)) return;
    this.tried.add(file);
    const data = await download(file).catch((error: Error) => {
      this.tried.delete(file);
      throw error;
    });
    if (!data) return;
    let image = nativeImage.createFromBuffer(data);
    if (image.isEmpty()) return;
    if (kind === 'logo') image = trimmed(image);
    if (image.getSize().width > WIDTH[kind]) image = image.resize({ width: WIDTH[kind] });
    if (kind === 'logo') image = readable(image);
    const path = this.path(file, kind);
    await writeFile(`${path}.part`, kind === 'art' ? image.toJPEG(85) : image.toPNG());
    await rename(`${path}.part`, path);
    this.saved.add(path);
  }
}
