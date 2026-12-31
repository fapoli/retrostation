/** Rebuilds resources/<system>.json, the CRC32 to game name table, from libretro-database. */
import { writeFile } from 'node:fs/promises';

const DATS = {
  atari2600: 'Atari - 2600',
  snes: 'Nintendo - Super Nintendo Entertainment System',
  genesis: 'Sega - Mega Drive - Genesis',
  mastersystem: 'Sega - Master System - Mark III',
  gamegear: 'Sega - Game Gear',
  sega32x: 'Sega - 32X',
  nes: 'Nintendo - Nintendo Entertainment System',
  n64: 'Nintendo - Nintendo 64',
  gb: 'Nintendo - Game Boy',
  gbc: 'Nintendo - Game Boy Color',
  gba: 'Nintendo - Game Boy Advance',
  virtualboy: 'Nintendo - Virtual Boy',
  nds: 'Nintendo - Nintendo DS',
};
const BASE =
  'https://raw.githubusercontent.com/libretro/libretro-database/master/metadat/no-intro/';

for (const [system, dat] of Object.entries(DATS)) {
  const res = await fetch(`${BASE}${encodeURIComponent(dat)}.dat`);
  if (!res.ok) throw new Error(`${dat}: HTTP ${res.status}`);
  const names = {};
  let name = '';
  for (const line of (await res.text()).split('\n')) {
    name = /^\s*name "(.+)"/.exec(line)?.[1] ?? name;
    const crc = /^\s*rom \(.* crc ([0-9A-Fa-f]{8})/.exec(line)?.[1];
    if (crc) names[crc.toLowerCase()] = name;
  }
  await writeFile(`resources/${system}.json`, JSON.stringify(names, null, 0));
  console.log(`${system}: ${Object.keys(names).length} games`);
}
