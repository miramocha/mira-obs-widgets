// The 1920 x 1080 canvas and the widgets on it. Used by the page (app.js) and the editor (edit.js).

import { CANVAS, optionsFor } from "./catalog.js";

const stage = document.getElementById("stage"), area = document.getElementById("area");
stage.style.width = `${CANVAS.w}px`;
stage.style.height = `${CANVAS.h}px`;

const frames = new Map(); // item id -> iframe

/** Draw items, back to front. shared: options for all of them. sample: fake data, so a widget with nothing to show can still be placed. */
export function draw(items, shared, sample = false) {
  const shown = new Set();
  items.forEach((item, order) => {
    if (!item.on) return; // no iframe, so a hidden widget also stops reading its data
    shown.add(item.id);
    let frame = frames.get(item.id);
    if (!frame) {
      frame = document.createElement("iframe");
      frame.tabIndex = -1;
      frame.setAttribute("scrolling", "no"); // a box that is too small cuts off, without scrollbars
      frames.set(item.id, frame);
    }
    const options = optionsFor(item.options, shared);
    if (sample) options.set("demo", "1");
    const src = `/${item.widget}/?${options}`;
    if (frame.getAttribute("src") !== src) frame.setAttribute("src", src);
    // z-index and not DOM order: moving an iframe in the DOM reloads it.
    Object.assign(frame.style, {
      width: `${item.w}px`,
      height: `${item.h}px`,
      transform: `translate(${item.x}px, ${item.y}px) scale(${item.scale})`,
      zIndex: order,
    });
    if (!frame.isConnected) stage.append(frame);
  });
  for (const [id, frame] of frames) {
    if (shown.has(id)) continue;
    frame.remove();
    frames.delete(id);
  }
}

/** Screen pixels per canvas pixel. */
export let zoom = 1;
function fit() {
  zoom = Math.min(area.clientWidth / CANVAS.w, area.clientHeight / CANVAS.h);
  stage.style.transform = `scale(${zoom})`;
  stage.style.setProperty("--px", `${1 / zoom}px`); // one screen pixel, for the editor's outlines
}
new ResizeObserver(fit).observe(area); // also runs once now
