const params = new URLSearchParams(location.search);
const show = (params.get("show") || "gpu,cpu").split(",").map((s) => s.trim().toLowerCase());
const fahrenheit = params.get("unit")?.toLowerCase() === "f";
if (params.get("layout") === "column") document.body.classList.add("column");
if (params.get("preview")) document.body.classList.add("preview");
// Size: ?scale=1.5 etc. Open Props sizes are rem-based, so scaling the root
// font size scales the whole card; pixel-based motion is multiplied below.
const SCALE = Math.min(4, Math.max(0.5, parseFloat(params.get("scale")) || 1));
document.documentElement.style.fontSize = `${16 * SCALE}px`;

// Themes: pastel (default), dark (glass cards), ember (dark with a warm tint), dreamy (kawaii room).
const theme = (params.get("theme") || "pastel").toLowerCase();
if (theme === "pastel" || !["dark", "ember", "dreamy"].includes(theme)) document.body.classList.add("pastel");
if (theme === "ember") document.body.classList.add("ember");
if (theme === "dreamy") document.body.classList.add("dreamy");

// Motion strength: ?motion=off | (default) | big
const motion = (params.get("motion") || "on").toLowerCase();
const AMP = motion === "off" ? 0 : motion === "big" ? 2.2 : 1;
document.body.classList.toggle("motion-off", AMP === 0);

// Particles (embers, flames, frost), only with motion on.
const fx = AMP > 0 ? await import("./fx.js") : null;
fx?.setScale(SCALE);

// ?demo=1 feeds fake readings that sweep through every level, for tuning the look.
const demo = params.has("demo");

// Temperature levels in °C: [warm from, hot from, critical from]. Frost below COLD.
// Shared with the caution band, which shows while a reading is critical.
import { LEVELS, COLD } from "/shared/levels.js";
const BAR_MIN = 30, BAR_MAX = 100;
const HISTORY = 60; // sparkline samples, one per second

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

// Damped spring: k = stiffness, d = damping. Low damping overshoots (bouncy).
class Spring {
  constructor(k, d, x = 0) { this.k = k; this.d = d; this.x = x; this.v = 0; this.target = x; }
  step(dt) {
    const a = -this.k * (this.x - this.target) - this.d * this.v;
    this.v += a * dt;
    this.x += this.v * dt;
    return this.x;
  }
}

const tpl = document.getElementById("card");
const root = document.getElementById("cards");
const cards = {};
// Dreamy star stickers sit in a layer above the particle canvas (fx.js appends it to body first).
const stickers = theme === "dreamy" ? document.body.appendChild(Object.assign(document.createElement("div"), { className: "stickers" })) : null;

for (const key of show) {
  if (!(key in LEVELS)) continue;
  const el = tpl.content.firstElementChild.cloneNode(true);
  el.querySelector(".label").textContent = key.toUpperCase();
  el.querySelector(".unit").textContent = fahrenheit ? "°F" : "°C";
  // Each sparkline needs its own gradient id.
  const gradId = `spark-${key}`;
  el.querySelector(".spark linearGradient").id = gradId;
  el.querySelector(".spark .area").setAttribute("fill", `url(#${gradId})`);
  el.style.setProperty("--sheen-delay", `${-Math.random() * 7}s`);
  el.hidden = true;
  root.append(el);
  const star = el.querySelector(".star");
  let host = null;
  if (stickers) {
    host = document.createElement("div");
    host.className = "star-host";
    host.hidden = true;
    host.append(star);
    stickers.append(host);
  } else star.remove();
  cards[key] = {
    key, el, host,
    content: el.querySelector(".content"),
    value: el.querySelector(".value"),
    fill: el.querySelector(".fill"),
    line: el.querySelector(".spark .line"),
    area: el.querySelector(".spark .area"),
    digits: [],
    history: [],
    temp: null,
    load: 0,
    level: null,
    crit: false,
    squish: new Spring(300, 12), // number squash: + = squashed
    body: new Spring(220, 9),    // card squash from pops and landings
    heat: new Spring(40, 12),    // card stretch from temperature: + = taller
    bar: new Spring(90, 9, 0),   // bar width in %
    phase: Math.random(),        // idle bob phase
    seed: Math.random() * 10,    // tilt phase
    angle: Math.random() * 360,  // glow ring angle
  };
}

// Dreamy star: blink every 2.5-6 s, sometimes twice. CSS shows the closed eyes while .blink is on.
if (theme === "dreamy" && AMP > 0) {
  for (const c of Object.values(cards)) {
    const blink = () => {
      c.host.classList.add("blink");
      setTimeout(() => c.host.classList.remove("blink"), 130);
      if (Math.random() < 0.25) setTimeout(() => {
        c.host.classList.add("blink");
        setTimeout(() => c.host.classList.remove("blink"), 110);
      }, 260);
      setTimeout(blink, 2500 + Math.random() * 3500);
    };
    setTimeout(blink, 1000 + Math.random() * 3000);
  }
}

const shortName = (n = "") =>
  n.replace(/^(NVIDIA|AMD|Intel\(R\))\s+/i, "").replace(/GeForce\s+/i, "").replace(/\(R\)|\(TM\)|CPU|Processor/gi, "").replace(/\s+/g, " ").trim();

// ---------- rolling digits ----------

function setNumber(c, n) {
  const str = String(n);
  if (c.digits.length !== str.length) {
    c.value.textContent = "";
    c.digits = [...str].map((_, i) => {
      const digit = document.createElement("span");
      digit.className = "digit";
      const reel = document.createElement("span");
      reel.className = "reel";
      reel.style.transitionDelay = `${i * 40}ms`;
      for (let d = 0; d <= 9; d++) reel.append(Object.assign(document.createElement("span"), { textContent: d }));
      digit.append(reel);
      c.value.append(digit);
      return reel;
    });
    c.value.offsetHeight; // start from 0 so the first value rolls in
  }
  [...str].forEach((ch, i) => { c.digits[i].style.transform = `translateY(${-Number(ch)}em)`; });
}

// ---------- sparkline ----------

function drawSpark(c) {
  const h = c.history;
  if (h.length < 2) { c.line.removeAttribute("d"); c.area.removeAttribute("d"); return; }
  let lo = Math.min(...h), hi = Math.max(...h);
  if (hi - lo < 8) { const mid = (hi + lo) / 2; lo = mid - 4; hi = mid + 4; }
  const x0 = HISTORY - h.length;
  // Newest sample at the right edge (x = 59).
  const pts = h.map((v, i) => `${x0 + i},${(18 - ((v - lo) / (hi - lo)) * 16).toFixed(2)}`);
  const line = "M" + pts.join(" L");
  c.line.setAttribute("d", line);
  c.area.setAttribute("d", `${line} L${HISTORY - 1},20 L${x0},20 Z`);
}

// ---------- data -> card ----------

// Keep a star host on top of its card's untransformed box; the frame loop copies the transform.
function syncHost(c) {
  const h = c.host.style, el = c.el;
  h.left = `${el.offsetLeft}px`;
  h.top = `${el.offsetTop}px`;
  h.width = `${el.offsetWidth}px`;
  h.height = `${el.offsetHeight}px`;
}

function render(key, s) {
  const c = cards[key];
  if (!c) return;
  const el = c.el;
  if (!s || s.temp == null) { el.hidden = true; if (c.host) c.host.hidden = true; c.temp = null; c.level = null; return; }
  el.hidden = false;

  const [warm, hot, crit] = LEVELS[key];
  const level = s.temp >= hot ? "hot" : s.temp >= warm ? "warm" : "ok";
  const isCrit = s.temp >= crit;
  const rank = { ok: 0, warm: 1, hot: 2 };

  // Level pop: a big squash when the color changes (bigger going up).
  if (c.level && level !== c.level) c.body.v += (rank[level] > rank[c.level] ? 1.3 : 0.6) * AMP;
  if (isCrit && !c.crit) c.body.v += 1.6 * AMP;
  // Number squish: scaled by how far the temperature moved.
  if (c.temp != null) {
    const delta = Math.abs(s.temp - c.temp);
    if (delta >= 1) c.squish.v += Math.min(delta, 6) * 0.35 * AMP;
  }
  c.level = level;
  c.crit = isCrit;
  c.temp = s.temp;
  c.load = clamp((s.load ?? 0) / 100, 0, 1);
  el.dataset.level = level;
  el.classList.toggle("crit", isCrit);
  el.classList.toggle("cold", s.temp < COLD);
  if (c.host) {
    c.host.hidden = false;
    c.host.dataset.level = level;
    c.host.classList.toggle("crit", isCrit);
    c.host.classList.toggle("cold", s.temp < COLD);
    syncHost(c);
  }
  el.style.setProperty("--cold", clamp((COLD - s.temp) / 15 + 0.25, 0, 1) * (s.temp < COLD ? 1 : 0));

  const shown = fahrenheit ? s.temp * 9 / 5 + 32 : s.temp;
  setNumber(c, Math.round(shown));
  el.querySelector(".name").textContent = shortName(s.name);

  c.history.push(s.temp);
  if (c.history.length > HISTORY) c.history.shift();
  drawSpark(c);

  // Heat stretch: taller when hot, a little squat when cool.
  c.heat.target = clamp((s.temp - 55) / 40, -0.5, 1) * 0.035 * AMP;
  c.bar.target = clamp((s.temp - BAR_MIN) / (BAR_MAX - BAR_MIN), 0, 1) * 100;
  if (AMP === 0) {
    c.fill.style.width = `${c.bar.target}%`;
    el.style.setProperty("--glow", (0.3 + 0.7 * c.load).toFixed(3));
  }

  el.querySelector(".load").textContent = s.load != null ? `${Math.round(s.load)}% load` : "";
  let extra = "";
  if (key === "gpu" && s.memUsed != null && s.memTotal) extra = `${(s.memUsed / 1024).toFixed(1)}/${Math.round(s.memTotal / 1024)} GB`;
  else if (s.power != null) extra = `${Math.round(s.power)} W`;
  el.querySelector(".extra").textContent = extra;
}

// ---------- animation loop ----------

let last = performance.now();
function frame(now) {
  const dt = Math.min((now - last) / 1000, 1 / 30);
  last = now;
  const t = now / 1000;

  for (const c of Object.values(cards)) {
    if (c.el.hidden) continue;
    const l = c.load;
    const px = AMP * SCALE;

    // Idle bob: slow drift at low load, quick hops at high load.
    const prevPhase = c.phase;
    c.phase += dt * (0.35 + 1.4 * l);
    const drift = Math.sin(c.phase * Math.PI * 2) * 2;
    const hop = -Math.abs(Math.sin(c.phase * Math.PI)) * 5;
    let x = 0;
    let y = (drift * (1 - l) + hop * l) * px;
    // Landing squash at the bottom of each hop.
    if (l > 0.3 && Math.floor(c.phase) !== Math.floor(prevPhase)) c.body.v += 0.6 * l * AMP;

    const squish = clamp(c.squish.step(dt), -0.35, 0.35);
    const body = clamp(c.body.step(dt), -0.25, 0.25);
    const heat = c.heat.step(dt);
    const bar = clamp(c.bar.step(dt), 0, 100);

    // Hot: a slight buzz. Critical: a real shake.
    if (c.crit) {
      x += (Math.sin(t * 61) + Math.sin(t * 89)) * 1.4 * px;
      y += (Math.sin(t * 47) + Math.sin(t * 71)) * 1.0 * px;
    } else if (c.level === "hot") {
      x += (Math.sin(t * 37) + Math.sin(t * 53)) * 0.4 * px;
    }

    // Slow 3D tilt, with the content shifting a little against it for parallax.
    const tiltAmp = Math.min(AMP, 1.5);
    const ry = Math.sin(t * 0.37 + c.seed) * 7 * tiltAmp;
    const rx = Math.sin(t * 0.29 + c.seed * 2) * 4 * tiltAmp;

    const sy = 1 + heat - body;
    const sx = 1 - heat * 0.5 + body * 0.6;
    c.el.style.transform =
      `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) perspective(${(700 * SCALE).toFixed(0)}px) ` +
      `rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
    if (c.host) { syncHost(c); c.host.style.transform = c.el.style.transform; }
    c.content.style.transform = `translate(${(ry * 0.35 * SCALE).toFixed(2)}px, ${(-rx * 0.35 * SCALE).toFixed(2)}px)`;
    c.value.style.transform = `scale(${(1 + squish * 0.5).toFixed(4)}, ${(1 - squish).toFixed(4)})`;
    c.fill.style.width = `${bar.toFixed(2)}%`;

    // Glow ring: spins faster and burns brighter with load.
    c.angle = (c.angle + dt * (40 + 500 * l)) % 360;
    c.el.style.setProperty("--angle", `${c.angle.toFixed(1)}deg`);
    c.el.style.setProperty("--glow", (0.3 + 0.7 * l).toFixed(3));

    // Particles: frost when cool, embers when warm, flames when hot, an inferno when critical.
    if (fx && c.temp != null) {
      const [warm, hot] = LEVELS[c.key];
      let embers = 0, flames = 0, frost = 0;
      if (c.crit) { embers = 40; flames = 80; }
      else if (c.temp >= hot) { embers = Math.min(12 + (c.temp - hot) * 3, 40); flames = Math.min(25 + (c.temp - hot) * 5, 60); }
      else if (c.temp >= warm) embers = 2 + 6 * (c.temp - warm) / (hot - warm);
      else if (c.temp < COLD) frost = 2 + 6 * clamp((COLD - c.temp) / 15, 0, 1);
      fx.emit(c.el, "ember", embers * AMP, dt, AMP);
      fx.emit(c.el, "flame", flames * AMP, dt, AMP);
      fx.emit(c.el, "frost", frost * AMP, dt, AMP);
    }
  }
  fx?.step(dt, t);
  requestAnimationFrame(frame);
}
if (AMP > 0) requestAnimationFrame(frame);

// ---------- data ----------

let demoLoad = 0.3;
function demoStats() {
  const s = performance.now() / 1000;
  demoLoad = clamp(demoLoad + (Math.random() - 0.5) * 0.25, 0, 1);
  const temp = Math.round(64 + 33 * Math.sin(s / 6));
  return {
    gpu: { name: "Demo GPU", temp, load: demoLoad * 100, memUsed: 4096, memTotal: 12288 },
    cpu: { name: "Demo CPU", temp: temp + 4, load: (1 - demoLoad) * 100, power: 60 },
  };
}

async function tick() {
  try {
    const data = demo ? demoStats() : await (await fetch("/api/stats", { cache: "no-store" })).json();
    for (const key of Object.keys(cards)) render(key, data[key]);
  } catch {
    for (const key of Object.keys(cards)) render(key, null);
  }
}

tick();
setInterval(tick, 1000);
