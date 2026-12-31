import { execFileSync } from 'node:child_process';
import { build } from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';

await rm('dist', { recursive: true, force: true });
await mkdir('dist', { recursive: true });
const node = { bundle: true, platform: 'node', format: 'cjs', external: ['electron'] };
await Promise.all([
  build({ ...node, entryPoints: ['src/main/main.ts'], outfile: 'dist/main.cjs' }),
  build({
    ...node,
    entryPoints: ['src/main/database-worker.ts'],
    outfile: 'dist/database-worker.cjs',
  }),
  build({
    ...node,
    entryPoints: ['src/main/unpack-worker.ts'],
    outfile: 'dist/unpack-worker.cjs',
  }),
  cp('node_modules/7z-wasm/7zz.wasm', 'dist/7zz.wasm'),
  build({ ...node, entryPoints: ['src/preload.ts'], outfile: 'dist/preload.cjs' }),
  build({
    bundle: true,
    format: 'esm',
    jsx: 'automatic',
    minify: true,
    define: { 'process.env.NODE_ENV': '"production"' },
    entryPoints: [
      'src/renderer/app.tsx',
      'src/renderer/pause.tsx',
      'src/renderer/saving.tsx',
      'src/renderer/style.css',
    ],
    outdir: 'dist',
    loader: { '.otf': 'file' },
  }),
  cp('src/renderer/index.html', 'dist/index.html'),
  cp('src/renderer/pause.html', 'dist/pause.html'),
  cp('src/renderer/saving.html', 'dist/saving.html'),
  cp('assets', 'dist/assets', { recursive: true, filter: (path) => !path.endsWith('.mjs') }),
  cp('resources', 'dist/resources', { recursive: true, filter: (path) => !path.endsWith('.json') }),
]);

if (process.platform === 'darwin') {
  const flags =
    '-dynamiclib -fobjc-arc -Os -framework AppKit -framework GameController -arch arm64 -arch x86_64'.split(
      ' ',
    );
  const output = ['-o', 'dist/retroarch-window.dylib'];
  try {
    execFileSync('clang', [...flags, 'native/retroarch-window.m', ...output], { stdio: 'inherit' });
  } catch {
    console.warn('Without clang, RetroArch shows its own window while a game starts.');
  }
}
