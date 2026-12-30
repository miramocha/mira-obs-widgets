// Speech bubble: types out CetiMind's reply from /api/cetimind (lib/cetimind.js) and leaves once
// the voice is done. See index.html for the query options.

import { runs, glyphs } from "./text.js";
import { live } from "/shared/live.js";

const params = new URLSearchParams(location.search);
const number = (key, fallback, min, max) => {
  const n = parseFloat(params.get(key));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const HOLD_MS = number("hold", 6, 0, 120) * 1000;
const SPEED = number("speed", 30, 5, 200); // letters per second
const READ_SPEED = 15; // letters per second a viewer reads, slower than they are typed
const RUSH = 5; // how much faster the rest is typed once the voice has finished
const LEAVE_MS = 300;
const PAGE_REM = 6.75, PAGE_PAUSE_MS = 900; // style=vn; .vn .view in style.css has the same height

document.documentElement.style.fontSize = `${16 * number("scale", 1, 0.5, 4)}px`;
const vn = params.get("style")?.toLowerCase() === "vn"; // a visual novel text box
if (vn) document.body.classList.add("vn");
document.documentElement.style.setProperty("--max-width", `${number("width", vn ? 1200 : 544, 200, 1800) / 16}rem`);
const pick = (key, allowed) => {
  const v = (params.get(key) || "").toLowerCase();
  return allowed.includes(v) ? v : allowed[0];
};
document.body.classList.add(pick("theme", ["dark", "pastel", "ember", "dreamy"]));
document.body.dataset.tail = pick("tail", ["bottom-left", "bottom-right", "left", "right", "none"]);
document.body.dataset.grow = pick("grow", ["tail", "center"]);
const always = pick("always", ["off", "on", "text"]); // on: the panel stays, empty. text: with the last reply
// Motion strength, same option as pc-stats: ?motion=off | (default) | big
const motion = matchMedia("(prefers-reduced-motion: reduce)").matches ? "off" : pick("motion", ["on", "off", "big"]);
document.body.classList.add(`motion-${motion}`);
if (params.get("preview")) document.body.classList.add("preview");

const $ = (id) => document.getElementById(id);
const bubble = $("bubble"), view = $("view"), text = $("text"), nameTag = $("name");

let state = { phase: "idle", turn: "", text: "", speaking: false, sensitive: false, name: "" };
let first = true;       // the first message is what was already there
let muted = null;       // a finished turn: already left, or found on load
let lastText = "";      // the last text that was not blank: a sensitive mark blanks it for a while
let shownTurn = "";
let letters = [];
let typed = 0;          // letters on screen
let budget = 0;         // typing time saved up, in letters
let spoke = false;      // this turn has had a voice
let quietSince = 0;     // when typing and voice were both over
let pageAt = 0;         // when the page on screen began. Only style=vn has more than one
let pageFrom = 0;       // its first letter
let page = 0;
let turnAt = 0;         // when a full page turns, 0 while it isn't full
let finished = "";      // the turn whose time is up
let leaving = 0;

function onState(next) {
  if (next.text && next.text !== lastText) { lastText = next.text; muted = null; }
  if (first && (next.phase === "done" || next.phase === "stopped") && !next.speaking) muted = next.turn;
  first = false;
  state = next;
  nameTag.textContent = params.get("name") === "off" ? "" : params.get("name") || state.name;
  if (state.turn !== shownTurn) {
    shownTurn = state.turn;
    typed = budget = 0;
    startPage(0, 0);
    spoke = false;
    text.replaceChildren();
  }
  if (state.speaking) spoke = true;
  letters = glyphs(runs(state.text, state.phase === "writing"));
  if (typed > letters.length) typed = letters.length;
  quietSince = 0;
  if (typed) draw();
}

function startPage(number, now) {
  page = number;
  pageAt = now;
  pageFrom = Math.max(0, typed - 1); // the letter that didn't fit is this page's first
  turnAt = 0;
  text.style.transform = page ? `translateY(${-page * PAGE_REM}rem)` : "";
}

/** When a viewer has read what is typed on this page. */
const readBy = () => pageAt + (letters.slice(pageFrom, typed).reduce((sum, l) => sum + l.cost, 0) / READ_SPEED) * 1000;

/** style=vn: when the text runs over the page, wait until it was read, then go to the next one. */
function turnPage(now) {
  if (text.offsetHeight <= (page + 1) * view.clientHeight + 4) { turnAt = 0; return; }
  turnAt ||= Math.max(now + PAGE_PAUSE_MS, readBy());
  if (now >= turnAt) startPage(page + 1, now);
}

const hasReply = () => letters.length > 0 && state.phase !== "idle";
const covered = () => state.sensitive && params.get("sensitive") !== "show";
const wanted = () => state.turn !== muted && !covered() && (state.phase === "thinking" || hasReply());

function show() {
  if (!bubble.hidden && !leaving) return;
  clearTimeout(leaving);
  leaving = 0;
  bubble.hidden = false;
  bubble.classList.remove("leave");
}
function hide(now = false) {
  if (bubble.hidden || (leaving && !now)) return;
  clearTimeout(leaving);
  bubble.classList.add("leave");
  leaving = setTimeout(() => { bubble.hidden = true; leaving = 0; }, now ? 0 : LEAVE_MS);
}

// The typed letters, then the rest of the current word unseen, so a word doesn't start on one line and jump to the next.
function draw() {
  let end = typed;
  while (end > 0 && end < letters.length && /\S/.test(letters[end].ch) && !letters[end].wide && /\S/.test(letters[end - 1].ch) && !letters[end - 1].wide) end++;
  const spans = [];
  let key = null;
  for (let i = 0; i < end; i++) {
    const cls = `${letters[i].action ? "action" : ""}${i >= typed ? " ghost" : ""}`;
    if (cls !== key) {
      const el = document.createElement("span");
      el.className = key = cls;
      spans.push(el);
    }
    spans.at(-1).append(letters[i].ch);
  }
  text.replaceChildren(...spans);
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(100, now - last);
  last = now;
  requestAnimationFrame(frame);

  const empty = !wanted();
  bubble.classList.toggle("empty", empty);
  if (empty) {
    if (always === "off") return hide(covered());
    bubble.classList.remove("thinking", "speaking", "waiting");
    return show();
  }
  const thinking = letters.length === 0;
  bubble.classList.toggle("thinking", thinking);
  bubble.classList.toggle("speaking", state.speaking || typed < letters.length);

  if (vn && !thinking) turnPage(now);
  bubble.classList.toggle("waiting", turnAt > 0 || (!thinking && state.phase === "done" && typed === letters.length));

  if (turnAt) {
    quietSince = 0;
  } else if (typed < letters.length) {
    const rush = spoke && !state.speaking && state.phase === "done";
    budget += (dt / 1000) * SPEED * (rush ? RUSH : 1);
    pageAt ||= now;
    const before = typed;
    while (typed < letters.length && budget >= letters[typed].cost) budget -= letters[typed++].cost;
    if (typed !== before) draw();
    quietSince = 0;
  } else if (!thinking) {
    budget = 0;
    // A long reply scrolls up, so the newest line stays in view.
    if ((state.phase === "done" || state.phase === "stopped") && !state.speaking) {
      quietSince ||= now;
      if (now - Math.max(quietSince, readBy()) >= HOLD_MS) {
        finished = state.turn;
        if (always !== "text") muted = state.turn; // the next frame hides or empties it
      }
    }
  }
  show();
  if (vn) return;
  const over = view.scrollHeight - view.clientHeight;
  if (over - view.scrollTop > 0.5) view.scrollTop += Math.max(1, (over - view.scrollTop) * Math.min(1, dt / 120));
  view.classList.toggle("scrolled", view.scrollTop > 2);
}
requestAnimationFrame(frame);

// The star's mouth moves while speaking, and it blinks (dreamy theme).
setInterval(() => { bubble.dataset.mouth = "aeiou"[Math.floor(Math.random() * 5)]; }, 130);
(function blink() {
  setTimeout(() => {
    bubble.classList.add("blink");
    setTimeout(() => bubble.classList.remove("blink"), 140);
    blink();
  }, 2200 + Math.random() * 3000);
})();

// ---------- data ----------

const DEMO = [
  "Hi hi! *waves* [happy] I'm **Ceti**, and this is my speech bubble.",
  "*leans closer* Ooh, that boss has a pattern. He swings twice, waits a beat, and then does the big slam. Dodge on the third one and you get a free hit!",
  "[small laugh] こんばんは！今日も来てくれてありがとう。ゆっくりしていってね。",
  "Okay, long story time. First we gathered wood, and that went fine. Then somebody, and I won't say who, set the forest on fire. We ran to the river, we lost the map, and we found a very judgmental duck. The duck joined the party. The duck is now our best healer. We made camp on the hill, counted what was left, and it came to three apples, one boot, and the duck. Honestly? *shrugs* Ten out of ten evening. I would do every part of it again, except maybe the fire.",
];
async function demo() {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let n = Math.max(0, parseInt(params.get("demo")) - 1 || 0); ; n++) {
    const full = DEMO[n % DEMO.length];
    const base = { online: true, name: "Ceti", turn: `demo${n}`, sensitive: false, speaking: false };
    onState({ ...base, phase: "thinking", text: "" });
    await wait(1600);
    for (let i = 4; i < full.length; i += 4) {
      onState({ ...base, phase: "writing", text: full.slice(0, i), speaking: i > 40 });
      await wait(40);
    }
    onState({ ...base, phase: "done", text: full, speaking: true });
    await wait(1000 + full.length * 45);
    onState({ ...base, phase: "done", text: full });
    do await wait(500); while (finished !== base.turn);
    await wait(1500);
  }
}

if (params.get("demo")) demo();
else live(`/api/cetimind${params.get("sensitive") === "show" ? "?sensitive=show" : ""}`, onState);
