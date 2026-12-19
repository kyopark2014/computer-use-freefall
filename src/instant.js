"use strict";
// Instant commands: plain requests that need no model (Freefall's fast path).
// They still go through the same guard as everything else.
const rules = [
  [/^scroll\s+(up|down)(?:\s+(\d{1,2}))?$/i, (m) => `scroll 0 ${(m[1].toLowerCase() === "up" ? -1 : 1) * 400 * (+m[2] || 1)}`],
  [/^scroll\s+(left|right)(?:\s+(\d{1,2}))?$/i, (m) => `scroll ${(m[1].toLowerCase() === "left" ? -1 : 1) * 400 * (+m[2] || 1)} 0`],
  [/^next tab$/i, () => "press ctrl+tab"],
  [/^(?:previous|prev) tab$/i, () => "press ctrl+shift+tab"],
  [/^zoom in$/i, () => "press cmd+="],
  [/^zoom out$/i, () => "press cmd+-"],
  [/^press\s+(\S.*)$/i, (m) => `press ${m[1]}`],
  [/^type\s+"((?:\\.|[^"\\])*)"$/i, (m) => `type "${m[1]}"`],
  [/^open\s+((?:[\w-]+\.)+[a-z]{2,}\S*)$/i, (m) => `open "https://${m[1]}"`],
  [/^open\s+(\w[\w.+-]{0,29}(?: [\w.+-]{1,30}){0,2})$/i, (m) => `open "${m[1].trim()}"`],
];
function instant(text) {
  const t = text.trim();
  for (const [re, make] of rules) {
    const m = re.exec(t);
    if (m) return [make(m)];
  }
  return null;
}
module.exports = { instant };
