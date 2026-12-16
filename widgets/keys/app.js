// Lights keys from the /api/keys stream. See index.html for the query options.
import { LAYOUTS, layoutName } from "./layout.js";

const params = new URLSearchParams(location.search);
const scale = Math.min(4, Math.max(0.5, parseFloat(params.get("scale")) || 1));
document.documentElement.style.fontSize = `${16 * scale}px`;
const theme = (params.get("theme") || "").toLowerCase();
if (["pastel", "ember", "dreamy"].includes(theme)) document.body.classList.add(theme);
if (params.get("preview")) document.body.classList.add("preview");
const boardName = layoutName(params.get("keyboard"));
const KEYS = LAYOUTS[boardName];
const full = boardName !== "half"; // placed by x and y in key units, not on the half board's grid
if (params.get("mouse") === "off") document.body.classList.add("no-mouse");

const MIN_PRESS_MS = 80;      // quick taps stay lit at least this long
const IDLE_MS = 20000;        // the star falls asleep after this
const board = document.getElementById("board");
// Motion strength, same option as pc-stats: ?motion=off | (default) | big
const motion = matchMedia("(prefers-reduced-motion: reduce)").matches ? "off" : (params.get("motion") || "on").toLowerCase();
const AMP = motion === "off" ? 0 : motion === "big" ? 2.2 : 1;
document.body.classList.toggle("motion-off", AMP === 0);
const sparkly = theme === "dreamy" && AMP > 0;

const els = new Map(); // id -> element
for (const k of KEYS) {
  const el = document.createElement("div");
  el.className = k.cap.length > 1 ? "key wide" : "key";
  el.textContent = k.cap;
  if (full) {
    el.style.cssText = `left:calc(${k.x} * var(--pitch));top:calc(${k.y} * var(--pitch));width:calc(${k.w} * var(--pitch) - var(--gap));height:calc(${k.h} * var(--pitch) - var(--gap))`;
  } else el.style.gridArea = `${k.row} / ${k.col} / auto / span ${k.span}`;
  document.getElementById("keys").append(el);
  els.set(k.id, el);
}
if (full) {
  const keysEl = document.getElementById("keys");
  keysEl.classList.add("full");
  keysEl.style.width = `calc(${Math.max(...KEYS.map((k) => k.x + k.w))} * var(--pitch) - var(--gap))`;
  keysEl.style.height = `calc(${Math.max(...KEYS.map((k) => k.y + k.h))} * var(--pitch) - var(--gap))`;
}
for (const el of document.querySelectorAll("[data-k]")) els.set(el.dataset.k, el);

const pressedAt = new Map(); // id -> time, while down
const releases = new Map();  // id -> timer, for taps shorter than MIN_PRESS_MS
let recent = [];             // press times, for the star's >< face
let lastInput = performance.now();

function active() {
  lastInput = performance.now();
  board.classList.remove("idle");
}

// ---------- motion: the same springs, bob and tilt as the pc-stats cards ----------

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

// Damped spring: k = stiffness, d = damping. Low damping overshoots (bouncy).
class Spring {
  constructor(k, d) { this.k = k; this.d = d; this.x = 0; this.v = 0; this.target = 0; }
  step(dt) {
    this.v += (-this.k * (this.x - this.target) - this.d * this.v) * dt;
    this.x += this.v * dt;
    return this.x;
  }
}

const content = document.getElementById("content");
const body = new Spring(220, 9); // whole-board squash

// The star is its own character: it trails the board's corner on loose springs, and squashes by itself.
const starEl = document.getElementById("star");
const starX = new Spring(240, 13), starY = new Spring(240, 13); // offset in px at scale 1
const starSquash = new Spring(260, 9);                          // + = flat
const later = (ms, fn) => setTimeout(fn, ms);                   // it reacts just after the board
let boardW = 0, boardH = 0; // in px at scale 1
const measure = () => {
  boardW = board.offsetWidth / scale; boardH = board.offsetHeight / scale;
  // The Ctrl squish widens the board by up to ~8% (half each side); wide boards need more room than the 28px padding.
  document.body.style.setProperty("--xpad", `${Math.max(0, boardW * 0.08 - 28) / 16}rem`);
};
new ResizeObserver(measure).observe(board);

const springs = new Map();       // element -> its squash spring: + = flat, - = stretched
for (const el of els.values()) {
  const s = new Spring(300, 12);
  s.give = el.matches(".key:not(.wide)") ? 1 : 0.7; // wide keys and mouse parts move less
  springs.set(el, s);
}

function press(el) {
  const s = springs.get(el);
  el.classList.add("down");
  s.target = 0.08 * AMP;             // held keys stay a little flat
  s.v += 6 * AMP;
  body.v += 0.9 * AMP;
  starSquash.v += 0.8 * AMP;
}
function release(el) {
  const s = springs.get(el);
  el.classList.remove("down");
  s.target = 0;
  s.v -= 6.5 * AMP;                    // springs up past its full height, then wobbles
}

// Space makes the whole board jump: it stretches on takeoff and squashes on landing.
// Height is in px at scale 1; the peak is JUMP_V² / (2 * GRAVITY), about 22 px.
const SPACE = KEYS.find((k) => k.cap === "Space")?.id;
const JUMP_V = 210, GRAVITY = 1000;
let jumpY = 0, jumpV = 0;
function jump() {
  if (AMP === 0 || jumpY > 0 || jumpV > 0) return; // no double jump
  jumpV = JUMP_V;
  body.v = -2.2 * AMP;
  later(70, () => { starY.v -= 180 * Math.min(AMP, 1.5); starSquash.v -= 4.5 * AMP; });
}

// Ctrl ducks: the board stays squished while it is held. With a movement key down as well
// it also leans back, like a slide.
const idOf = (cap) => KEYS.find((k) => k.cap === cap)?.id;
const isDown = (id) => !!els.get(id)?.classList.contains("down");
const CTRLS = KEYS.filter((k) => k.cap === "Ctrl").map((k) => k.id), MOVE = ["W", "A", "S", "D"].map(idOf);
// Mouse movement nudges only the mouse drawing: a loose spring chases the (smoothed, capped)
// mouse speed, so it overshoots and bounces back when the mouse stops.
const mouseEl = document.getElementById("mouse");
const MOUSE_CAP = 12; // px at scale 1
const nudgeX = new Spring(170, 9), nudgeY = new Spring(170, 9);
let lookY = 0, mouseDX = 0, mouseDY = 0, mouseVX = 0, mouseVY = 0;
const duck = new Spring(220, 14); // 0 standing, about 0.22 ducked
const lean = new Spring(160, 14); // degrees

let last = performance.now(), phase = 0, angle = 0;
let energy = 0; // 0..1 from presses per second; does what CPU/GPU load does on the cards
function frame(now) {
  const dt = Math.min((now - last) / 1000, 1 / 30);
  last = now;
  const t = now / 1000, px = AMP * scale;
  energy += (Math.min(recent.length / 8, 1) - energy) * Math.min(dt * 3, 1);

  // Slow drift when idle, quick hops during fast input, with a landing squash.
  const prev = phase;
  phase += dt * (0.35 + 1.4 * energy);
  if (energy > 0.3 && Math.floor(phase) !== Math.floor(prev)) body.v += 0.3 * energy * AMP;
  if (jumpY > 0 || jumpV > 0) {
    jumpV -= GRAVITY * dt;
    jumpY += jumpV * dt;
    if (jumpY <= 0) { jumpY = jumpV = 0; body.v += 2 * AMP; later(60, () => { starSquash.v += 5 * AMP; }); }
  }
  const y = -jumpY * Math.min(AMP, 1.5) * scale + (Math.sin(phase * Math.PI * 2) * 2 * (1 - energy) - Math.abs(Math.sin(phase * Math.PI)) * 5 * energy) * px;

  // Gentler tilt than the cards: the board is twice as wide, and keys must stay readable.
  const tilt = Math.min(AMP, 1.5);
  const ry = Math.sin(t * 0.37) * 4 * tilt, rx = Math.sin(t * 0.29 + 1) * 2.5 * tilt;
  const b = clamp(body.step(dt), -0.14, 0.14);
  const ducked = CTRLS.some(isDown);
  duck.target = ducked ? 0.22 * Math.min(AMP, 1.5) : 0;
  lean.target = ducked && MOVE.some(isDown) ? 2 * Math.min(AMP, 1.5) : 0;
  const d = duck.step(dt), sk = lean.step(dt);
  const mcap = MOUSE_CAP * Math.min(AMP, 1.5);
  mouseVX += (mouseDX / dt - mouseVX) * Math.min(dt * 12, 1);
  mouseVY += (mouseDY / dt - mouseVY) * Math.min(dt * 12, 1);
  mouseDX = mouseDY = 0;
  nudgeX.target = clamp(mouseVX * 0.004, -1, 1) * mcap;
  nudgeY.target = clamp(mouseVY * 0.004, -1, 1) * mcap * 0.6;
  mouseEl.style.transform = `translate(${(nudgeX.step(dt) * scale).toFixed(2)}px, ${(nudgeY.step(dt) * scale).toFixed(2)}px)`;
  board.style.transform =
    `translateY(${y.toFixed(2)}px) perspective(${1000 * scale}px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) ` +
    `skewX(${sk.toFixed(2)}deg) scale(${(1 + b * 0.6 + d * 0.35).toFixed(4)}, ${(1 - b - d).toFixed(4)})`;
  content.style.transform = `translate(${(ry * 0.35 * scale).toFixed(2)}px, ${(-rx * 0.35 * scale).toFixed(2)}px)`;

  // Where the board's top-right corner went, ignoring the small tilt; the star springs after it.
  const sx = b * 0.6 + d * 0.35, sy = b + d;
  starX.target = boardW / 2 * sx - boardH * Math.tan(sk * Math.PI / 180);
  starY.target = y / scale + boardH * sy;
  starSquash.target = ducked ? 0.16 * Math.min(AMP, 1.5) : 0;
  board.classList.toggle("duck", ducked);
  board.classList.toggle("air", jumpY > 0);
  // Eyes rise while airborne.
  lookY += ((jumpY > 0 ? -1.4 : 0) - lookY) * Math.min(dt * 14, 1);
  starEl.style.setProperty("--ly", lookY.toFixed(2));
  const q = clamp(starSquash.step(dt), -0.2, 0.3);
  starEl.style.transform =
    `translate(${(starX.step(dt) * scale).toFixed(2)}px, ${(Math.max(starY.step(dt), -44) * scale).toFixed(2)}px) scale(${(1 + q * 0.6).toFixed(4)}, ${(1 - q).toFixed(4)})`;

  for (const [el, s] of springs) {
    if (!s.target && Math.abs(s.x) < 0.0005 && Math.abs(s.v) < 0.005) {
      if (s.x) { s.x = s.v = 0; el.style.transform = ""; }
      continue;
    }
    const q = clamp(s.step(dt), -0.42, 0.42) * s.give;
    el.style.transform = `translateY(${(q * 1.8 * 16 * scale).toFixed(2)}px) scale(${(1 + q * 0.5).toFixed(4)}, ${(1 - q).toFixed(4)})`;
  }

  angle = (angle + dt * (40 + 500 * energy)) % 360;
  board.style.setProperty("--angle", `${angle.toFixed(1)}deg`);
  board.style.setProperty("--glow", (0.3 + 0.7 * energy).toFixed(3));
  requestAnimationFrame(frame);
}
if (AMP > 0) requestAnimationFrame(frame);

// ---------- presses ----------

function set(id, down) {
  const el = els.get(id);
  if (!el) return;
  if (down) {
    if (pressedAt.has(id)) return;
    clearTimeout(releases.get(id));
    pressedAt.set(id, performance.now());
    press(el);
    if (id === SPACE) jump();
    recent.push(performance.now());
    active();
    if (sparkly) burst(el);
  } else if (pressedAt.has(id)) {
    const left = MIN_PRESS_MS - (performance.now() - pressedAt.get(id));
    pressedAt.delete(id);
    if (left > 0) releases.set(id, setTimeout(() => release(el), left));
    else release(el);
  }
}

function wheel(dir) {
  const el = els.get("Mouse3");
  el.classList.remove("up", "dn");
  void el.offsetWidth; // restart the animation
  el.classList.add(dir > 0 ? "up" : "dn");
  active();
}

function handle(msg) {
  if (msg.k) set(msg.k, msg.down);
  if (msg.wheel) wheel(msg.wheel);
  if (msg.m && AMP > 0 && params.get("mouse") !== "off") { mouseDX += msg.m[0]; mouseDY += msg.m[1]; active(); }
  if (msg.held) {
    for (const id of [...pressedAt.keys()]) if (!msg.held.includes(id)) set(id, false);
    for (const id of msg.held) set(id, true);
  }
  if ("paused" in msg) board.classList.toggle("away", msg.paused);
}

// ---------- dreamy extras ----------

const COLORS = ["#f48fb1", "#b39ddb", "#81d4fa", "#ffd66e", "#f7a0ab"];
function burst(el) {
  const b = board.getBoundingClientRect(), r = el.getBoundingClientRect();
  for (let i = 0; i < 5; i++) {
    const s = document.createElement("span");
    const a = (i / 5 + Math.random() * 0.15) * Math.PI * 2;
    s.className = "spark";
    s.style.left = `${r.left - b.left + r.width / 2}px`;
    s.style.top = `${r.top - b.top + r.height / 2}px`;
    s.style.setProperty("--dx", `${Math.cos(a) * 2.2}rem`);
    s.style.setProperty("--dy", `${Math.sin(a) * 2.2}rem`);
    s.style.setProperty("--c", COLORS[i]);
    s.addEventListener("animationend", () => s.remove());
    board.append(s);
  }
}
setInterval(() => {
  const now = performance.now();
  recent = recent.filter((t) => now - t < 1000);
  board.classList.toggle("squint", recent.length >= 6);
  if (!pressedAt.size && now - lastInput > IDLE_MS) board.classList.add("idle");
}, 200);
if (sparkly) {
  const blink = () => {
    board.classList.add("blink");
    setTimeout(() => board.classList.remove("blink"), 130);
    setTimeout(blink, 2500 + Math.random() * 3500);
  };
  setTimeout(blink, 1500);
}

// ---------- input ----------

if (params.get("demo")) {
  const ids = KEYS.filter((k) => "WASDQERFG".includes(k.cap) || ["Shift", "Space", "Ctrl"].includes(k.cap)).map((k) => k.id);
  ids.push("Mouse1", "Mouse1", "Mouse2", "Mouse5");
  setInterval(() => {
    const id = ids[Math.floor(Math.random() * ids.length)];
    set(id, true);
    setTimeout(() => set(id, false), 60 + Math.random() * 500);
    if (Math.random() < 0.1) wheel(Math.random() < 0.5 ? 1 : -1);
  }, 180);
} else {
  const stream = new EventSource(`/api/keys?keyboard=${boardName}`); // reconnects by itself
  stream.onmessage = (e) => handle(JSON.parse(e.data));
  stream.onerror = () => handle({ held: [] }); // never leave a key stuck
}
