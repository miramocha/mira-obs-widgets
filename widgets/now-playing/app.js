// Now playing card: polls /api/now-playing once a second and moves the progress bar smoothly
// between polls. See index.html for the query options.

const params = new URLSearchParams(location.search);
const appParam = (params.get("app") || "spotify").toLowerCase();
const apps = appParam === "all" ? "" : appParam;
const showPaused = params.get("paused") === "show";
const HIDE_AFTER_PAUSE_MS = 5000;

const SCALE = Math.min(4, Math.max(0.5, parseFloat(params.get("scale")) || 1));
document.documentElement.style.fontSize = `${16 * SCALE}px`;
const theme = (params.get("theme") || "").toLowerCase();
if (["pastel", "ember", "dreamy"].includes(theme)) document.body.classList.add(theme);
// Motion strength, same option as pc-stats: ?motion=off | (default) | big
const motion = matchMedia("(prefers-reduced-motion: reduce)").matches ? "off" : (params.get("motion") || "on").toLowerCase();
if (["off", "big"].includes(motion)) document.body.classList.add(`motion-${motion}`);
if (params.get("preview")) document.body.classList.add("preview");

const $ = (id) => document.getElementById(id);
const np = $("np"), art = $("art"), titleBox = np.querySelector(".title");

let track = null;      // last track from the server
let fetchedAt = 0;     // when it arrived, to move the position on between polls
let pausedSince = null;
let shownKey = null;   // id + title of what is on the card
let artUrl = null;

const fmt = (ms) => {
  if (ms == null || !Number.isFinite(ms)) return "";
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
};

function restart(cls) {
  np.classList.remove("enter", "leave", "bump");
  void np.offsetWidth;
  np.classList.add(cls);
}

function show() {
  if (!np.hidden && !np.classList.contains("leave")) return;
  np.hidden = false;
  restart("enter");
}
function hide() {
  if (np.hidden || np.classList.contains("leave")) return;
  restart("leave");
  setTimeout(() => { if (np.classList.contains("leave")) np.hidden = true; }, 350);
}

// Average the album art into an accent color, nudged toward bright and saturated.
function accentFrom(img) {
  try {
    const c = document.createElement("canvas");
    c.width = c.height = 12;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(img, 0, 0, 12, 12);
    const d = g.getImageData(0, 0, 12, 12).data;
    let r = 0, gr = 0, b = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) {
      const max = Math.max(d[i], d[i + 1], d[i + 2]), min = Math.min(d[i], d[i + 1], d[i + 2]);
      const w = 1 + (max - min) / 32; // weigh colorful pixels more than grays
      r += d[i] * w; gr += d[i + 1] * w; b += d[i + 2] * w; n += w;
    }
    np.style.setProperty("--accent", `oklch(from rgb(${r / n} ${gr / n} ${b / n}) max(l, 0.72) max(c, 0.12) h)`);
  } catch { /* keep the old accent */ }
}
art.addEventListener("load", () => { art.classList.add("on"); accentFrom(art); });
art.addEventListener("error", () => art.classList.remove("on"));

function setTitle(text) {
  const span = $("title");
  span.textContent = text;
  titleBox.classList.remove("marquee");
  requestAnimationFrame(() => {
    const over = span.scrollWidth - titleBox.clientWidth;
    if (over > 4) {
      titleBox.style.setProperty("--shift", `${over + 8}px`);
      titleBox.style.setProperty("--marquee-time", `${Math.max(6, over / 25 + 4)}s`);
      titleBox.classList.add("marquee");
    }
  });
}

function render(t) {
  const key = t ? `${t.id}\u001f${t.title}\u001f${t.artist}` : null;
  if (key !== shownKey && t) {
    const wasShown = shownKey != null && !np.hidden;
    shownKey = key;
    setTitle(t.title ?? "");
    $("artist").textContent = [t.artist, t.album].filter(Boolean).join(" — ");
    $("app").textContent = t.appName ?? "";
    if (wasShown) restart("bump");
  }
  if (t && t.artUrl !== artUrl) {
    artUrl = t.artUrl;
    art.classList.remove("on");
    if (artUrl) art.src = artUrl; else art.removeAttribute("src");
  }
  np.classList.toggle("playing", !!t?.playing);

  if (!t) { pausedSince = null; hide(); return; }
  if (t.playing) { pausedSince = null; show(); return; }
  pausedSince ??= Date.now();
  if (showPaused || Date.now() - pausedSince < HIDE_AFTER_PAUSE_MS) show(); else hide();
}

// ?demo=1 plays a made-up track, for checking the look.
const demoTrack = () => ({
  id: "demo", title: "Demo song", artist: "Demo artist", album: "Demo album", appName: "Spotify", artUrl: null,
  playing: true, durationMs: 200000, positionMs: performance.now() % 200000,
});

async function poll() {
  if (params.get("demo")) {
    track = demoTrack();
    fetchedAt = performance.now();
    return render(track);
  }
  try {
    const res = await fetch(`/api/now-playing${apps ? `?app=${encodeURIComponent(apps)}` : ""}`, { cache: "no-store" });
    const data = await res.json();
    track = data.track;
    fetchedAt = performance.now();
  } catch {
    track = null;
  }
  render(track);
}

// Progress bar and clock, every frame.
function frame(now) {
  const t = track;
  const live = !t?.durationMs;
  np.querySelector(".time").classList.toggle("live", live);
  if (t && !live) {
    const pos = Math.min(t.durationMs, (t.positionMs ?? 0) + (t.playing ? now - fetchedAt : 0));
    $("fill").style.width = `${(pos / t.durationMs) * 100}%`;
    $("pos").textContent = fmt(pos);
    $("dur").textContent = fmt(t.durationMs);
  } else if (t) {
    $("pos").textContent = t.playing ? "Live" : "Paused";
  }
  requestAnimationFrame(frame);
}

// ---------- dreamy theme: star blinks and rising music notes ----------

if (theme === "dreamy" && motion !== "off") {
  const pick = (a) => a[Math.floor(Math.random() * a.length)];

  // Blink every 2.5-6 s, sometimes twice. CSS swaps to the closed eyes while .blink is on.
  const blinkOnce = (ms) => { np.classList.add("blink"); setTimeout(() => np.classList.remove("blink"), ms); };
  const blink = () => {
    blinkOnce(130);
    if (Math.random() < 0.25) setTimeout(() => blinkOnce(110), 260);
    setTimeout(blink, 2500 + Math.random() * 3500);
  };
  setTimeout(blink, 1500);

  // While playing, now and then squeeze the eyes into >< for a second or two, like singing along.
  const squint = () => {
    if (np.classList.contains("playing")) {
      np.classList.add("squint");
      setTimeout(() => np.classList.remove("squint"), 1100 + Math.random() * 900);
    }
    setTimeout(squint, 4000 + Math.random() * 5000);
  };
  setTimeout(squint, 3000);

  // Singing: jump to a random vowel mouth (never the same twice in a row); quicker during >< eyes.
  const VOWELS = ["a", "e", "i", "o", "u"];
  const sing = () => {
    if (np.classList.contains("playing")) {
      const choices = VOWELS.filter((v) => v !== np.dataset.mouth);
      np.dataset.mouth = pick(choices);
    }
    const fast = np.classList.contains("squint");
    setTimeout(sing, fast ? 110 + Math.random() * 120 : 160 + Math.random() * 220);
  };
  sing();

  // A pastel note floats up from the album art every so often while playing.
  const notes = $("notes");
  const GLYPHS = ["♪", "♫", "♬", "♩"];
  const COLORS = ["#f48fb1", "#b39ddb", "#81d4fa", "#ffd66e", "#f7a0ab"];
  const spawn = () => {
    if (!np.hidden && np.classList.contains("playing") && !np.classList.contains("leave")) {
      const n = document.createElement("span");
      n.className = "note";
      n.textContent = pick(GLYPHS);
      n.style.setProperty("--c", pick(COLORS));
      n.style.setProperty("--dx", `${(Math.random() * 2 - 0.6) * 2.5}rem`);
      n.style.setProperty("--rot", `${(Math.random() * 2 - 1) * 25}deg`);
      n.style.setProperty("--size", `${1 + Math.random() * 0.6}rem`);
      n.style.setProperty("--t", `${2.2 + Math.random() * 1.2}s`);
      n.style.left = `${(Math.random() - 0.5) * 3}rem`;
      n.addEventListener("animationend", () => n.remove());
      notes.append(n);
    }
    setTimeout(spawn, 650 + Math.random() * 700);
  };
  spawn();
}

poll();
setInterval(poll, 1000);
requestAnimationFrame(frame);
