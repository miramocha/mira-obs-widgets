const params = new URLSearchParams(location.search);
const show = (params.get("show") || "gpu,cpu").split(",").map((s) => s.trim().toLowerCase());
const fahrenheit = params.get("unit")?.toLowerCase() === "f";
if (params.get("layout") === "column") document.body.classList.add("column");
if (params.get("preview")) document.body.classList.add("preview");
// Size: ?scale=1.5 etc. Open Props sizes are rem-based, so scaling the root
// font size scales the whole card; pixel-based motion is multiplied below.
const SCALE = Math.min(4, Math.max(0.5, parseFloat(params.get("scale")) || 1));
document.documentElement.style.fontSize = `${16 * SCALE}px`;

// Themes: pastel (default), dark (glass cards), ember (dark + sparks when warm/hot).
const theme = (params.get("theme") || "pastel").toLowerCase();
if (theme === "pastel" || !["dark", "ember"].includes(theme)) document.body.classList.add("pastel");
if (theme === "ember") document.body.classList.add("ember");

// Motion strength: ?motion=off | (default) | big
const motion = (params.get("motion") || "on").toLowerCase();
const AMP = motion === "off" ? 0 : motion === "big" ? 2.2 : 1;
document.body.classList.toggle("motion-off", AMP === 0);

// Loaded only for the ember theme with motion on.
const embers = theme === "ember" && AMP > 0 ? await import("./embers.js") : null;
embers?.setScale(SCALE);

// ?demo=1 feeds fake readings that sweep through every level, for tuning the look.
const demo = params.has("demo");

// Temperature levels in °C: [warm from, hot from]. Bar fills 30 °C -> 100 °C.
const LEVELS = { gpu: [70, 83], cpu: [75, 90] };
const BAR_MIN = 30, BAR_MAX = 100;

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

for (const key of show) {
  if (!(key in LEVELS)) continue;
  const el = tpl.content.firstElementChild.cloneNode(true);
  el.querySelector(".label").textContent = key.toUpperCase();
  el.querySelector(".unit").textContent = fahrenheit ? "°F" : "°C";
  el.hidden = true;
  root.append(el);
  cards[key] = {
    key, el,
    value: el.querySelector(".value"),
    fill: el.querySelector(".fill"),
    temp: null,
    load: 0,
    level: null,
    squish: new Spring(300, 12), // number squash: + = squashed
    body: new Spring(220, 9),    // card squash from pops and landings
    heat: new Spring(40, 12),    // card stretch from temperature: + = taller
    bar: new Spring(90, 9, 0),   // bar width in %
    phase: Math.random(),        // idle bob phase
  };
}

const shortName = (n = "") =>
  n.replace(/^(NVIDIA|AMD|Intel\(R\))\s+/i, "").replace(/GeForce\s+/i, "").replace(/\(R\)|\(TM\)|CPU|Processor/gi, "").replace(/\s+/g, " ").trim();

function render(key, s) {
  const c = cards[key];
  if (!c) return;
  const el = c.el;
  if (!s || s.temp == null) { el.hidden = true; c.temp = null; c.level = null; return; }
  el.hidden = false;

  const [warm, hot] = LEVELS[key];
  const level = s.temp >= hot ? "hot" : s.temp >= warm ? "warm" : "ok";
  const rank = { ok: 0, warm: 1, hot: 2 };

  // Level pop: a big squash when the color changes (bigger going up).
  if (c.level && level !== c.level) c.body.v += (rank[level] > rank[c.level] ? 1.3 : 0.6) * AMP;
  // Number squish: scaled by how far the temperature moved.
  if (c.temp != null) {
    const delta = Math.abs(s.temp - c.temp);
    if (delta >= 1) c.squish.v += Math.min(delta, 6) * 0.35 * AMP;
  }
  c.level = level;
  c.temp = s.temp;
  c.load = clamp((s.load ?? 0) / 100, 0, 1);
  el.dataset.level = level;

  const shown = fahrenheit ? s.temp * 9 / 5 + 32 : s.temp;
  c.value.textContent = Math.round(shown);
  el.querySelector(".name").textContent = shortName(s.name);

  // Heat stretch: taller when hot, a little squat when cool.
  c.heat.target = clamp((s.temp - 55) / 40, -0.5, 1) * 0.035 * AMP;
  c.bar.target = clamp((s.temp - BAR_MIN) / (BAR_MAX - BAR_MIN), 0, 1) * 100;
  if (AMP === 0) c.fill.style.width = `${c.bar.target}%`;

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

    // Idle bob: slow drift at low load, quick hops at high load.
    const prevPhase = c.phase;
    c.phase += dt * (0.35 + 1.4 * l);
    const drift = Math.sin(c.phase * Math.PI * 2) * 2;
    const hop = -Math.abs(Math.sin(c.phase * Math.PI)) * 5;
    const y = (drift * (1 - l) + hop * l) * AMP * SCALE;
    // Landing squash at the bottom of each hop.
    if (l > 0.3 && Math.floor(c.phase) !== Math.floor(prevPhase)) c.body.v += 0.6 * l * AMP;

    const squish = clamp(c.squish.step(dt), -0.35, 0.35);
    const body = clamp(c.body.step(dt), -0.25, 0.25);
    const heat = c.heat.step(dt);
    const bar = clamp(c.bar.step(dt), 0, 100);

    // Hot: a slight buzz from two mixed sines, not random noise.
    const jitter = c.level === "hot" ? (Math.sin(t * 37) + Math.sin(t * 53)) * 0.4 * AMP * SCALE : 0;

    const sy = 1 + heat - body;
    const sx = 1 - heat * 0.5 + body * 0.6;
    c.el.style.transform = `translate(${jitter.toFixed(2)}px, ${y.toFixed(2)}px) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
    c.value.style.transform = `scale(${(1 + squish * 0.5).toFixed(4)}, ${(1 - squish).toFixed(4)})`;
    c.fill.style.width = `${bar.toFixed(2)}%`;

    // Embers: a few sparks when warm, a steady stream when hot, more the hotter it gets.
    if (embers && c.temp != null) {
      const [warm, hot] = LEVELS[c.key];
      let rate = 0;
      if (c.temp >= hot) rate = Math.min(12 + (c.temp - hot) * 3, 40);
      else if (c.temp >= warm) rate = 2 + 6 * (c.temp - warm) / (hot - warm);
      embers.emit(c.el, rate * AMP, dt, AMP);
    }
  }
  if (embers) embers.step(dt, t);
  requestAnimationFrame(frame);
}
if (AMP > 0) requestAnimationFrame(frame);

// ---------- data ----------

let demoLoad = 0.3;
function demoStats() {
  const s = performance.now() / 1000;
  demoLoad = clamp(demoLoad + (Math.random() - 0.5) * 0.25, 0, 1);
  const temp = Math.round(62 + 30 * Math.sin(s / 6));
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
