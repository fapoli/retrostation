import { execFile } from 'node:child_process';
import { accessSync, constants, createWriteStream, existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { basename, delimiter, dirname, join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { unzipSync } from 'fflate';
import { describePads } from './pads.ts';
import { unpack } from './unpack.ts';

const exec = promisify(execFile);
const SERVER = 'https://buildbot.libretro.com';
const VERSION = '1.22.2';
/** Where PCSX2 comes from, and the version that is known to work. */
const PCSX2 = 'https://github.com/PCSX2/pcsx2/releases/download';
const PCSX2_VERSION = 'v2.9.286';
/** The folder of the gamepads that the Linux driver of RetroArch knows. */
const PADS = 'udev/';

/** The files that some cores need besides themselves: the archive with them, and its folder. */
const FILES: Record<string, { archive: string; folder: string }> = {
  dolphin: { archive: 'Dolphin.zip', folder: 'dolphin-emu' },
  ppsspp: { archive: 'PPSSPP.zip', folder: 'PPSSPP' },
};

interface Platform {
  /** The folder of the cores in the server, and how their files end. */
  cores: string;
  suffix: string;
  /** What to download to get RetroArch, and the program inside. */
  package: string;
  program: string;
  /** Where RetroArch may already be installed. */
  installed: string[];
}

const PLATFORMS: Partial<Record<NodeJS.Platform, Platform>> = {
  darwin: {
    cores: `apple/osx/${process.arch === 'arm64' ? 'arm64' : 'x86_64'}`,
    suffix: 'dylib',
    package: 'apple/osx/universal/RetroArch_Metal.dmg',
    program: 'RetroArch.app/Contents/MacOS/RetroArch',
    installed: ['/Applications/RetroArch.app/Contents/MacOS/RetroArch'],
  },
  win32: {
    cores: 'windows/x86_64',
    suffix: 'dll',
    package: 'windows/x86_64/RetroArch.7z',
    program: 'RetroArch-Win64/retroarch.exe',
    installed: ['C:/RetroArch-Win64/retroarch.exe'],
  },
  linux: {
    cores: `linux/${process.arch === 'arm64' ? 'aarch64' : 'x86_64'}`,
    suffix: 'so',
    package: `linux/${process.arch === 'arm64' ? 'aarch64' : 'x86_64'}/RetroArch.7z`,
    program: 'RetroArch.AppImage',
    installed: (process.env.PATH ?? '').split(delimiter).map((dir) => join(dir, 'retroarch')),
  },
};
const PLATFORM = PLATFORMS[process.platform] ?? PLATFORMS.linux!;

/** Reports what is being downloaded, and how much of it is done from 0 to 1. */
type Progress = (what: string, done: number) => void;

function isExecutable(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** RetroArch and its cores, downloaded the first time they are needed. */
export class Emulators {
  private dir: string;
  /** Where the cores look for the other files they need. */
  private files: string;
  private onProgress: Progress;
  /** Whether RetroStation sees the home button of the gamepads during a game. */
  private seesHome: boolean;
  private pending = new Map<string, Promise<void>>();

  constructor(dir: string, files: string, onProgress: Progress, seesHome: boolean) {
    this.files = files;
    this.seesHome = seesHome;
    this.dir = dir;
    this.onProgress = onProgress;
  }

  /** The RetroArch to use: the one downloaded, or one that is already installed. */
  retroArch(): string | null {
    return [join(this.dir, PLATFORM.program), ...PLATFORM.installed].find(isExecutable) ?? null;
  }

  /** Whether something is being downloaded. */
  get busy(): boolean {
    return this.pending.size > 0;
  }

  /** The gamepads that RetroArch knows, which its Linux package doesn't include. */
  get pads(): string {
    return join(this.dir, 'autoconfig');
  }

  corePath = (name: string): string =>
    join(this.dir, 'cores', `${name}_libretro.${PLATFORM.suffix}`);

  /** The folder of the version of PCSX2 in use, and the program inside. */
  private get pcsx2Folder(): string {
    return join(this.dir, `pcsx2-${PCSX2_VERSION}`);
  }

  get pcsx2(): string {
    return join(this.pcsx2Folder, 'AppRun');
  }

  /** Downloads what a console's command needs and is missing. */
  async prepare(command: string[], consoleName: string): Promise<void> {
    const text = command.join(' ');
    const cores = [...text.matchAll(/\{core:([^}]+)\}/g)].map((match) => match[1]);
    if (text.includes('{retroarch}') && !this.retroArch()) {
      await this.once('RetroArch', () => this.getRetroArch());
    }
    if (text.includes('{retroarch}') && process.platform === 'linux' && !existsSync(this.pads)) {
      await this.once('gamepads', () => this.getPads());
    }
    if (text.includes('{pcsx2}') && !existsSync(this.pcsx2)) {
      await this.once('PCSX2', () => this.getPcsx2(consoleName));
    }
    for (const core of cores) {
      if (!existsSync(this.corePath(core)))
        await this.once(core, () => this.getCore(core, consoleName));
      const files = FILES[core];
      if (files && !existsSync(join(this.files, files.folder))) {
        await this.once(files.archive, () => this.getFiles(files, consoleName));
      }
    }
  }

  /** Runs a download, or joins it when it is already going. */
  private once(what: string, download: () => Promise<void>): Promise<void> {
    const running = this.pending.get(what) ?? download().finally(() => this.pending.delete(what));
    this.pending.set(what, running);
    return running;
  }

  private async download(what: string, url: string, file: string): Promise<void> {
    const res = await fetch(url);
    if (!res.ok || !res.body) throw new Error(`${what} could not be downloaded (${res.status}).`);
    const total = Number(res.headers.get('content-length')) || Infinity;
    let done = 0;
    const count = new Transform({
      transform: (chunk: Buffer, _, next) => {
        done += chunk.length;
        this.onProgress(what, done / total);
        next(null, chunk);
      },
    });
    await pipeline(Readable.from(res.body), count, createWriteStream(file));
  }

  private async getCore(name: string, consoleName: string): Promise<void> {
    const path = this.corePath(name);
    await mkdir(join(this.dir, 'cores'), { recursive: true });
    const url = `${SERVER}/nightly/${PLATFORM.cores}/latest/${basename(path)}.zip`;
    await this.download(`the ${consoleName} emulator`, url, `${path}.zip`);
    const [file] = Object.values(unzipSync(await readFile(`${path}.zip`)));
    await writeFile(`${path}.part`, file);
    await rename(`${path}.part`, path);
    await rm(`${path}.zip`);
  }

  /** Downloads PCSX2, and deletes the version of before. */
  private async getPcsx2(consoleName: string): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    const temporary = await mkdtemp(join(this.dir, 'download-'));
    try {
      const image = join(temporary, 'pcsx2.AppImage');
      const name = `pcsx2-${PCSX2_VERSION}-linux-appimage-x64-Qt.AppImage`;
      const what = `the ${consoleName} emulator`;
      await this.download(what, `${PCSX2}/${PCSX2_VERSION}/${name}`, image);
      await chmod(image, 0o755);
      await exec(image, ['--appimage-extract'], { cwd: temporary, maxBuffer: 1 << 26 });
      for (const old of await readdir(this.dir)) {
        if (old.startsWith('pcsx2-')) await rm(join(this.dir, old), { recursive: true });
      }
      await rename(join(temporary, 'squashfs-root'), this.pcsx2Folder);
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  }

  private async getFiles(
    { archive, folder }: { archive: string; folder: string },
    consoleName: string,
  ): Promise<void> {
    await mkdir(this.files, { recursive: true });
    const temporary = await mkdtemp(join(this.files, 'download-'));
    try {
      const zip = join(temporary, archive);
      const what = `the files of the ${consoleName} emulator`;
      await this.download(what, `${SERVER}/assets/system/${archive}`, zip);
      const out = join(temporary, 'out');
      for (const [name, data] of Object.entries(unzipSync(await readFile(zip)))) {
        const path = join(out, name);
        if (name.endsWith('/') || !path.startsWith(join(out, folder))) continue;
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, data);
      }
      await rename(join(out, folder), join(this.files, folder));
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  }

  /** Tells RetroArch about the gamepads that are connected, on Linux. */
  async knowPads(): Promise<void> {
    if (process.platform !== 'linux' || !existsSync(this.pads)) return;
    await describePads(join(this.pads, PADS), this.seesHome).catch((error: Error) =>
      console.error(error.message),
    );
  }

  private async getPads(): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    const temporary = await mkdtemp(join(this.dir, 'download-'));
    try {
      const file = join(temporary, 'pads.zip');
      await this.download('the list of gamepads', `${SERVER}/assets/frontend/autoconfig.zip`, file);
      const files = unzipSync(await readFile(file), {
        filter: ({ name }) => name.startsWith(PADS) && name.endsWith('.cfg'),
      });
      const pads = join(temporary, 'pads');
      await mkdir(join(pads, PADS), { recursive: true });
      for (const [name, data] of Object.entries(files)) {
        await writeFile(join(pads, PADS, basename(name)), data);
      }
      await rename(pads, this.pads);
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  }

  private async getRetroArch(): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    const temporary = await mkdtemp(join(this.dir, 'download-'));
    try {
      const file = join(temporary, 'package');
      await this.download('RetroArch', `${SERVER}/stable/${VERSION}/${PLATFORM.package}`, file);
      if (process.platform === 'darwin') await this.unpackMac(file, temporary);
      else if (process.platform === 'win32') await this.unpackWindows(temporary);
      else await this.unpackLinux(temporary);
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  }

  private async unpackMac(image: string, temporary: string): Promise<void> {
    const mount = join(temporary, 'mount');
    await exec('hdiutil', ['attach', image, '-nobrowse', '-readonly', '-mountpoint', mount]);
    try {
      await exec('ditto', [join(mount, 'RetroArch.app'), join(temporary, 'RetroArch.app')]);
    } finally {
      await exec('hdiutil', ['detach', mount, '-force']);
    }
    await rename(join(temporary, 'RetroArch.app'), join(this.dir, 'RetroArch.app'));
  }

  private async unpackWindows(temporary: string): Promise<void> {
    await unpack(join(temporary, 'package'), temporary, ['RetroArch-Win64']);
    await rename(join(temporary, 'RetroArch-Win64'), join(this.dir, 'RetroArch-Win64'));
  }

  private async unpackLinux(temporary: string): Promise<void> {
    await unpack(join(temporary, 'package'), temporary, ['*.AppImage']);
    const files = await readdir(temporary, { recursive: true });
    const image = files.find((name) => name.endsWith('.AppImage'));
    if (!image) throw new Error('RetroArch could not be unpacked.');
    await chmod(join(temporary, image), 0o755);
    await rename(join(temporary, image), join(this.dir, PLATFORM.program));
  }
}
