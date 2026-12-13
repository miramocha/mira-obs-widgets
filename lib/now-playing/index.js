// Now playing: one list of tracks from any number of providers, in one shape.
//
// A provider is { name, supported(), start(update) }. It calls update(tracks) whenever its view changes,
// with tracks in this shape (anything unknown may be null):
//   {
//     id:         "windows-media:Spotify...",   unique per player, stable across tracks
//     provider:   "windows-media",
//     app:        "spotify" | "chrome" | "edge" | "firefox" | "browser" | "youtube" | ...,
//     appName:    "Spotify",                    label to show
//     title, artist, album,
//     playing:    true/false,
//     positionMs, durationMs,                   null for live streams / unknown
//     current:    true if the provider thinks this is the active player
//     art:        { key, type, bytes } | null   album art, served at /api/now-playing/art/<id>
//   }
// To add a source later (Spotify Web API, YouTube, a browser extension…), write another
// provider file and add it to PROVIDERS below. The widget only sees the merged list.

import { windowsMedia } from "./windows-media.js";
import { mpris } from "./mpris.js";

// Each provider says whether it runs on this OS (supported()); the rest are skipped.
const PROVIDERS = [windowsMedia, mpris];

const byProvider = new Map(); // provider name -> tracks
const art = new Map();        // track id -> { key, type, bytes }
const lastPlayed = new Map(); // track id -> ms timestamp, to prefer the most recent player

export function startNowPlaying() {
  for (const p of PROVIDERS) {
    if (p.supported && !p.supported()) continue;
    p.start((tracks) => {
      const now = Date.now();
      for (const t of tracks) {
        if (t.art?.bytes) art.set(t.id, t.art);
        if (t.playing) lastPlayed.set(t.id, now);
      }
      byProvider.set(p.name, tracks);
    });
  }
}

function toJson(t) {
  const a = art.get(t.id);
  return {
    id: t.id,
    provider: t.provider,
    app: t.app,
    appName: t.appName,
    title: t.title,
    artist: t.artist,
    album: t.album,
    playing: t.playing,
    positionMs: t.positionMs,
    durationMs: t.durationMs,
    artUrl: a ? `/api/now-playing/art/${encodeURIComponent(t.id)}?k=${encodeURIComponent(a.key)}` : null,
  };
}

// apps: optional list like ["spotify"] to only consider those players.
export function nowPlaying(apps) {
  let all = [...byProvider.values()].flat();
  if (apps?.length && !apps.includes("all")) all = all.filter((t) => apps.includes(t.app));
  // Playing beats paused; then the active player; then whichever played most recently.
  const score = (t) => (t.playing ? 4 : 0) + (t.current ? 2 : 0);
  all.sort((a, b) => score(b) - score(a) || (lastPlayed.get(b.id) ?? 0) - (lastPlayed.get(a.id) ?? 0));
  return { track: all[0] ? toJson(all[0]) : null, sessions: all.map(toJson), updated: Date.now() };
}

export function nowPlayingArt(id) {
  return art.get(id) ?? null;
}
