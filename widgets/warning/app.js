// Warning band. By default it watches the CPU temperature: the band opens when the CPU reaches
// its critical level (shared with pc-stats) and closes when it cools down. See index.html for options.
import { LEVELS } from "/shared/levels.js";

const params = new URLSearchParams(location.search);
const num = (k, d) => { const v = parseFloat(params.get(k)); return Number.isFinite(v) ? v : d; };

const text = (params.get("text") || "WARNING").slice(0, 24);
const trigger = (params.get("trigger") || "cpu").toLowerCase(); // cpu | gpu | none
const hold = Math.max(0, num("hold", 4));
const repeat = Math.max(0, num("repeat", 0));
const y = Math.min(95, Math.max(5, num("y", 50)));
const demo = params.has("demo");
// Close only once the temperature is this far below critical, so it doesn't flicker at the line.
const HYSTERESIS = 2;

document.getElementById("word").textContent = text;
document.documentElement.style.setProperty("--y", `${y}%`);
if (params.get("color")?.toLowerCase() === "amber") document.body.classList.add("amber");
if (params.get("preview")) document.body.classList.add("preview");

const b = document.body.classList;
let timers = [];
const clearTimers = () => { timers.forEach(clearTimeout); timers = []; };

function open() {
  clearTimers();
  b.remove("in", "out");
  void document.body.offsetWidth; // restart the CSS animations
  b.add("in");
}
function close() {
  clearTimers();
  if (!b.contains("in")) return;
  b.remove("in");
  b.add("out");
  timers.push(setTimeout(() => b.remove("out"), 300));
}

// Manual mode: play on load (and on click), hold, then close; optionally repeat.
function play() {
  open();
  if (hold > 0) timers.push(setTimeout(close, (0.6 + hold) * 1000));
  if (repeat > 0) timers.push(setTimeout(play, repeat * 1000));
}

if (trigger in LEVELS) {
  // Temperature mode: open on reaching critical, stay while critical, close after cooling.
  const crit = LEVELS[trigger][2];
  let on = false;
  const demoTemp = () => Math.round(64 + 33 * Math.sin(performance.now() / 6000)) + (trigger === "cpu" ? 4 : 0);
  async function tick() {
    let temp;
    try {
      temp = demo ? demoTemp() : (await (await fetch("/api/stats", { cache: "no-store" })).json())[trigger]?.temp ?? null;
    } catch { return; } // server down: leave the band as it is
    if (temp == null) { if (on) { on = false; close(); } return; }
    if (!on && temp >= crit) { on = true; open(); }
    else if (on && temp < crit - HYSTERESIS) { on = false; close(); }
  }
  tick();
  setInterval(tick, 1000);
  // Click previews it; while critical it replays the entry and stays.
  document.addEventListener("click", () => (on ? open() : play()));
} else {
  document.addEventListener("click", play);
  play();
}
