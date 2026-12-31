/** Downloads the game database off the main thread and hands back the games of some platforms. */
import { parentPort, workerData } from 'node:worker_threads';
import { downloadDatabase } from './launchbox.ts';

downloadDatabase(workerData as string[]).then((entries) => parentPort!.postMessage(entries));
