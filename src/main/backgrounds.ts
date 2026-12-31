import backgrounds from '../../resources/backgrounds.json' with { type: 'json' };
import type { Entry } from './launchbox.ts';

/** The picture chosen for a game, how far down it is framed, in percent, and its logo. */
interface Background {
  art: string;
  height?: number;
  logo?: string;
}

const CHOSEN: Record<string, Record<string, Background>> = backgrounds;

/** Gives a game the background and logo that were chosen by hand, if there are any. */
export function withBackground(entry: Entry): Entry {
  const chosen = CHOSEN[entry.platform]?.[entry.title];
  if (!chosen) return entry;
  return {
    ...entry,
    ...{ art: chosen.art, artHeight: chosen.height, usualArt: entry.art },
    ...{ logo: chosen.logo ?? entry.logo, usualLogo: entry.logo },
  };
}
