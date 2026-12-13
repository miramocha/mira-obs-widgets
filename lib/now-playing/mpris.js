// Provider: MPRIS on Linux, read with playerctl (sudo apt install playerctl, or your distro's package).
// Spotify, Firefox, Chrome/Chromium, VLC, mpv and most players publish here. No login.
//
// Every second it runs `playerctl -a metadata --format …`, which prints one line per player.
// Set PLAYERCTL to use another binary (handy for testing).

import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { appOf, clean } from "./apps.js";

const PLAYERCTL = process.env.PLAYERCTL || "playerctl";
const SEP = "\u001f"; // unit separator: never in titles, unlike tabs or pipes
const FIELDS = ["playerName", "status", "xesam:title", "xesam:artist", "xesam:album", "mpris:length", "position", "mpris:artUrl"];
const FORMAT = FIELDS.map((f) => `{{${f}}}`).join(SEP);

// Album art, fetched once per URL. url -> { key, type, bytes } | "loading" | "failed"
const artCache = new Map();
const MAX_ART = 4_000_000;

// Spotify on Linux has reported dead open.spotify.com image links; the same id works on i.scdn.co.
const fixArtUrl = (url) => url.replace(/^https?:\/\/open\.spotify\.com\/image\//, "https://i.scdn.co/image/");

function loadArt(url) {
  if (!url || artCache.has(url)) return;
  artCache.set(url, "loading");
  (async () => {
    let bytes, type = "image/jpeg";
    if (url.startsWith("file://")) {
      bytes = await readFile(fileURLToPath(url));
      if (/\.png$/i.test(url)) type = "image/png";
    } else if (/^https?:\/\//.test(url)) {
      const res = await fetch(fixArtUrl(url), { signal: AbortSignal.timeout(5000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      type = res.headers.get("content-type") || type;
      bytes = Buffer.from(await res.arrayBuffer());
    } else throw new Error("unsupported art url");
    if (bytes.length > MAX_ART) throw new Error("art too large");
    artCache.set(url, { key: url, type, bytes });
  })().catch(() => artCache.set(url, "failed"));
  if (artCache.size > 200) artCache.delete(artCache.keys().next().value); // forget the oldest
}

// playerctl prints microseconds; empty when the player doesn't say.
const usToMs = (s) => { const n = parseInt(s, 10); return Number.isFinite(n) && n > 0 ? Math.round(n / 1000) : null; };

export function parseLines(text) {
  const tracks = [];
  for (const line of text.split("\n")) {
    if (!line.includes(SEP)) continue;
    const [player, status, title, artist, album, length, position, artUrl] = line.split(SEP);
    if (!clean(title)) continue;
    const durationMs = usToMs(length);
    let positionMs = usToMs(position) ?? (durationMs ? 0 : null);
    if (positionMs != null && durationMs) positionMs = Math.min(positionMs, durationMs);
    loadArt(artUrl?.trim());
    const art = artCache.get(artUrl?.trim());
    tracks.push({
      id: `mpris:${player}`,
      provider: "mpris",
      ...appOf(player),
      title: clean(title),
      artist: clean(artist),
      album: clean(album),
      playing: status === "Playing",
      positionMs: durationMs ? positionMs : null,
      durationMs,
      current: false, // playerctl has no "active player"; the merger prefers playing and recent
      art: typeof art === "object" ? art : null,
    });
  }
  return tracks;
}

export const mpris = {
  name: "mpris",
  supported: () => process.platform === "linux" || !!process.env.PLAYERCTL,
  start(update) {
    let warned = false;
    const poll = () => {
      execFile(PLAYERCTL, ["-a", "metadata", "--format", FORMAT], { timeout: 2000, encoding: "utf8" }, (err, stdout) => {
        if (err?.code === "ENOENT") {
          if (!warned) console.log("now-playing: playerctl not found; install it (e.g. sudo apt install playerctl)");
          warned = true;
          update([]);
          return;
        }
        // playerctl exits 1 with "No players found" when nothing is open.
        update(err && !stdout ? [] : parseLines(stdout));
      });
    };
    poll();
    setInterval(poll, 1000);
  },
};
