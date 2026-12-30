// Turns a CetiMind reply into what the bubble types out. No DOM.

/** Plain runs of text: [{ text, action }]. action is an *action* or emphasis, drawn in italics. */
export function runs(raw, writing = false) {
  let s = raw.replace(/\r/g, "");
  // While the reply is being written, hold back a mark that may still close.
  if (writing) s = s.replace(/\[[^\[\]\n]*(\]|\]\([^)\n]*)?$/, "").replace(/!$/, "");
  s = s
    .replace(/^[ \t]*```.*$/gm, "")                        // code fences
    .replace(/!\[[^\]\n]*\]\([^)\n]*\)/g, "")              // pictures
    .replace(/\[([^\]\n]+)\]\([^)\n]*\)/g, "$1")           // links keep their words
    .replace(/\[[^\[\]\n]*\][ \t]*/g, "")                  // speech tags such as [sigh]
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, "")                  // headings
    .replace(/^[ \t]*[-*+][ \t]+/gm, "• ")                 // list items
    .replace(/\*\*([^*\n]+)\*\*/g, "$1")
    .replace(/`([^`\n]+)`/g, "$1");
  if (writing) s = s.replace(/(^|[^*\w])\*{1,2}(?![\s*])[^*\n]*\*?$/, "$1").replace(/`[^`\n]*$/, "");
  s = s.replace(/[ \t]+\n/g, "\n").replace(/\n{2,}/g, "\n").trim();

  const out = [];
  let at = 0;
  for (const m of s.matchAll(/(?<![*\w\\])\*(?![\s*])([^*\n]+)(?<!\s)\*(?!\*)/g)) {
    if (m.index > at) out.push({ text: s.slice(at, m.index), action: false });
    out.push({ text: m[1], action: true });
    at = m.index + m[0].length;
  }
  if (at < s.length) out.push({ text: s.slice(at), action: false });
  return out;
}

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const WIDE = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uff00-\uffef]/;

/** One entry per visible character. cost is its typing time: a kana or kanji takes longer to say than a letter. */
export function glyphs(list) {
  return list.flatMap(({ text, action }) =>
    Array.from(segmenter.segment(text), ({ segment }) => ({ ch: segment, action, wide: WIDE.test(segment), cost: WIDE.test(segment) ? 2.5 : 1 })));
}
