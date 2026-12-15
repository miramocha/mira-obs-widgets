// Lights keys from the /api/keys stream. See index.html for the query options.
import { KEYS } from "./layout.js";

const params = new URLSearchParams(location.search);
const scale = Math.min(4, Math.max(0.5, parseFloat(params.get("scale")) || 1));
document.documentElement.style.fontSize = `${16 * scale}px`;
const theme = (params.get("theme") || "").toLowerCase();
if (["pastel", "ember", "dreamy"].includes(theme)) document.body.classList.add(theme);
if (params.get("preview")) document.body.classList.add("preview");
if (params.get("mouse") === "off") document.body.classList.add("no-mouse");

const MIN_PRESS_MS = 80;      // quick taps stay lit at least this long
const IDLE_MS = 20000;        // the star falls asleep after this
const board = document.getElementById("board");
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const sparkly = theme === "dreamy" && !reduced;

const els = new Map(); // id -> element
for (const k of KEYS) {
  const el = document.createElement("div");
  el.className = k.cap.length > 1 ? "key wide" : "key";
  el.textContent = k.cap;
  el.style.gridArea = `${k.row} / ${k.col} / auto / span ${k.span}`;
  document.getElementById("keys").append(el);
  els.set(k.id, el);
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

// The key springs back; CSS .pop does the stretch and wobble.
function release(el) {
  el.classList.remove("down");
  el.classList.add("pop");
}
for (const el of els.values()) el.addEventListener("animationend", (e) => { if (e.animationName === "pop") el.classList.remove("pop"); });

// The whole board dips a little with each press.
let dip = null;
function bounce() {
  if (reduced) return;
  dip?.cancel();
  dip = board.animate(
    { scale: ["1 1", "1.006 0.982", "0.997 1.008", "1 1"], easing: "ease-out" },
    { duration: 260 },
  );
}

function set(id, down) {
  const el = els.get(id);
  if (!el) return;
  if (down) {
    if (pressedAt.has(id)) return;
    clearTimeout(releases.get(id));
    pressedAt.set(id, performance.now());
    el.classList.remove("pop");
    el.classList.add("down");
    bounce();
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
  const ids = KEYS.filter((k) => "WASDQERFG".includes(k.cap) || ["Shift", "Space"].includes(k.cap)).map((k) => k.id);
  ids.push("Mouse1", "Mouse1", "Mouse2", "Mouse5");
  setInterval(() => {
    const id = ids[Math.floor(Math.random() * ids.length)];
    set(id, true);
    setTimeout(() => set(id, false), 60 + Math.random() * 500);
    if (Math.random() < 0.1) wheel(Math.random() < 0.5 ? 1 : -1);
  }, 180);
} else {
  const stream = new EventSource("/api/keys"); // reconnects by itself
  stream.onmessage = (e) => handle(JSON.parse(e.data));
  stream.onerror = () => handle({ held: [] }); // never leave a key stuck
}
