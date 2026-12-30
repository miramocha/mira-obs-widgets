// The widgets an overlay can hold. Used by the page and by lib/overlay.js.

export const CANVAS = { w: 1920, h: 1080 };
export const SCALE = { min: 0.25, max: 4 };

/** A widget's options as its page gets them: its own first, then the layout's for all widgets. */
export function optionsFor(own, shared) {
  const merged = new URLSearchParams(shared);
  const mine = new URLSearchParams(own);
  for (const key of new Set(mine.keys())) merged.set(key, mine.get(key));
  return merged;
}

const BOARD_WIDTHS = { 40: 980, 50: 900, 60: 1000, 65: 1140, 75: 1130, tkl: 1260, full: 1370 };

/** size: the widget's box at scale 1 for its options. options: a reminder shown under the options field. */
export const WIDGETS = {
  "speech-bubble": {
    label: "Speech bubble",
    size: (o) => {
      const vn = o.get("style")?.toLowerCase() === "vn";
      return [Math.min(1800, Math.max(200, parseFloat(o.get("width")) || (vn ? 1200 : 544))) + 96, vn ? 260 : 360];
    },
    options: "style=vn, theme=dark|pastel|ember|dreamy, tail=bottom-right|left|right|none, grow=center, width=544, name=off, always=on|text, hold=6, speed=30, motion=off|big, sensitive=show",
  },
  "now-playing": {
    label: "Now playing",
    size: (o) => (o.get("theme") === "dreamy" ? [480, 210] : [460, 160]),
    options: "theme=dark|pastel|ember|dreamy, app=spotify|all, paused=show, motion=off|big",
  },
  "pc-stats": {
    label: "PC stats",
    size: (o) => {
      const cards = (o.get("show") || "gpu,cpu").split(",").length;
      return o.get("layout") === "column" ? [320, 60 + cards * 190] : [40 + cards * 280, 280];
    },
    options: "theme=pastel|dark|ember|dreamy, show=gpu,cpu, layout=column, unit=f, motion=off|big",
  },
  keys: {
    label: "Keys",
    size: (o) => {
      const wide = BOARD_WIDTHS[(o.get("keyboard") || "").toLowerCase().replace("%", "")];
      if (wide) return o.get("theme") === "dreamy" ? [wide + 150, 540] : [wide, 470]; // room for the star
      if (o.get("mouse") === "off") return [430, 400];
      return o.get("theme") === "dreamy" ? [600, 450] : [570, 400];
    },
    options: "theme=dark|pastel|ember|dreamy, keyboard=40|50|60|65|75|tkl|full, mouse=off, motion=off|big",
  },
  warning: {
    label: "Warning band",
    size: () => [CANVAS.w, CANVAS.h],
    options: "trigger=gpu|none, text=CAUTION, color=amber, y=50, hold=4, repeat=30",
  },
};
