// obs-widgets: small local server for OBS browser-source widgets.
// Widgets live in widgets/<name>/index.html and are served at /<name>/.
// Data endpoints live under /api/.

import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { startNowPlaying, nowPlaying, nowPlayingArt } from "./lib/now-playing/index.js";
import { inputStream } from "./lib/input.js";
import { cetimindStream } from "./lib/cetimind.js";
import { overlayEdit, overlayStream } from "./lib/overlay.js";
import { serveLive } from "./lib/live.js";

const ROOT = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 4777;
const CPU_HELPER_URL = process.env.CPU_HELPER_URL || "http://localhost:4778/";
const LHM_URL =process.env.LHM_URL || "http://localhost:8085/data.json";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
};

// ---------- GPU: one long-running nvidia-smi that prints a line every second ----------

const stats = { gpu: null, cpu: null, updated: 0 };

function startGpu() {
  const fields = "name,temperature.gpu,utilization.gpu,memory.used,memory.total,power.draw";
  let proc;
  try {
    proc = spawn("nvidia-smi", [`--query-gpu=${fields}`, "--format=csv,noheader,nounits", "-lms", "1000"], {
      windowsHide: true,
    });
  } catch {
    return;
  }
  let buf = "";
  proc.stdout.on("data", (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      const [name, temp, load, memUsed, memTotal, power] = line.split(",").map((s) => s.trim());
      const num = (s) => (Number.isFinite(parseFloat(s)) ? parseFloat(s) : null);
      stats.gpu = {
        name,
        temp: num(temp),
        load: num(load),
        memUsed: num(memUsed),
        memTotal: num(memTotal),
        power: num(power),
      };
      stats.updated = Date.now();
    }
  });
  proc.on("error", () => (stats.gpu = null));
  proc.on("exit", () => {
    stats.gpu = null;
    setTimeout(startGpu, 5000); // restart if nvidia-smi dies (driver update, etc.)
  });
}

// ---------- CPU: LibreHardwareMonitor's web server, if it is running ----------

const parseValue = (s) => {
  const n = parseFloat(String(s ?? "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
};

function findCpu(node) {
  if (!node) return null;
  if (typeof node.ImageURL === "string" && /cpu\.png$/i.test(node.ImageURL)) return node;
  for (const c of node.Children ?? []) {
    const hit = findCpu(c);
    if (hit) return hit;
  }
  return null;
}

function group(hw, name) {
  return (hw.Children ?? []).find((c) => c.Text === name)?.Children ?? [];
}

function pick(list, preferred) {
  for (const p of preferred) {
    const hit = list.find((s) => p.test(s.Text));
    if (hit) return parseValue(hit.Value);
  }
  return list.length ? parseValue(list[0].Value) : null;
}

// Own helper first (helpers/cpu-sensors, run as admin), then LibreHardwareMonitor.
async function pollCpuHelper() {
  try {
    const res = await fetch(CPU_HELPER_URL, { signal: AbortSignal.timeout(1000) });
    const d = await res.json();
    if (d.temp == null) return false;
    stats.cpu = { name: d.name, temp: d.temp, load: d.load, power: d.power };
    return true;
  } catch {
    return false;
  }
}

async function pollCpu() {
  if (await pollCpuHelper()) return;
  try {
    const res = await fetch(LHM_URL, { signal: AbortSignal.timeout(1500) });
    const data = await res.json();
    const hw = findCpu(data);
    if (!hw) throw new Error("no CPU node");
    stats.cpu = {
      name: hw.Text,
      temp: pick(group(hw, "Temperatures"), [/^CPU Package$/i, /Tctl\/Tdie/i, /^Core \(Tctl/i, /Package/i, /Average/i]),
      load: pick(group(hw, "Load"), [/^CPU Total$/i]),
      power: pick(group(hw, "Powers"), [/^CPU Package$/i, /Package/i]),
    };
  } catch {
    stats.cpu = null;
  }
}

// ---------- HTTP ----------

async function serveFile(res, file) {
  try {
    const body = await readFile(file);
    res.writeHead(200, { "Content-Type": MIME[extname(file)] ?? "application/octet-stream" });
    res.end(body);
  } catch {
    res.writeHead(404).end("not found");
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const path = decodeURIComponent(url.pathname);

  if (path === "/api/stats") {
    res.writeHead(200, { "Content-Type": MIME[".json"], "Cache-Control": "no-store" });
    return res.end(JSON.stringify(stats));
  }
  // ?app=spotify (or a comma list) limits it to those players.
  if (path === "/api/now-playing") {
    const apps = url.searchParams.get("app")?.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
    res.writeHead(200, { "Content-Type": MIME[".json"], "Cache-Control": "no-store" });
    return res.end(JSON.stringify(nowPlaying(apps)));
  }
  if (path.startsWith("/api/now-playing/art/")) {
    const a = nowPlayingArt(path.slice("/api/now-playing/art/".length));
    if (!a) return res.writeHead(404).end();
    res.writeHead(200, { "Content-Type": a.type, "Cache-Control": "max-age=86400" });
    return res.end(a.bytes);
  }
  if (path === "/api/overlay") return overlayEdit(req, res, url.searchParams);
  if (path === "/") {
    res.writeHead(302, { Location: "/pc-stats/" });
    return res.end();
  }
  if (path.startsWith("/open-props/")) {
    const file = normalize(join(ROOT, "node_modules", path));
    if (!file.startsWith(join(ROOT, "node_modules", "open-props"))) return res.writeHead(403).end();
    return serveFile(res, file);
  }

  // /<widget>/ -> widgets/<widget>/index.html ; /<widget>/x.css -> widgets/<widget>/x.css
  let rel = path.endsWith("/") ? path + "index.html" : path;
  if (!extname(rel)) {
    res.writeHead(302, { Location: path + "/" + url.search });
    return res.end();
  }
  const file = normalize(join(ROOT, "widgets", rel));
  if (!file.startsWith(join(ROOT, "widgets"))) return res.writeHead(403).end();
  return serveFile(res, file);
});

// Live data, one WebSocket each.
serveLive(server, {
  "/api/keys": inputStream,
  "/api/cetimind": cetimindStream,
  "/api/overlay": overlayStream,
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`obs-widgets on http://localhost:${PORT}/pc-stats/`);
});

startGpu();
startNowPlaying();
pollCpu();
setInterval(pollCpu, 1000);
