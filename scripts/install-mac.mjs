import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const ID = 'com.retrostation.app';
const TARGET = '/Applications/RetroStation.app';
const run = (program, ...args) => execFileSync(program, args, { encoding: 'utf8' });

if (process.platform !== 'darwin') throw new Error('This installs the app on macOS only.');
if (existsSync(TARGET)) {
  const id = run('defaults', 'read', join(TARGET, 'Contents/Info'), 'CFBundleIdentifier').trim();
  if (id !== ID) throw new Error(`${TARGET} is another app.`);
}

run('node', 'node_modules/electron/install.js');
const { version, type, main } = JSON.parse(await readFile('package.json', 'utf8'));
const temporary = await mkdtemp(join(tmpdir(), 'retrostation-'));
try {
  const app = join(temporary, 'RetroStation.app');
  const contents = join(app, 'Contents');
  const resources = join(contents, 'Resources');
  run('ditto', 'node_modules/electron/dist/Electron.app', app);
  await rename(join(contents, 'MacOS/Electron'), join(contents, 'MacOS/RetroStation'));
  await rm(join(resources, 'default_app.asar'));
  await rm(join(resources, 'electron.icns'));

  const code = join(resources, 'app');
  await cp('dist', join(code, 'dist'), { recursive: true });
  await writeFile(join(code, 'dist/home'), resolve('.'));
  await writeFile(
    join(code, 'package.json'),
    JSON.stringify({ name: 'retrostation', version, type, main }),
  );

  const icons = join(temporary, 'icon.iconset');
  await mkdir(icons);
  for (const size of [16, 32, 128, 256, 512]) {
    for (const [scale, suffix] of [
      [1, ''],
      [2, '@2x'],
    ]) {
      const pixels = String(size * scale);
      const file = join(icons, `icon_${size}x${size}${suffix}.png`);
      run('sips', '-z', pixels, pixels, 'assets/icon.png', '--out', file);
    }
  }
  run('iconutil', '-c', 'icns', icons, '-o', join(resources, 'retrostation.icns'));

  const plist = join(contents, 'Info.plist');
  const values = {
    CFBundleDisplayName: 'RetroStation',
    CFBundleName: 'RetroStation',
    CFBundleExecutable: 'RetroStation',
    CFBundleIdentifier: ID,
    CFBundleIconFile: 'retrostation.icns',
    CFBundleShortVersionString: version,
    CFBundleVersion: version,
    LSApplicationCategoryType: 'public.app-category.games',
  };
  for (const [key, value] of Object.entries(values)) {
    run('plutil', '-replace', key, '-string', value, plist);
  }
  run('plutil', '-remove', 'ElectronAsarIntegrity', plist);

  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'pipe' });
  await rm(TARGET, { recursive: true, force: true });
  run('ditto', app, TARGET);
  console.log(`Installed ${TARGET}`);
} finally {
  await rm(temporary, { recursive: true, force: true });
}
