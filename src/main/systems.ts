import atari2600 from '../../resources/atari2600.json' with { type: 'json' };
import gb from '../../resources/gb.json' with { type: 'json' };
import gamegear from '../../resources/gamegear.json' with { type: 'json' };
import gba from '../../resources/gba.json' with { type: 'json' };
import gbc from '../../resources/gbc.json' with { type: 'json' };
import genesis from '../../resources/genesis.json' with { type: 'json' };
import mastersystem from '../../resources/mastersystem.json' with { type: 'json' };
import n64 from '../../resources/n64.json' with { type: 'json' };
import nds from '../../resources/nds.json' with { type: 'json' };
import nes from '../../resources/nes.json' with { type: 'json' };
import sega32x from '../../resources/sega32x.json' with { type: 'json' };
import snes from '../../resources/snes.json' with { type: 'json' };
import virtualboy from '../../resources/virtualboy.json' with { type: 'json' };

export interface System {
  id: string;
  name: string;
  /** USA release date. Consoles are listed in this order. */
  released: string;
  extensions: string[];
  /** CRC32 of the ROM to its No-Intro name. */
  names: Record<string, string>;
  /** The console's name in the LaunchBox database. */
  platform: string;
  /** Its logo, in assets/consoles. */
  logo: string;
  /**
   * Default command. {retroarch}, {settings}, {tv}, {core:NAME} and {rom} are filled in at launch.
   * {tv} is the option that makes the picture look like an old TV, or nothing.
   */
  command: string[];
  /** Returns the ROM without anything a dumping tool added to it. */
  clean?(rom: Uint8Array): Uint8Array;
  /** Whether its games are big, like discs, and known by the name of their files. */
  discs?: boolean;
  /** Whether its emulator opens the file of a game, instead of a list with its discs. */
  opensFile?: boolean;
  /** The core options for its original resolution and for a higher one, when there is one. */
  resolution?: { original: string[]; high: string[] };
  /** The folder of its saved games, when it isn't the name of its emulator. */
  saves?: string;
  /** What its emulator calls itself, when it isn't the name of the core. */
  emulator?: string;
}

/** How to open a game with a RetroArch core, for a console played on a TV or with its own screen. */
const retroarch = (core: string, screen: 'tv' | 'own'): string[] => [
  '{retroarch}',
  '-f',
  '--appendconfig',
  '{settings}',
  ...(screen === 'tv' ? ['{tv}'] : []),
  '-L',
  `{core:${core}}`,
  '{rom}',
];

/** The resolution of the consoles that Dolphin plays, and three times that. */
const DOLPHIN = { original: ['dolphin_efb_scale = "1"'], high: ['dolphin_efb_scale = "3"'] };

/** The number RetroArch gives to a DualShock, the PlayStation gamepad with sticks and rumble. */
const DUALSHOCK = 261;

/** Nintendo 64 dumps come in three byte orders. This returns the console's own. */
function bigEndian(rom: Uint8Array): Uint8Array {
  const bytes = Buffer.from(rom);
  if (bytes[0] === 0x37) return bytes.swap16();
  if (bytes[0] === 0x40) return bytes.swap32();
  return bytes;
}

const systems: System[] = [
  {
    id: 'psx',
    name: 'Sony PlayStation',
    released: '1995-09-09',
    extensions: ['.cue', '.chd'],
    names: {},
    platform: 'Sony Playstation',
    logo: 'psx.png',
    command: [
      ...retroarch('swanstation', 'tv'),
      `--device=1:${DUALSHOCK}`,
      `--device=2:${DUALSHOCK}`,
    ],
    resolution: {
      original: ['swanstation_GPU_ResolutionScale = "1"', 'swanstation_GPU_Renderer = "Software"'],
      high: ['swanstation_GPU_ResolutionScale = "4"', 'swanstation_GPU_Renderer = "Auto"'],
    },
    saves: 'PCSX-ReARMed',
    discs: true,
  },
  {
    id: 'ps2',
    name: 'Sony PlayStation 2',
    released: '2000-10-26',
    extensions: ['.iso', '.cue', '.chd'],
    names: {},
    platform: 'Sony Playstation 2',
    logo: 'ps2.png',
    command: retroarch('pcsx2', 'tv'),
    resolution: {
      original: ['pcsx2_upscale_multiplier = "1x (Native)"'],
      high: ['pcsx2_upscale_multiplier = "4x"'],
    },
    discs: true,
    emulator: 'ParaLLEl PS2',
  },
  {
    id: 'gamecube',
    name: 'Nintendo GameCube',
    released: '2001-11-18',
    extensions: ['.gcm', '.rvz', '.iso'],
    names: {},
    platform: 'Nintendo GameCube',
    logo: 'gamecube.png',
    command: retroarch('dolphin', 'tv'),
    resolution: DOLPHIN,
    discs: true,
    emulator: 'dolphin-emu',
  },
  {
    id: 'wii',
    name: 'Nintendo Wii',
    released: '2006-11-19',
    extensions: ['.wbfs', '.rvz', '.iso'],
    names: {},
    platform: 'Nintendo Wii',
    logo: 'wii.png',
    command: retroarch('dolphin', 'own'),
    resolution: DOLPHIN,
    discs: true,
    emulator: 'dolphin-emu',
  },
  {
    id: 'n64',
    name: 'Nintendo 64',
    released: '1996-09-29',
    extensions: ['.z64', '.n64', '.v64'],
    names: n64,
    platform: 'Nintendo 64',
    logo: 'n64.png',
    command: retroarch('parallel_n64', 'tv'),
    resolution: {
      original: ['parallel-n64-screensize = "320x240"'],
      high: ['parallel-n64-screensize = "960x720"'],
    },
    clean: bigEndian,
  },
  {
    id: 'atari2600',
    name: 'Atari 2600',
    released: '1977-09-11',
    extensions: ['.a26'],
    names: atari2600,
    platform: 'Atari 2600',
    logo: 'atari2600.png',
    command: retroarch('stella', 'tv'),
  },
  {
    id: 'snes',
    name: 'Super Nintendo',
    released: '1991-08-23',
    extensions: ['.sfc', '.smc'],
    names: snes,
    platform: 'Super Nintendo Entertainment System',
    logo: 'snes.svg',
    command: retroarch('snes9x', 'tv'),
    clean: (rom) => (rom.length % 1024 === 512 ? rom.subarray(512) : rom),
  },
  {
    id: 'genesis',
    name: 'Sega Genesis',
    released: '1989-08-14',
    extensions: ['.md', '.gen'],
    names: genesis,
    platform: 'Sega Genesis',
    logo: 'genesis.svg',
    command: retroarch('genesis_plus_gx', 'tv'),
  },
  {
    id: 'nes',
    name: 'Nintendo',
    released: '1985-10-18',
    extensions: ['.nes'],
    names: nes,
    platform: 'Nintendo Entertainment System',
    logo: 'nes.svg',
    command: retroarch('nestopia', 'tv'),
  },
  {
    id: 'gb',
    name: 'Game Boy',
    released: '1989-07-31',
    extensions: ['.gb'],
    names: gb,
    platform: 'Nintendo Game Boy',
    logo: 'gb.png',
    command: retroarch('gambatte', 'own'),
  },
  {
    id: 'gbc',
    name: 'Game Boy Color',
    released: '1998-11-18',
    extensions: ['.gbc'],
    names: gbc,
    platform: 'Nintendo Game Boy Color',
    logo: 'gbc.png',
    command: retroarch('gambatte', 'own'),
  },
  {
    id: 'gba',
    name: 'Game Boy Advance',
    released: '2001-06-11',
    extensions: ['.gba'],
    names: gba,
    platform: 'Nintendo Game Boy Advance',
    logo: 'gba.svg',
    command: retroarch('mgba', 'own'),
  },
  {
    id: 'mastersystem',
    name: 'Sega Master System',
    released: '1986-09-01',
    extensions: ['.sms'],
    names: mastersystem,
    platform: 'Sega Master System',
    logo: 'mastersystem.png',
    command: retroarch('genesis_plus_gx', 'tv'),
  },
  {
    id: 'gamegear',
    name: 'Sega Game Gear',
    released: '1991-04-26',
    extensions: ['.gg'],
    names: gamegear,
    platform: 'Sega Game Gear',
    logo: 'gamegear.png',
    command: retroarch('genesis_plus_gx', 'own'),
  },
  {
    id: 'segacd',
    name: 'Sega CD',
    released: '1992-10-15',
    extensions: ['.cue', '.chd'],
    names: {},
    platform: 'Sega CD',
    logo: 'segacd.png',
    command: retroarch('genesis_plus_gx', 'tv'),
    discs: true,
  },
  {
    id: 'sega32x',
    name: 'Sega 32X',
    released: '1994-11-21',
    extensions: ['.32x'],
    names: sega32x,
    platform: 'Sega 32X',
    logo: 'sega32x.png',
    command: retroarch('picodrive', 'tv'),
  },
  {
    id: 'saturn',
    name: 'Sega Saturn',
    released: '1995-05-11',
    extensions: ['.cue', '.chd'],
    names: {},
    platform: 'Sega Saturn',
    logo: 'saturn.png',
    command: retroarch('mednafen_saturn', 'tv'),
    discs: true,
    emulator: 'Beetle Saturn',
  },
  {
    id: 'dreamcast',
    name: 'Sega Dreamcast',
    released: '1999-09-09',
    extensions: ['.gdi', '.cdi', '.chd'],
    names: {},
    platform: 'Sega Dreamcast',
    logo: 'dreamcast.png',
    command: retroarch('flycast', 'tv'),
    resolution: {
      original: ['reicast_internal_resolution = "640x480"'],
      high: ['reicast_internal_resolution = "1920x1440"'],
    },
    discs: true,
  },
  {
    id: 'virtualboy',
    name: 'Nintendo Virtual Boy',
    released: '1995-08-14',
    extensions: ['.vb'],
    names: virtualboy,
    platform: 'Nintendo Virtual Boy',
    logo: 'virtualboy.png',
    command: retroarch('mednafen_vb', 'own'),
    emulator: 'Beetle VB',
  },
  {
    id: 'nds',
    name: 'Nintendo DS',
    released: '2004-11-21',
    extensions: ['.nds'],
    names: nds,
    platform: 'Nintendo DS',
    logo: 'nds.png',
    command: retroarch('melondsds', 'own'),
  },
  {
    id: 'psp',
    name: 'Sony PSP',
    released: '2005-03-24',
    extensions: ['.iso', '.cso', '.chd'],
    names: {},
    platform: 'Sony PSP',
    logo: 'psp.png',
    command: retroarch('ppsspp', 'own'),
    discs: true,
    opensFile: true,
  },
  {
    id: '3ds',
    name: 'Nintendo 3DS',
    released: '2011-03-27',
    extensions: ['.3ds', '.cci', '.cxi', '.zcci', '.zcxi'],
    names: {},
    platform: 'Nintendo 3DS',
    logo: '3ds.png',
    command: retroarch('azahar', 'own'),
    discs: true,
    opensFile: true,
  },
];

export const SYSTEMS = systems.toSorted((a, b) => a.released.localeCompare(b.released));
