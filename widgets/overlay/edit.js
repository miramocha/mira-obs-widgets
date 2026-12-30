// Overlay editor (?edit=1). Every change is drawn here, saved, and sent to the open overlay pages.

import { CANVAS, SCALE, WIDGETS, optionsFor } from "./catalog.js";
import { draw, zoom } from "./stage.js";

const SNAP_PX = 8;      // on screen
const SAVE_EVERY_MS = 60;
const UNDO_MAX = 100;
const $ = (id) => document.getElementById(id);
const stage = $("stage");
const me = crypto.randomUUID();
const layout = (new URLSearchParams(location.search).get("layout") || "default").toLowerCase();

let items = [];
let shared = "";         // options for all widgets
let selectedId = null;
let committed = snapshot();   // the layout before the change under way
const undoStack = [];
let drag = null;

const selected = () => items.find((i) => i.id === selectedId);
const sizeFor = (item) => WIDGETS[item.widget].size(optionsFor(item.options, shared));
function snapshot() { return JSON.stringify({ items, shared }); }
const url = (name, edit) => `${location.origin}/overlay/?layout=${name}${edit ? "&edit=1" : ""}`;
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

// ---------- saving ----------

let sending = false, dirty = false;
async function save() {
  dirty = true;
  if (sending) return;
  sending = true;
  while (dirty) {
    dirty = false;
    await put(layout);
    await new Promise((r) => setTimeout(r, SAVE_EVERY_MS));
  }
  sending = false;
}

async function put(name) {
  try {
    const res = await fetch(`/api/overlay?layout=${encodeURIComponent(name)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items, shared, by: me }),
    });
    if (!res.ok) throw new Error(await res.text() || `the server answered ${res.status}`);
    $("status").textContent = "Saved";
    return true;
  } catch (e) {
    $("status").textContent = `Not saved: ${e.message}`;
    return false;
  }
}

/** A finished change: one step for Undo. */
function commit() {
  const now = snapshot();
  if (now === committed) return;
  undoStack.push(committed);
  if (undoStack.length > UNDO_MAX) undoStack.shift();
  committed = now;
  render();
  save();
}

function undo() {
  if (!undoStack.length) return;
  committed = undoStack.pop();
  ({ items, shared } = JSON.parse(committed));
  render();
  save();
}

export function onLayout(message) {
  $("layouts").replaceChildren(...[...new Set([layout, ...message.names])].sort().map((name) => new Option(name, name, false, name === layout)));
  if (message.by === me || drag || sending) return; // newer here
  const incoming = JSON.stringify({ items: message.items, shared: message.shared });
  if (incoming === committed) return render();
  ({ items, shared } = message);
  committed = incoming;
  undoStack.length = 0; // changed in another window
  render();
}

// ---------- drawing ----------

const boxes = document.createElement("div");
boxes.className = "boxes";
stage.append(boxes);

function render() {
  draw(items, shared, $("sample").checked);
  const forAll = new URLSearchParams(shared);
  for (const key of ["theme", "motion"]) $(key).value = forAll.get(key) ?? "";
  if (document.activeElement !== $("shared")) $("shared").value = shared;
  boxes.replaceChildren(...items.map((item) => {
    const box = document.createElement("div");
    box.className = `box${item.id === selectedId ? " selected" : ""}${item.on ? "" : " off"}`;
    Object.assign(box.style, { left: `${item.x}px`, top: `${item.y}px`, width: `${item.w * item.scale}px`, height: `${item.h * item.scale}px` });
    const label = document.createElement("span");
    label.textContent = WIDGETS[item.widget].label;
    box.append(label);
    if (item.id === selectedId) box.append(Object.assign(document.createElement("i"), { className: "handle" }));
    return box;
  }));

  // The list shows the front widget first.
  $("list").replaceChildren(...items.toReversed().map((item) => {
    const row = document.createElement("li");
    const on = Object.assign(document.createElement("input"), { type: "checkbox", checked: item.on });
    on.setAttribute("aria-label", `Show ${WIDGETS[item.widget].label}`);
    on.onchange = () => { item.on = on.checked; commit(); };
    const name = Object.assign(document.createElement("button"), { textContent: WIDGETS[item.widget].label });
    name.setAttribute("aria-pressed", item.id === selectedId);
    name.onclick = () => select(item.id);
    row.append(on, name);
    return row;
  }));

  const item = selected();
  $("selected").hidden = !item;
  $("undo").disabled = !undoStack.length;
  if (!item) return;
  $("selected-name").textContent = WIDGETS[item.widget].label;
  $("hint").textContent = `Available: ${WIDGETS[item.widget].options}.`;
  const values = { x: Math.round(item.x), y: Math.round(item.y), w: item.w, h: item.h, size: Math.round(item.scale * 100), options: item.options };
  for (const [id, value] of Object.entries(values)) if (document.activeElement !== $(id) || drag) $(id).value = value;
}

function select(id) {
  selectedId = id;
  document.activeElement?.blur(); // commits a half-typed field, and gives the arrow keys to the widget
  render();
}

// ---------- mouse ----------

const point = (e) => {
  const r = stage.getBoundingClientRect();
  return { x: (e.clientX - r.left) / zoom, y: (e.clientY - r.top) / zoom };
};

/** The smallest widget under the pointer, so a full-canvas one never covers the others. */
function hit(p) {
  return items
    .filter((i) => p.x >= i.x && p.y >= i.y && p.x <= i.x + i.w * i.scale && p.y <= i.y + i.h * i.scale)
    .sort((a, b) => a.w * a.h * a.scale ** 2 - b.w * b.h * b.scale ** 2)[0];
}

/** pos moved so the box's start, middle, or end sits on the canvas's, when one is close. */
function snap(pos, size, canvas) {
  const near = [0, canvas / 2 - size / 2, canvas - size].find((target) => Math.abs(target - pos) < SNAP_PX / zoom);
  return near ?? pos;
}

$("area").addEventListener("pointerdown", (e) => {
  if (e.button !== 0) return;
  const p = point(e);
  const resize = e.target.classList.contains("handle");
  const item = resize ? selected() : hit(p);
  select(item?.id ?? null);
  if (!item) return;
  drag = { resize, from: p, x: item.x, y: item.y, scale: item.scale };
  $("area").setPointerCapture(e.pointerId);
});
$("area").addEventListener("pointermove", (e) => {
  const item = selected();
  if (!drag || !item) return;
  const p = point(e);
  if (drag.resize) {
    // Along the box's diagonal, from its fixed top left corner.
    const along = ((p.x - item.x) * item.w + (p.y - item.y) * item.h) / (item.w ** 2 + item.h ** 2);
    item.scale = Math.round(clamp(along, SCALE.min, SCALE.max) * 100) / 100;
  } else {
    const x = drag.x + p.x - drag.from.x, y = drag.y + p.y - drag.from.y;
    item.x = Math.round(e.altKey ? x : snap(x, item.w * item.scale, CANVAS.w));
    item.y = Math.round(e.altKey ? y : snap(y, item.h * item.scale, CANVAS.h));
  }
  render();
  save();
});
for (const type of ["pointerup", "pointercancel"]) {
  $("area").addEventListener(type, () => {
    if (!drag) return;
    drag = null;
    commit();
  });
}

// ---------- keyboard ----------

const STEPS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
addEventListener("keydown", (e) => {
  if (drag || e.target.closest("input, select")) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); return undo(); }
  const item = selected(), step = STEPS[e.key];
  if (!item) return;
  if (step) {
    e.preventDefault();
    item.x += step[0] * (e.shiftKey ? 10 : 1);
    item.y += step[1] * (e.shiftKey ? 10 : 1);
    commit();
  } else if (e.key === "Delete") remove();
});

// ---------- panel ----------

const field = (id, apply) => $(id).addEventListener("change", () => {
  const item = selected();
  if (!item) return;
  apply(item, $(id).value);
  commit();
  $(id).value = { size: Math.round(item.scale * 100) }[id] ?? item[id];
});
const number = (value, old, min = -Infinity, max = Infinity) => (value.trim() !== "" && Number.isFinite(+value) ? clamp(+value, min, max) : old);
field("x", (i, v) => { i.x = number(v, i.x, -CANVAS.w * 2, CANVAS.w * 2); });
field("y", (i, v) => { i.y = number(v, i.y, -CANVAS.h * 2, CANVAS.h * 2); });
field("w", (i, v) => { i.w = number(v, i.w, 20, CANVAS.w * 2); });
field("h", (i, v) => { i.h = number(v, i.h, 20, CANVAS.h * 2); });
field("size", (i, v) => { i.scale = number(v, i.scale * 100, SCALE.min * 100, SCALE.max * 100) / 100; });
field("options", (i, v) => {
  refit([i], () => { i.options = tidy(v); });
});

const tidy = (options) => options.trim().replace(/^\?/, "").slice(0, 500);

/** Make a change to options. A box still at its usual size follows: another theme or keyboard needs another one. */
function refit(list, change) {
  const usual = list.filter((i) => { const [w, h] = sizeFor(i); return i.w === w && i.h === h; });
  change();
  for (const i of usual) [i.w, i.h] = sizeFor(i);
}

function setShared(options) {
  refit(items, () => { shared = tidy(options); });
  commit();
  $("shared").value = shared;
}
$("shared").onchange = () => setShared($("shared").value);
for (const key of ["theme", "motion"]) {
  $(key).onchange = () => {
    const options = new URLSearchParams(shared);
    if ($(key).value) options.set(key, $(key).value);
    else options.delete(key);
    setShared(options.toString());
  };
}

function remove() {
  items = items.filter((i) => i.id !== selectedId);
  selectedId = null;
  commit();
}
function reorder(toFront) {
  const item = selected();
  const rest = items.filter((i) => i !== item);
  items = toFront ? [...rest, item] : [item, ...rest];
  commit();
}
$("remove").onclick = remove;
$("front").onclick = () => reorder(true);
$("back").onclick = () => reorder(false);
$("undo").onclick = undo;
$("sample").onchange = render;

$("kind").replaceChildren(...Object.entries(WIDGETS).map(([id, w]) => new Option(w.label, id)));
$("add").onclick = () => {
  const widget = $("kind").value;
  const [w, h] = sizeFor({ widget, options: "" });
  const item = {
    id: Math.random().toString(36).slice(2, 10), widget, on: true,
    x: Math.round((CANVAS.w - w) / 2), y: Math.round((CANVAS.h - h) / 2), w, h, scale: 1, options: "",
  };
  items.push(item);
  selectedId = item.id;
  commit();
};

$("url").value = url(layout);
$("url").onfocus = () => $("url").select();
$("layouts").onchange = () => { location.href = url($("layouts").value, true); };
$("copy").onclick = async () => {
  const name = $("copy-name").value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  if (!name) { $("status").textContent = "Type a name for the copy first."; return $("copy-name").focus(); }
  if ([...$("layouts").options].some((o) => o.value === name)) { $("status").textContent = `There is already a layout called ${name}.`; return; }
  if (await put(name)) location.href = url(name, true);
};
$("delete-layout").onclick = async () => {
  if (!confirm(`Delete the layout "${layout}"? This can't be undone.`)) return;
  const res = await fetch(`/api/overlay?layout=${encodeURIComponent(layout)}`, { method: "DELETE" }).catch(() => null);
  if (res?.ok) location.href = url("default", true);
  else $("status").textContent = "Not deleted: the server did not answer.";
};
