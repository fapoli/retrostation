import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { basename, join } from 'node:path';

/** Makes a program draw with the NVIDIA card, when another one has the screen. */
const ON_NVIDIA = { __NV_PRIME_RENDER_OFFLOAD: '1', __GLX_VENDOR_LIBRARY_NAME: 'nvidia' };

/** Whether there is an NVIDIA card that can draw for the one that has the screen. */
const canUseNvidia = (): boolean =>
  /name:NVIDIA-G/.test(spawnSync('xrandr', ['--listproviders'], { encoding: 'utf8' }).stdout ?? '');

const MAC = process.platform === 'darwin';

/** Fills in the placeholders of a system's command. */
export function resolveCommand(
  command: string[],
  values: { rom: string; retroarch: string; settings: string; tv: string; pcsx2: string },
  core: (name: string) => string,
): string[] {
  const parts = command.map((part) =>
    part.replace(
      /\{(retroarch|pcsx2|settings|tv|rom|core:([^}]+))\}/g,
      (_, key: string, name: string) => (name ? core(name) : values[key as keyof typeof values]),
    ),
  );
  return parts.filter(Boolean);
}

/**
 * Loads the add-on that keeps RetroArch's window in place on macOS. On Linux, unpacks AppImages and
 * chooses the graphics card.
 */
function environment(program: string): NodeJS.ProcessEnv {
  const addOn = join(__dirname, 'retroarch-window.dylib');
  if (process.platform === 'linux') {
    return {
      ...process.env,
      ...(canUseNvidia() && ON_NVIDIA),
      ...(program.endsWith('.AppImage') && { APPIMAGE_EXTRACT_AND_RUN: '1' }),
      ...(basename(program) === 'AppRun' && { QT_QPA_PLATFORM: 'xcb' }),
    };
  }
  if (basename(program) !== 'RetroArch' || !MAC || !existsSync(addOn)) return process.env;
  return { ...process.env, DYLD_INSERT_LIBRARIES: addOn };
}

/** Runs an emulator and resolves when it closes. */
export function run(
  [program, ...args]: string[],
  onStart?: (child: ChildProcess) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, {
      env: environment(program),
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    onStart?.(child);
    let log = '';
    child.stderr.on('data', (chunk: Buffer) => (log = (log + chunk.toString()).slice(-4000)));
    child.on('error', (error: NodeJS.ErrnoException) =>
      reject(error.code === 'ENOENT' ? new Error(`${program} is not installed.`) : error),
    );
    child.on('close', (code) => {
      if (code === 0) return resolve();
      console.error(log);
      reject(new Error(`The emulator closed with an error (${code ?? 'killed'}).`));
    });
  });
}
