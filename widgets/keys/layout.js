// Keys on the board. The server passes these scan codes to the input helper, which reports
// nothing else, so adding a key here is all it takes (then restart the server).
// Scan codes are physical positions, so the board works on any keyboard language.
// [cap, scan code, row, column, column span]; column 1 is the wide one.
export const KEYS = [
  ["Esc", 0x01, 1, 1], ["1", 0x02, 1, 2], ["2", 0x03, 1, 3], ["3", 0x04, 1, 4], ["4", 0x05, 1, 5], ["5", 0x06, 1, 6],
  ["Tab", 0x0f, 2, 1], ["Q", 0x10, 2, 2], ["W", 0x11, 2, 3], ["E", 0x12, 2, 4], ["R", 0x13, 2, 5], ["T", 0x14, 2, 6],
  ["Caps", 0x3a, 3, 1], ["A", 0x1e, 3, 2], ["S", 0x1f, 3, 3], ["D", 0x20, 3, 4], ["F", 0x21, 3, 5], ["G", 0x22, 3, 6],
  ["Shift", 0x2a, 4, 1], ["Z", 0x2c, 4, 2], ["X", 0x2d, 4, 3], ["C", 0x2e, 4, 4], ["V", 0x2f, 4, 5], ["B", 0x30, 4, 6],
  ["Ctrl", 0x1d, 5, 1], ["Alt", 0x38, 5, 2], ["Space", 0x39, 5, 3, 4],
].map(([cap, scan, row, col, span = 1]) => ({ id: String(scan), cap, scan, row, col, span }));
