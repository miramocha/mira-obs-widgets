// Map a player's id (Windows app id or MPRIS player name) to a short app name and a label.
// Chromium browsers on Windows often report a hashed id, shown as "Browser".

const APPS = [
  [/spotify/i, "spotify", "Spotify"],
  [/msedge|microsoftedge/i, "edge", "Edge"],
  [/chrom/i, "chrome", "Chrome"], // chrome, chromium, chromium.instance1234
  [/firefox/i, "firefox", "Firefox"],
  [/opera/i, "opera", "Opera"],
  [/brave/i, "brave", "Brave"],
  [/vivaldi/i, "vivaldi", "Vivaldi"],
  [/zune|music\.ui|mediaplayer/i, "media-player", "Media Player"],
  [/foobar/i, "foobar", "foobar2000"],
  [/vlc/i, "vlc", "VLC"],
  [/mpv/i, "mpv", "mpv"],
  [/rhythmbox/i, "rhythmbox", "Rhythmbox"],
  [/elisa/i, "elisa", "Elisa"],
  [/strawberry/i, "strawberry", "Strawberry"],
  [/^[0-9A-F]{16}$/i, "browser", "Browser"],
];

export function appOf(id = "") {
  for (const [re, app, appName] of APPS) if (re.test(id)) return { app, appName };
  const label = id.replace(/\.exe$/i, "").replace(/\.instance\d+$/i, "").split(/[!\\_.]/).pop() || "Player";
  return { app: "other", appName: label };
}

// U+FFFC shows up in some browser titles (an inline image placeholder).
export const clean = (s) => (s == null ? null : String(s).replace(/￼/g, "").replace(/\s+/g, " ").trim() || null);
