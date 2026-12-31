import { Unzip, UnzipInflate } from 'fflate';

const DATABASE_URL = 'https://gamesdb.launchbox-app.com/Metadata.zip';
const REGIONS = ['North America', 'United States', 'World', undefined, 'Europe'];
const ART = ['Fanart - Background', 'Screenshot - Gameplay', 'Screenshot - Game Title'];
const LOGO = ['Clear Logo'];
const BACKGROUND = ART[0];

export const imageUrl = (file: string): string => `https://images.launchbox-app.com/${file}`;

/** One game of the LaunchBox database. Pictures are LaunchBox file names. */
export interface Entry {
  platform: string;
  title: string;
  otherNames: string[];
  summary: string;
  developer: string;
  publisher: string;
  year: number | null;
  genres: string[];
  rating: number | null;
  votes: number;
  art: string | null;
  /** How far down the art is framed, in percent, when it was chosen by hand. */
  artHeight?: number;
  /** The art it has when the one chosen by hand is no longer there. */
  usualArt?: string | null;
  /** The same for the logo. */
  usualLogo?: string | null;
  logo: string | null;
}

type Fields = Record<string, string | undefined>;
interface Picture {
  type: string;
  file: string;
  region: string | undefined;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (text: string): string =>
  text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) =>
    name ? (ENTITIES[name] ?? all) : String.fromCodePoint(hex ? parseInt(hex, 16) : Number(dec)),
  );

function parseFields(xml: string): Fields {
  const fields: Fields = {};
  for (const [, name, value] of xml.matchAll(/<(\w+)>([^<]*)<\/\1>/g)) fields[name] = decode(value);
  return fields;
}

/**
 * The best picture among the given types: earlier types first, then by region. LaunchBox lists them
 * in a different order each time, so a tie goes to the first by name.
 */
function pick(pictures: Picture[], types: string[]): string | null {
  const rank = (p: Picture): number => {
    const region = REGIONS.indexOf(p.region);
    return types.indexOf(p.type) * 10 + (region < 0 ? REGIONS.length : region);
  };
  const usable = pictures.filter((p) => types.includes(p.type));
  const order = (a: Picture, b: Picture): number => rank(a) - rank(b) || (a.file < b.file ? -1 : 1);
  return usable.sort(order)[0]?.file ?? null;
}

/** Collects the games of some platforms from Metadata.xml, fed in pieces of any size. */
export class Parser {
  private games = new Map<string, { fields: Fields; names: string[]; pictures: Picture[] }>();
  private platforms: string[];
  private pending = '';

  constructor(platforms: string[]) {
    this.platforms = platforms;
  }

  push(text: string): void {
    this.pending += text;
    const element = /<(Game|GameImage|GameAlternateName)>([\s\S]*?)<\/\1>/g;
    let end = 0;
    for (let match; (match = element.exec(this.pending)); end = element.lastIndex) {
      this.add(match[1], match[2]);
    }
    const rest = this.pending.slice(end);
    const open = rest.search(/<(Game|GameImage|GameAlternateName)>/);
    this.pending = open >= 0 ? rest.slice(open) : rest.slice(-32);
  }

  private add(kind: string, xml: string): void {
    const fields = parseFields(xml);
    const id = fields.DatabaseID ?? '';
    if (kind === 'Game') {
      if (!this.platforms.includes(fields.Platform ?? '') || !fields.Name) return;
      this.games.set(id, { fields, names: [], pictures: [] });
      return;
    }
    const game = this.games.get(id);
    if (kind === 'GameAlternateName' && fields.AlternateName)
      game?.names.push(fields.AlternateName);
    if (kind === 'GameImage' && fields.FileName) {
      game?.pictures.push({
        type: fields.Type ?? '',
        file: fields.FileName,
        region: fields.Region || undefined,
      });
    }
  }

  /** The backgrounds of the games that have one, by title, from the first console with it. */
  private backgrounds(): Map<string, string> {
    const found = new Map<string, { file: string; platform: number }>();
    for (const { fields, pictures } of this.games.values()) {
      const file = pick(pictures, [BACKGROUND]);
      const platform = this.platforms.indexOf(fields.Platform!);
      const title = fields.Name!.toLowerCase();
      const other = found.get(title);
      if (!file || (other && other.platform < platform)) continue;
      if (other?.platform === platform && other.file < file) continue;
      found.set(title, { file, platform });
    }
    return new Map([...found].map(([title, { file }]) => [title, file]));
  }

  /** The games. One without a background borrows it from the same game on another console. */
  finish(): Entry[] {
    const backgrounds = this.backgrounds();
    return [...this.games.values()].map(({ fields, names, pictures }) => ({
      platform: fields.Platform!,
      title: fields.Name!,
      otherNames: names,
      summary: (fields.Overview ?? '').replace(/\s+/g, ' ').trim(),
      developer: fields.Developer ?? '',
      publisher: fields.Publisher ?? '',
      year: Number((fields.ReleaseDate ?? fields.ReleaseYear)?.slice(0, 4)) || null,
      genres: fields.Genres?.split(';').map((genre) => genre.trim()) ?? [],
      rating: Number(fields.CommunityRating) || null,
      votes: Number(fields.CommunityRatingCount) || 0,
      art:
        pick(pictures, [BACKGROUND]) ??
        backgrounds.get(fields.Name!.toLowerCase()) ??
        pick(pictures, ART),
      logo: pick(pictures, LOGO),
    }));
  }
}

/** Reads the games of some platforms from the zipped database as its bytes arrive. */
export async function readDatabase(
  zip: AsyncIterable<Uint8Array>,
  platforms: string[],
): Promise<Entry[]> {
  const parser = new Parser(platforms);
  const decoder = new TextDecoder();
  let done = false;
  const unzip = new Unzip((file) => {
    if (file.name !== 'Metadata.xml') return;
    file.ondata = (error, chunk, final) => {
      if (error) throw error;
      parser.push(decoder.decode(chunk, { stream: !final }));
      done = final;
    };
    file.start();
  });
  unzip.register(UnzipInflate);
  for await (const chunk of zip) {
    unzip.push(chunk);
    if (done) return parser.finish();
  }
  throw new Error('The game database arrived incomplete.');
}

export async function downloadDatabase(platforms: string[]): Promise<Entry[]> {
  const res = await fetch(DATABASE_URL);
  if (!res.ok || !res.body) throw new Error(`The game database answered with ${res.status}.`);
  return readDatabase(res.body, platforms);
}
