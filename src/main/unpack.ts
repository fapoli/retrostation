import { basename, dirname, join } from 'node:path';
import { Worker } from 'node:worker_threads';

/** Unpacks a 7z or zip archive into a folder: all of it, or only some files. */
export function unpack(archive: string, dir: string, files: string[] = []): Promise<void> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(join(__dirname, 'unpack-worker.cjs'), {
      workerData: { from: dirname(archive), archive: basename(archive), dir, files },
    });
    worker.on('error', reject);
    worker.on('exit', () => resolve());
  });
}
