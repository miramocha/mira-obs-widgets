// Keys on the board. The server passes these scan codes to the input helper, which reports
// nothing else, so adding a key here is all it takes (then restart the server).
// Scan codes are physical positions, so the board works on any keyboard language.
// [cap, scan code, row, column, column span]; column 1 is the wide one.
const HALF = [
  ["Esc", 0x01, 1, 1], ["1", 0x02, 1, 2], ["2", 0x03, 1, 3], ["3", 0x04, 1, 4], ["4", 0x05, 1, 5], ["5", 0x06, 1, 6],
  ["Tab", 0x0f, 2, 1], ["Q", 0x10, 2, 2], ["W", 0x11, 2, 3], ["E", 0x12, 2, 4], ["R", 0x13, 2, 5], ["T", 0x14, 2, 6],
  ["Caps", 0x3a, 3, 1], ["A", 0x1e, 3, 2], ["S", 0x1f, 3, 3], ["D", 0x20, 3, 4], ["F", 0x21, 3, 5], ["G", 0x22, 3, 6],
  ["Shift", 0x2a, 4, 1], ["Z", 0x2c, 4, 2], ["X", 0x2d, 4, 3], ["C", 0x2e, 4, 4], ["V", 0x2f, 4, 5], ["B", 0x30, 4, 6],
  ["Ctrl", 0x1d, 5, 1], ["Alt", 0x38, 5, 2], ["Space", 0x39, 5, 3, 4],
].map(([cap, scan, row, col, span = 1]) => ({ id: String(scan), cap, scan, row, col, span }));
export const KEYS = HALF;

// Other boards, picked with ?keyboard=40|50|60|65|75|tkl|full. [cap, scan code, x, y, width, height],
// all in key units (1 = one standard key); the page places each key from these.
// Extended keys add 0xE000 to the scan code. Pause is left out: it reports a two-part code
// that the helper does not read.
const E = 0xe000;
const row = (y, x, caps) => caps.map(([cap, scan, w = 1], i) => {
  const left = x + caps.slice(0, i).reduce((n, [, , cw = 1]) => n + cw, 0);
  return [cap, scan, left, y, w];
}).filter((k) => k[1] >= 0);
const gap = (w) => ["", -1, w];
const L = (str, base) => [...str].map((c, i) => [c, base + i]);
const NUM = L("1234567890", 2), QWE = L("QWERTYUIOP", 0x10), ASD = L("ASDFGHJKL", 0x1e), ZXC = L("ZXCVBNM", 0x2c);
const CTRL = ["Ctrl", 0x1d, 1.25], WIN = ["Win", E + 0x5b, 1.25], ALT = ["Alt", 0x38, 1.25];
const RALT = ["Alt", E + 0x38], RCTRL = ["Ctrl", E + 0x1d];
const UP = ["\u2191", E + 0x48], LEFT = ["\u2190", E + 0x4b], DOWN = ["\u2193", E + 0x50], RIGHT = ["\u2192", E + 0x4d];
const shift = (keys, dy) => keys.map(([cap, scan, x, y, w, h]) => [cap, scan, x, y + dy, w, h]);

// The 60% block: 15 units wide, five rows.
const MAIN = [
  ...row(0, 0, [["`", 0x29], ...NUM, ["-", 0x0c], ["=", 0x0d], ["Bksp", 0x0e, 2]]),
  ...row(1, 0, [["Tab", 0x0f, 1.5], ...QWE, ["[", 0x1a], ["]", 0x1b], ["\\", 0x2b, 1.5]]),
  ...row(2, 0, [["Caps", 0x3a, 1.75], ...ASD, [";", 0x27], ["'", 0x28], ["Enter", 0x1c, 2.25]]),
  ...row(3, 0, [["Shift", 0x2a, 2.25], ...ZXC, [",", 0x33], [".", 0x34], ["/", 0x35], ["Shift", 0x36, 2.75]]),
  ...row(4, 0, [CTRL, WIN, ALT, ["Space", 0x39, 6.25], [...RALT, 1.25], [...WIN.slice(0, 1), E + 0x5c, 1.25], ["Menu", E + 0x5d, 1.25], [...RCTRL, 1.25]]),
];

// 65%: 16 wide, arrows and a column of navigation keys.
const MAIN65 = [
  ...MAIN.filter((k) => k[3] <= 2),
  ...row(3, 0, [["Shift", 0x2a, 2.25], ...ZXC, [",", 0x33], [".", 0x34], ["/", 0x35], ["Shift", 0x36, 1.75], UP, ["End", E + 0x4f]]),
  ...row(4, 0, [CTRL, WIN, ALT, ["Space", 0x39, 6.25], RALT, RCTRL, gap(1), LEFT, DOWN, RIGHT]),
  ["Del", E + 0x53, 15, 0, 1], ["PgUp", E + 0x49, 15, 1, 1], ["PgDn", E + 0x51, 15, 2, 1],
];
// Esc and Fn row on top of the 65%.
const F = [["F1", 0x3b], ["F2", 0x3c], ["F3", 0x3d], ["F4", 0x3e], ["F5", 0x3f], ["F6", 0x40], ["F7", 0x41], ["F8", 0x42], ["F9", 0x43], ["F10", 0x44], ["F11", 0x57], ["F12", 0x58]];

const FULL = [
  ["Esc", 0x01, 0, 0, 1],
  ...row(0, 2, [...F.slice(0, 4), gap(0.5), ...F.slice(4, 8), gap(0.5), ...F.slice(8)]),
  ...row(0, 15.25, [["PrtSc", E + 0x37], ["ScrLk", 0x46]]),
  ...shift(MAIN, 1.5),
  ...row(1.5, 15.25, [["Ins", E + 0x52], ["Home", E + 0x47], ["PgUp", E + 0x49]]),
  ...row(2.5, 15.25, [["Del", E + 0x53], ["End", E + 0x4f], ["PgDn", E + 0x51]]),
  ...row(4.5, 16.25, [UP]),
  ...row(5.5, 15.25, [LEFT, DOWN, RIGHT]),
  // numpad
  ...row(1.5, 18.5, [["Num", 0x45], ["/", E + 0x35], ["*", 0x37], ["-", 0x4a]]),
  ...row(2.5, 18.5, [["7", 0x47], ["8", 0x48], ["9", 0x49]]), ["+", 0x4e, 21.5, 2.5, 1, 2],
  ...row(3.5, 18.5, [["4", 0x4b], ["5", 0x4c], ["6", 0x4d]]),
  ...row(4.5, 18.5, [["1", 0x4f], ["2", 0x50], ["3", 0x51]]), ["Enter", E + 0x1c, 21.5, 4.5, 1, 2],
  ...row(5.5, 18.5, [["0", 0x52, 2], [".", 0x53]]),
];

const RAW = {
  full: FULL,
  tkl: FULL.filter((k) => k[2] < 18.5),
  75: [...row(0, 0, [["Esc", 0x01], ...F]), ["Del", E + 0x53, 15, 0, 1], ...shift(MAIN65.filter((k) => k[1] !== E + 0x53), 1)],
  65: MAIN65,
  60: MAIN,
  // 50%: 12 wide, five rows, arrows kept.
  50: [
    ...row(0, 0, [["Esc", 0x01], ...NUM, ["Bksp", 0x0e]]),
    ...row(1, 0, [["Tab", 0x0f], ...QWE, ["Enter", 0x1c]]),
    ...row(2, 0, [["Caps", 0x3a], ...ASD, [";", 0x27], ["'", 0x28]]),
    ...row(3, 0, [["Shift", 0x2a], ...ZXC, [",", 0x33], [".", 0x34], ["/", 0x35], UP]),
    ...row(4, 0, [["Ctrl", 0x1d], ["Win", E + 0x5b], ["Alt", 0x38], ["Space", 0x39, 5], RALT, LEFT, DOWN, RIGHT]),
  ],
  // 40%: 13 wide, four rows; no number row.
  40: [
    ...row(0, 0, [["Tab", 0x0f, 1.5], ...QWE, ["Bksp", 0x0e, 1.5]]),
    ...row(1, 0, [["Esc", 0x01, 1.5], ...ASD, ["'", 0x28], ["Enter", 0x1c, 1.5]]),
    ...row(2, 0, [["Shift", 0x2a, 2], ...ZXC, [",", 0x33], [".", 0x34], ["/", 0x35], UP]),
    ...row(3, 0, [CTRL, WIN, ALT, ["Space", 0x39, 6.25], LEFT, DOWN, RIGHT]),
  ],
};

const build = (keys) => keys.map(([cap, scan, x, y, w, h = 1]) => ({ id: String(scan), cap, scan, x, y, w, h }));
export const LAYOUTS = { half: HALF, ...Object.fromEntries(Object.entries(RAW).map(([name, keys]) => [name, build(keys)])) };
export const FULL_KEYS = LAYOUTS.full;

// ?keyboard=<name>: "60", "60%", "TKL" all work; anything unknown is the half board.
export const layoutName = (value) => {
  const name = String(value ?? "").toLowerCase().replace("%", "").trim();
  return name in LAYOUTS ? name : "half";
};
