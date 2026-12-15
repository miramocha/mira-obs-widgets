// Live key and mouse-button state for the keys widget, sent as Server-Sent Events.
// The helper (helpers/input-state) runs only while at least one widget is connected.

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { KEYS } from "../widgets/keys/layout.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const EXE = join(ROOT, "helpers", "input-state", "bin", "Release", "net9.0-windows", "InputState.exe");

const clients = new Set();
const held = new Set();
let paused = false; // kept here so a helper restart doesn't resume by itself
let proc = null;
let stopTimer = null;
let warned = false;

const broadcast = (msg) => { for (const res of clients) res.write(`data: ${JSON.stringify(msg)}\n\n`); };
const snapshot = () => ({ held: [...held], paused });

function start() {
  if (proc || !clients.size) return;
  if (process.platform !== "win32" || !existsSync(EXE)) {
    if (!warned) console.log(process.platform === "win32"
      ? "keys: input helper not built; run: dotnet build helpers/input-state -c Release"
      : "keys: live input is Windows-only for now");
    warned = true;
    return;
  }
  // stdin stays open on purpose: the helper exits when it closes.
  const p = proc = spawn(EXE, [...(paused ? ["--paused"] : []), ...KEYS.map((k) => String(k.scan))], { windowsHide: true });
  let buf = "";
  p.stdout.setEncoding("utf8");
  p.stdout.on("data", (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      if (msg.k) msg.down ? held.add(msg.k) : held.delete(msg.k);
      if ("paused" in msg) paused = msg.paused;
      broadcast(msg);
    }
  });
  p.stderr.on("data", (d) => console.log("keys:", String(d).trim()));
  p.on("error", (e) => console.log("keys: input helper failed:", e.message));
  p.on("close", () => {
    proc = null;
    held.clear();
    broadcast(snapshot());
    setTimeout(start, 3000); // does nothing when nobody is connected
  });
}

export function inputStream(req, res) {
  // Only pages opened from this server: blocks a website that points its own domain at 127.0.0.1.
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? "")) return res.writeHead(403).end();
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
  res.write(`retry: 1000\ndata: ${JSON.stringify(snapshot())}\n\n`);
  clients.add(res);
  clearTimeout(stopTimer);
  start();
  const ping = setInterval(() => res.write(": ping\n\n"), 15000);
  res.on("close", () => {
    clearInterval(ping);
    clients.delete(res);
    if (!clients.size) stopTimer = setTimeout(() => proc?.stdin.end(), 3000);
  });
}
