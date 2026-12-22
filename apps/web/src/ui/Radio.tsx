import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CHICK_FLICK_FM, type RadioPlaylist, type RadioTrack } from '@ma/shared';
import { getRadio, setRadioPlaylist } from './api';

// MA FM plays through Spotify's official embed player (iFrame API). With no
// playlist chosen it runs Chick Flick FM, our own queue of 90s/2000s movie
// songs, one track at a time. A chosen playlist plays inside the embed itself.

type Station = 'movies' | 'playlist';

interface PlaybackUpdate {
  data: { isPaused: boolean; isBuffering: boolean; duration: number; position: number };
}
interface EmbedController {
  loadUri(uri: string): void;
  play(): void;
  pause(): void;
  resume(): void;
  togglePlay(): void;
  addListener(event: 'ready', cb: () => void): void;
  addListener(event: 'playback_update', cb: (e: PlaybackUpdate) => void): void;
}
interface IFrameAPI {
  createController(el: HTMLElement, opts: { uri: string; width: string | number; height: number }, cb: (c: EmbedController) => void): void;
}
declare global {
  interface Window {
    onSpotifyIframeApiReady?: (api: IFrameAPI) => void;
  }
}

let apiPromise: Promise<IFrameAPI> | null = null;
function loadSpotifyApi(): Promise<IFrameAPI> {
  apiPromise ??= new Promise((resolve, reject) => {
    window.onSpotifyIframeApiReady = resolve;
    const s = document.createElement('script');
    s.src = 'https://open.spotify.com/embed/iframe-api/v1';
    s.async = true;
    s.onerror = () => {
      apiPromise = null;
      reject(new Error("Couldn't reach Spotify. Are you online?"));
    };
    document.body.appendChild(s);
  });
  return apiPromise;
}

function shuffled(n: number): number[] {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

interface RadioState {
  on: boolean;
  playing: boolean;
  station: Station;
  playlist: RadioPlaylist | null;
  /** Current Chick Flick FM song (null on the playlist station). */
  track: RadioTrack | null;
  progress: { position: number; duration: number };
  error: string | null;
  /** The browser blocked the next song from starting on its own. */
  stalled: boolean;
  start(station?: Station): void;
  toggle(): void;
  next(): void;
  prev(): void;
  playSong(index: number): void;
  turnOff(): void;
  savePlaylist(link: string): Promise<void>;
  /** Where the dock mounts the Spotify player. */
  hostRef: (el: HTMLDivElement | null) => void;
}

const RadioCtx = createContext<RadioState | null>(null);

export function useRadio(): RadioState {
  const r = useContext(RadioCtx);
  if (!r) throw new Error('useRadio outside RadioProvider');
  return r;
}

export function RadioProvider({ children }: { children: ReactNode }) {
  const [on, setOn] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [playlist, setPlaylist] = useState<RadioPlaylist | null>(null);
  const [station, setStation] = useState<Station>('movies');
  const [order] = useState(() => shuffled(CHICK_FLICK_FM.length));
  const [pos, setPos] = useState(0); // index into `order`
  const [progress, setProgress] = useState({ position: 0, duration: 0 });
  const [error, setError] = useState<string | null>(null);

  const host = useRef<HTMLDivElement | null>(null);
  const ctrl = useRef<EmbedController | null>(null);
  const creating = useRef<Promise<EmbedController> | null>(null);
  const wantPlay = useRef(false);
  const endTimer = useRef<number | undefined>(undefined);
  const stallTimer = useRef<number | undefined>(undefined);
  const nearEnd = useRef(false);
  const [stalled, setStalled] = useState(false);
  const stationRef = useRef(station);
  stationRef.current = station;
  const advance = useRef<() => void>(() => {});

  // Your saved playlist decides the starting station.
  useEffect(() => {
    getRadio()
      .then((s) => {
        setPlaylist(s.playlist);
        if (s.playlist) setStation('playlist');
      })
      .catch(() => {});
  }, []);

  const uriFor = useCallback(
    (st: Station, p: number) =>
      st === 'playlist' && playlist ? playlist.uri : `spotify:track:${CHICK_FLICK_FM[order[p]].id}`,
    [playlist, order],
  );

  const controller = useCallback(
    (uri: string): Promise<EmbedController> => {
      if (ctrl.current) return Promise.resolve(ctrl.current);
      creating.current ??= loadSpotifyApi().then(
        (api) =>
          new Promise<EmbedController>((resolve) => {
            const el = document.createElement('div');
            host.current?.replaceChildren(el);
            api.createController(el, { uri, width: '100%', height: 80 }, (c) => {
              c.addListener('ready', () => {
                if (wantPlay.current) c.play();
              });
              c.addListener('playback_update', ({ data }) => {
                setPlaying(!data.isPaused);
                setProgress({ position: data.position, duration: data.duration });
                if (!data.isPaused) {
                  window.clearTimeout(stallTimer.current);
                  setStalled(false);
                }
                if (stationRef.current !== 'movies' || data.duration <= 0) return;
                // Spotify has no "ended" event. Depending on whether you're logged in, a
                // finished song either stops sending updates, pauses at the end, or jumps
                // back to 0:00 paused. Catch all three.
                const wasNearEnd = nearEnd.current;
                nearEnd.current = data.position >= data.duration - 2500;
                if (data.isPaused && !data.isBuffering && wantPlay.current && (nearEnd.current || (wasNearEnd && data.position < 3000))) {
                  window.clearTimeout(endTimer.current);
                  advance.current();
                } else if (!data.isPaused && nearEnd.current) {
                  window.clearTimeout(endTimer.current);
                  endTimer.current = window.setTimeout(() => advance.current(), data.duration - data.position + 1500);
                } else if (!data.isPaused) window.clearTimeout(endTimer.current);
              });
              ctrl.current = c;
              resolve(c);
            });
          }),
      );
      return creating.current;
    },
    [],
  );

  const load = useCallback(
    (st: Station, p: number) => {
      const uri = uriFor(st, p);
      wantPlay.current = true;
      nearEnd.current = false;
      window.clearTimeout(endTimer.current);
      // Some browsers block starting the next song without a tap: try again, then ask.
      window.clearTimeout(stallTimer.current);
      stallTimer.current = window.setTimeout(() => {
        if (!wantPlay.current) return;
        ctrl.current?.play();
        stallTimer.current = window.setTimeout(() => wantPlay.current && setStalled(true), 2500);
      }, 2500);
      setError(null);
      setOn(true);
      const fresh = !ctrl.current;
      controller(uri)
        .then((c) => {
          if (!fresh) c.loadUri(uri);
          c.play();
        })
        .catch((e: Error) => setError(e.message));
    },
    [controller, uriFor],
  );

  const goTo = useCallback(
    (p: number) => {
      const n = (p + order.length) % order.length;
      setPos(n);
      setStation('movies');
      load('movies', n);
    },
    [load, order.length],
  );
  advance.current = () => goTo(pos + 1);

  const value = useMemo<RadioState>(
    () => ({
      on,
      playing,
      station,
      playlist,
      track: station === 'movies' ? CHICK_FLICK_FM[order[pos]] : null,
      progress,
      error,
      stalled,
      start: (st = playlist ? station : 'movies') => {
        const s = st === 'playlist' && !playlist ? 'movies' : st;
        setStation(s);
        load(s, pos);
      },
      toggle: () => {
        if (!ctrl.current) return load(station === 'playlist' && !playlist ? 'movies' : station, pos);
        wantPlay.current = !playing;
        ctrl.current.togglePlay();
      },
      next: () => goTo(pos + 1),
      prev: () => goTo(progress.position > 4000 ? pos : pos - 1),
      playSong: (i) => goTo(Math.max(0, order.indexOf(i))),
      turnOff: () => {
        wantPlay.current = false;
        window.clearTimeout(endTimer.current);
        window.clearTimeout(stallTimer.current);
        setStalled(false);
        ctrl.current?.pause();
        setOn(false);
      },
      savePlaylist: async (link) => {
        const s = await setRadioPlaylist(link);
        setPlaylist(s.playlist);
        if (s.playlist) {
          setStation('playlist');
          if (on || ctrl.current) {
            wantPlay.current = true;
            ctrl.current?.loadUri(s.playlist.uri);
            ctrl.current?.play();
          }
        } else setStation('movies');
      },
      hostRef: (el) => {
        host.current = el;
        // The dock may remount: move the existing player into the new host.
        const frame = document.querySelector<HTMLIFrameElement>('iframe[src*="open.spotify.com/embed"]');
        if (el && frame && frame.parentElement !== el) el.replaceChildren(frame);
      },
    }),
    [on, playing, station, playlist, order, pos, progress, error, stalled, load, goTo],
  );

  return <RadioCtx.Provider value={value}>{children}</RadioCtx.Provider>;
}

const fmt = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

/** The floating radio in the corner. Lives outside the panels so music keeps playing. */
export function RadioDock() {
  const r = useRadio();
  const [small, setSmall] = useState(false);

  return (
    <div className={`radio-dock ${r.on ? 'is-on' : ''} ${small ? 'is-small' : ''}`}>
      {!r.on ? (
        <button className="radio-pill" onClick={() => r.start()}>
          📻 <span>MA FM</span>
        </button>
      ) : (
        <div className="radio-card">
          <div className="radio-head">
            <span className={`radio-disc ${r.playing ? 'is-spinning' : ''}`} aria-hidden>
              💿
            </span>
            <div className="radio-now">
              <small>{r.station === 'playlist' ? `📻 ${r.playlist?.name ?? 'My Spotify'}` : '📻 Chick Flick FM'}</small>
              {r.track ? (
                <strong title={`${r.track.title} by ${r.track.artist}, from ${r.track.film} (${r.track.year})`}>
                  {r.track.title} <em>· {r.track.film}</em>
                </strong>
              ) : (
                <strong>Your Spotify playlist</strong>
              )}
            </div>
            <div className="radio-ctl">
              {r.station === 'movies' && (
                <button onClick={r.prev} aria-label="Previous song">
                  ⏮
                </button>
              )}
              <button onClick={r.toggle} aria-label={r.playing ? 'Pause' : 'Play'}>
                {r.playing ? '⏸' : '▶'}
              </button>
              {r.station === 'movies' && (
                <button onClick={r.next} aria-label="Next song">
                  ⏭
                </button>
              )}
              <button onClick={() => setSmall((s) => !s)} aria-label={small ? 'Show player' : 'Hide player'}>
                {small ? '▴' : '▾'}
              </button>
              <button onClick={r.turnOff} aria-label="Turn the radio off">
                ✕
              </button>
            </div>
          </div>
          {r.error && <div className="radio-error">{r.error}</div>}
          {r.stalled && !r.playing && (
            <div className="radio-error">Your browser paused between songs: tap ▶ on the Spotify player to keep going.</div>
          )}
          {r.station === 'movies' && r.progress.duration > 0 && (
            <div className="radio-bar" title={`${fmt(r.progress.position)} / ${fmt(r.progress.duration)}`}>
              <i style={{ width: `${Math.min(100, (100 * r.progress.position) / r.progress.duration)}%` }} />
            </div>
          )}
        </div>
      )}
      {/* Always mounted, so the music survives the card opening and closing. */}
      <div className="radio-embed" ref={r.hostRef} />
    </div>
  );
}

/** The Radio Station building. */
export function RadioStation() {
  const r = useRadio();
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);

  const save = async (value: string) => {
    setBusy(true);
    setErr(null);
    try {
      await r.savePlaylist(value);
      setLink('');
      setEditing(false);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const current = r.on && r.station === 'movies' ? r.track?.id : null;

  return (
    <div className="radio-station">
      <div className="ct-card radio-hero">
        <span className={`radio-hero-disc ${r.playing ? 'is-spinning' : ''}`} aria-hidden>
          💿
        </span>
        <div className="radio-hero-text">
          <div className="ct-card-title">Now playing on MA FM</div>
          {!r.on ? (
            <strong>The radio is off</strong>
          ) : r.track ? (
            <>
              <strong>{r.track.title}</strong>
              <span>
                {r.track.artist} · from <em>{r.track.film}</em> ({r.track.year})
              </span>
            </>
          ) : (
            <>
              <strong>{r.playlist?.name}</strong>
              <span>Your Spotify playlist</span>
            </>
          )}
        </div>
        <button className="ct-btn ct-btn-big" onClick={r.on ? r.toggle : () => r.start()}>
          {r.on && r.playing ? '⏸ Pause' : '▶ Play'}
        </button>
      </div>

      <div className="radio-stations">
        <button
          className={`radio-st ${r.station === 'movies' ? 'is-on' : ''}`}
          onClick={() => r.start('movies')}
        >
          <span className="radio-st-emoji">🎬</span>
          <strong>Chick Flick FM</strong>
          <small>90s and 2000s movie songs, shuffled</small>
        </button>
        <button
          className={`radio-st ${r.station === 'playlist' ? 'is-on' : ''}`}
          onClick={() => (r.playlist ? r.start('playlist') : setEditing(true))}
        >
          <span className="radio-st-emoji">🎧</span>
          <strong>My Spotify</strong>
          <small>{r.playlist ? r.playlist.name : 'Choose a playlist'}</small>
        </button>
      </div>

      {(editing || !r.playlist) && (
        <div className="ct-card">
          <div className="ct-card-title">Play one of your Spotify playlists</div>
          <form
            className="radio-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (link.trim()) void save(link);
            }}
          >
            <input
              className="ct-input"
              placeholder="https://open.spotify.com/playlist/…"
              value={link}
              onChange={(e) => setLink(e.target.value)}
            />
            <button className="ct-btn" disabled={busy || !link.trim()}>
              {busy ? '…' : 'Save'}
            </button>
          </form>
          <p className="radio-help">
            In Spotify, open the playlist, tap <b>⋯ → Share → Copy link to playlist</b> and paste it here. Albums work too.
            With no playlist, MA FM plays Chick Flick FM.
          </p>
          {err && <div className="radio-error">{err}</div>}
        </div>
      )}
      {r.playlist && !editing && (
        <div className="radio-row">
          <a className="ct-link" href={r.playlist.url} target="_blank" rel="noreferrer">
            Open “{r.playlist.name}” in Spotify ↗
          </a>
          <span>
            <button className="ct-link" onClick={() => setEditing(true)}>
              Change
            </button>
            <button className="ct-link" disabled={busy} onClick={() => void save('')}>
              Remove
            </button>
          </span>
        </div>
      )}

      <div className="ct-card">
        <div className="ct-card-title">🎬 Chick Flick FM tracklist</div>
        <ol className="radio-tracks">
          {CHICK_FLICK_FM.map((t, i) => (
            <li key={t.id}>
              <button className={current === t.id ? 'is-now' : ''} onClick={() => r.playSong(i)}>
                <span className="radio-tr-main">
                  <strong>{t.title}</strong>
                  <small>{t.artist}</small>
                </span>
                <span className="radio-tr-film">
                  {t.film} <small>{t.year}</small>
                </span>
                {current === t.id && <span className="radio-tr-eq">{r.playing ? '♫' : '❚❚'}</span>}
              </button>
            </li>
          ))}
        </ol>
      </div>

      <p className="radio-help">
        Music plays through Spotify's player in the corner. To hear whole songs, log in to Spotify on that player once.
        Otherwise Spotify plays 30-second previews. The radio keeps playing while you walk around the city.
      </p>
    </div>
  );
}
