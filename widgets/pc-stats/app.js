const params = new URLSearchParams(location.search);
const show = (params.get("show") || "gpu,cpu").split(",").map((s) => s.trim().toLowerCase());
const fahrenheit = params.get("unit")?.toLowerCase() === "f";
if (params.get("layout") === "column") document.body.classList.add("column");
if (params.get("preview")) document.body.classList.add("preview");

// Temperature levels in °C: [warm from, hot from]. Bar fills 30 °C -> 100 °C.
const LEVELS = { gpu: [70, 83], cpu: [75, 90] };
const BAR_MIN = 30, BAR_MAX = 100;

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
  cards[key] = el;
}

const shortName = (n = "") =>
  n.replace(/^(NVIDIA|AMD|Intel\(R\))\s+/i, "").replace(/GeForce\s+/i, "").replace(/\(R\)|\(TM\)|CPU|Processor/gi, "").replace(/\s+/g, " ").trim();

function render(key, s) {
  const el = cards[key];
  if (!el) return;
  if (!s || s.temp == null) { el.hidden = true; return; }
  el.hidden = false;

  const [warm, hot] = LEVELS[key];
  el.dataset.level = s.temp >= hot ? "hot" : s.temp >= warm ? "warm" : "ok";

  const shown = fahrenheit ? s.temp * 9 / 5 + 32 : s.temp;
  el.querySelector(".value").textContent = Math.round(shown);
  el.querySelector(".name").textContent = shortName(s.name);

  const pct = Math.min(1, Math.max(0, (s.temp - BAR_MIN) / (BAR_MAX - BAR_MIN)));
  el.querySelector(".fill").style.width = `${pct * 100}%`;

  el.querySelector(".load").textContent = s.load != null ? `${Math.round(s.load)}% load` : "";
  let extra = "";
  if (key === "gpu" && s.memUsed != null && s.memTotal) extra = `${(s.memUsed / 1024).toFixed(1)}/${Math.round(s.memTotal / 1024)} GB`;
  else if (s.power != null) extra = `${Math.round(s.power)} W`;
  el.querySelector(".extra").textContent = extra;
}

async function tick() {
  try {
    const res = await fetch("/api/stats", { cache: "no-store" });
    const data = await res.json();
    for (const key of Object.keys(cards)) render(key, data[key]);
  } catch {
    for (const key of Object.keys(cards)) render(key, null);
  }
}

tick();
setInterval(tick, 1000);
