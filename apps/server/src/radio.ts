import type { RadioPlaylist, RadioSettings } from '@ma/shared';
import { getDoc, setDoc } from './townhall.ts';

const KEY = 'radio_settings';

export const getRadio = (): RadioSettings => getDoc<RadioSettings>(KEY, { playlist: null });

/** Accepts a Spotify playlist or album link (or spotify: URI). Returns null for anything else. */
export function parseSpotifyLink(input: string): { kind: 'playlist' | 'album'; id: string } | null {
  const s = input.trim();
  const m =
    s.match(/^spotify:(playlist|album):([A-Za-z0-9]{22})$/) ??
    s.match(/^https:\/\/open\.spotify\.com\/(?:intl-[a-z-]+\/)?(?:embed\/)?(playlist|album)\/([A-Za-z0-9]{22})(?:[?#].*)?$/);
  return m ? { kind: m[1] as 'playlist' | 'album', id: m[2] } : null;
}

/** Saves the playlist (or clears it with an empty link). The name comes from Spotify's public oEmbed. */
export async function setRadioPlaylist(link: string): Promise<RadioSettings> {
  if (!link.trim()) {
    setDoc(KEY, { playlist: null });
    return getRadio();
  }
  const parsed = parseSpotifyLink(link);
  if (!parsed) throw new Error("That doesn't look like a Spotify playlist link. In Spotify: ⋯ → Share → Copy link to playlist.");
  const url = `https://open.spotify.com/${parsed.kind}/${parsed.id}`;
  let name = parsed.kind === 'album' ? 'Spotify album' : 'Spotify playlist';
  try {
    const r = await fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(8000) });
    if (r.status === 404) throw new Error('Spotify could not find that playlist. Is it public or shared with a link?');
    if (r.ok) name = ((await r.json()) as { title?: string }).title || name;
  } catch (e) {
    if (e instanceof Error && e.message.startsWith('Spotify could not')) throw e;
    // Offline: keep the generic name, the player can still try.
  }
  const playlist: RadioPlaylist = { uri: `spotify:${parsed.kind}:${parsed.id}`, name, url };
  setDoc(KEY, { playlist });
  return getRadio();
}
