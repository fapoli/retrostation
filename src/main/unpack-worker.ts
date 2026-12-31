/** Unpacks an archive. In a worker because it takes a while. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { workerData } from 'node:worker_threads';
import SevenZip from '7z-wasm';

const { from, archive, dir, files } = workerData as {
  from: string;
  archive: string;
  dir: string;
  files: string[];
};

async function unpack(): Promise<void> {
  const errors: string[] = [];
  const zip = await SevenZip({
    wasmBinary: new Uint8Array(readFileSync(join(__dirname, '7zz.wasm'))).buffer,
    print: () => {},
    printErr: (line) => errors.push(line),
  });
  zip.FS.mkdir('/from');
  zip.FS.mount(zip.NODEFS, { root: from }, '/from');
  zip.FS.mkdir('/to');
  zip.FS.mount(zip.NODEFS, { root: dir }, '/to');
  zip.FS.chdir('/to');
  zip.callMain(['x', `/from/${archive}`, '-y', '-r', ...files]);
  if (errors.some((line) => line.trim())) throw new Error(errors.join('\n'));
}

void unpack();
