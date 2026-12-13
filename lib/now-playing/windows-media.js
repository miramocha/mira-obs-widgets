// Provider: Windows media sessions, read by helpers/media-session (the media-key flyout).
// Covers Spotify, browsers (YouTube, SoundCloud…) and most desktop players. No login.

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const EXE = join(ROOT, "helpers", "media-session", "bin", "Release", "net9.0-windows10.0.19041.0", "MediaSession.exe");

// Map Windows app ids to short app names. Chromium browsers often report a hashed id.
const APPS = [
  [/spotify/i, "spotify", "Spotify"],
  [/msedge|microsoftedge/i, "edge", "Edge"],
  [/chrome/i, "chrome", "Chrome"],
  [/firefox/i, "firefox", "Firefox"],
  [/opera/i, "opera", "Opera"],
  [/brave/i, "brave", "Brave"],
  [/zune|music\.ui|mediaplayer/i, "media-player", "Media Player"],
  [/foobar/i, "foobar", "foobar2000"],
  [/vlc/i, "vlc", "VLC"],
  [/^[0-9A-F]{16}$/i, "browser", "Browser"],
];
function appOf(appId) {
  for (const [re, app, name] of APPS) if (re.test(appId)) return { app, appName: name };
  return { app: "other", appName: appId.replace(/\.exe$/i, "").split(/[!\\_]/).pop() || "Player" };
}

// U+FFFC shows up in some browser titles (an inline image placeholder).
const clean = (s) => (s == null ? null : String(s).replace(/￼/g, "").replace(/\s+/g, " ").trim() || null);

export const windowsMedia = {
  name: "windows-media",
  start(update) {
    if (!existsSync(EXE)) {
      console.log("now-playing: media helper not built; run: dotnet build helpers/media-session -c Release");
      return;
    }
    const run = () => {
      const proc = spawn(EXE, [], { windowsHide: true });
      proc.stdout.setEncoding("utf8");
      let buf = "";
      proc.stdout.on("data", (chunk) => {
        buf += chunk;
        let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i).trim();
          buf = buf.slice(i + 1);
          if (!line.startsWith("{")) continue;
          let msg;
          try { msg = JSON.parse(line); } catch { continue; }
          if (!msg.sessions) continue;
          update(msg.sessions.map((s) => ({
            id: `windows-media:${s.appId}`,
            provider: "windows-media",
            ...appOf(s.appId),
            title: clean(s.title),
            artist: clean(s.artist),
            album: clean(s.album),
            playing: !!s.playing,
            positionMs: s.positionMs ?? null,
            durationMs: s.durationMs ?? null,
            current: !!s.current,
            art: s.art ? { key: s.artKey, type: s.artType, bytes: Buffer.from(s.art, "base64") } : null,
          })));
        }
      });
      proc.on("error", (e) => console.log("now-playing: media helper failed:", e.message));
      proc.on("exit", () => { update([]); setTimeout(run, 5000); });
    };
    run();
  },
};
