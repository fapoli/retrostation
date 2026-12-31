import { open } from 'node:fs/promises';

const END = 0x06054b50;
const ENTRY = 0x02014b50;
const END_SIZE = 22;
const MAX_COMMENT = 0xffff;

/** The names of the files in a zip, reading only its index, because a disc is too big to load. */
export async function zipNames(path: string): Promise<string[]> {
  const file = await open(path);
  try {
    const { size } = await file.stat();
    const tail = Buffer.alloc(Math.min(size, END_SIZE + MAX_COMMENT));
    await file.read(tail, 0, tail.length, size - tail.length);
    let end = tail.length - END_SIZE;
    while (end >= 0 && tail.readUInt32LE(end) !== END) end--;
    if (end < 0) throw new Error('invalid zip data');
    const index = Buffer.alloc(tail.readUInt32LE(end + 12));
    await file.read(index, 0, index.length, tail.readUInt32LE(end + 16));
    const names: string[] = [];
    for (let at = 0; at + 46 <= index.length && index.readUInt32LE(at) === ENTRY;) {
      const [name, extra, comment] = [28, 30, 32].map((field) => index.readUInt16LE(at + field));
      names.push(index.toString('utf8', at + 46, at + 46 + name));
      at += 46 + name + extra + comment;
    }
    return names;
  } finally {
    await file.close();
  }
}
