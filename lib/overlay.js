// Named overlay layouts: which widgets the overlay page shows and where. Saved in layouts.json,
// and every open overlay page gets each change as it happens.

import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { CANVAS, SCALE, WIDGETS } from "../widgets/overlay/catalog.js";
import { isLocal } from "./live.js";

const FILE = process.env.OVERLAY_FILE || join(dirname(fileURLToPath(import.meta.url)), "..", "layouts.json");
const NAME = /^[a-z0-9-]{1,32}$/;
const MAX_ITEMS = 40;
const MAX_BODY = 100_000;
const SAVE_DELAY_MS = 300; // a drag sends many changes

const clients = new Map(); // client -> its layout name
const layouts = load(); // name -> { items, shared }: the placed widgets, and options for all of them
let saveTimer = null;

function load() {
  if (!existsSync(FILE)) return new Map();
  try {
    return new Map(Object.entries(JSON.parse(readFileSync(FILE, "utf8"))).map(([name, layout]) => [name, cleanLayout(layout)]));
  } catch (e) {
    const kept = `${FILE}.${Date.now()}.bad`; // a name of its own, so a later one never replaces it
    renameSync(FILE, kept);
    console.log(`overlay: could not read ${FILE} (${e.message}), kept it as ${kept}`);
    return new Map();
  }
}

function save() {
  saveTimer = null;
  try {
    writeFileSync(`${FILE}.tmp`, JSON.stringify(Object.fromEntries(layouts), null, 2));
    renameSync(`${FILE}.tmp`, FILE);
  } catch (e) {
    console.log("overlay: could not save the layouts:", e.message);
  }
}
const saveSoon = () => { saveTimer ??= setTimeout(save, SAVE_DELAY_MS); };
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => { if (saveTimer) save(); process.exit(); });
}

function cleanOptions(raw) { return String(raw ?? "").slice(0, 500); }

function cleanLayout(raw) {
  if (!Array.isArray(raw?.items) || raw.items.length > MAX_ITEMS) throw new Error("bad items");
  return { items: raw.items.map(clean), shared: cleanOptions(raw.shared) };
}

/** One placed widget with only known fields. Throws on anything the page could not draw. */
function clean(raw) {
  const number = (key, min, max) => {
    const n = raw[key];
    if (!Number.isFinite(n)) throw new Error(`${key} must be a number`);
    return Math.min(max, Math.max(min, n));
  };
  if (!Object.hasOwn(WIDGETS, raw.widget)) throw new Error("unknown widget");
  if (!/^[a-z0-9]{1,16}$/.test(raw.id)) throw new Error("bad id");
  return {
    id: raw.id,
    widget: raw.widget,
    on: raw.on !== false,
    x: number("x", -CANVAS.w * 2, CANVAS.w * 2),
    y: number("y", -CANVAS.h * 2, CANVAS.h * 2),
    w: number("w", 20, CANVAS.w * 2),
    h: number("h", 20, CANVAS.h * 2),
    scale: number("scale", SCALE.min, SCALE.max),
    options: cleanOptions(raw.options),
  };
}

const message = (name, by) => ({ ...(layouts.get(name) ?? { items: [], shared: "" }), names: [...layouts.keys()].sort(), by });

/** Pages on the changed layout get it. When the list of names changed, every page does. */
function broadcast(name, by, everyone) {
  for (const [client, shown] of clients) {
    if (shown === name) client.send(message(shown, by));
    else if (everyone) client.send(message(shown, ""));
  }
}

export function overlayStream(client, params) {
  const name = params.get("layout") ?? "";
  clients.set(client, name);
  client.onClose(() => clients.delete(client));
  client.send(message(name, ""));
}

/** PUT { items, shared, by } saves a layout and DELETE removes it. by is the page that made the change. */
export async function overlayEdit(req, res, params) {
  const answer = (status, text = "") => res.writeHead(status).end(text);
  if (!isLocal(req)) return answer(403);
  const name = params.get("layout") ?? "";
  if (!NAME.test(name)) return answer(400, "bad layout name");
  if (req.method === "DELETE") {
    if (layouts.delete(name)) { saveSoon(); broadcast(name, "", true); }
    return answer(204);
  }
  if (req.method !== "PUT") return answer(405);
  let layout, by;
  try {
    let body = "";
    req.setEncoding("utf8");
    for await (const chunk of req) {
      body += chunk;
      if (body.length > MAX_BODY) return answer(413);
    }
    const data = JSON.parse(body);
    layout = cleanLayout(data);
    by = String(data.by ?? "");
  } catch (e) {
    return answer(400, e.message);
  }
  const created = !layouts.has(name);
  layouts.set(name, layout);
  saveSoon();
  broadcast(name, by, created);
  answer(204);
}
