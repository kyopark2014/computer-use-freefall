"use strict";
// macOS virtual key codes (ANSI layout) and chord parsing. Chords look like
// "cmd+shift+4" or "enter". Nothing here touches the system.
const KEYS = {
  enter: 36, return: 36, tab: 48, space: 49, escape: 53, backspace: 51,
  delete: 117, left: 123, right: 124, down: 125, up: 126, home: 115, end: 119,
  pageup: 116, pagedown: 121,
  "-": 27, "=": 24, ",": 43, ".": 47, "/": 44, "[": 33, "]": 30, ";": 41,
  "'": 39, "\\": 42, "`": 50,
};
"a:0,b:11,c:8,d:2,e:14,f:3,g:5,h:4,i:34,j:38,k:40,l:37,m:46,n:45,o:31,p:35,q:12,r:15,s:1,t:17,u:32,v:9,w:13,x:7,y:16,z:6"
  .split(",")
  .forEach((p) => (KEYS[p[0]] = +p.slice(2)));
[29, 18, 19, 20, 21, 23, 22, 26, 28, 25].forEach((c, i) => (KEYS[i] = c));
const FLAGS = { shift: 0x20000, ctrl: 0x40000, alt: 0x80000, cmd: 0x100000 };
const ALIASES = {
  command: "cmd", primary: "cmd", meta: "cmd", control: "ctrl", option: "alt",
  opt: "alt", esc: "escape", del: "backspace", pgup: "pageup", pgdn: "pagedown",
  "page up": "pageup", "page down": "pagedown", "arrow up": "up",
  "arrow down": "down", "arrow left": "left", "arrow right": "right",
};
function normalize(text) {
  return String(text)
    .toLowerCase()
    .split("+")
    .map((p) => p.trim())
    .map((p) => ALIASES[p] ?? p)
    .join("+");
}
// -> { code, flags, text } or throws.
function parseChord(raw) {
  const text = normalize(raw);
  const parts = text.split("+");
  // "cmd++" style is not supported; a lone "+" is not a key either.
  const key = parts.pop();
  if (!parts.length && key === "") throw Error("Unsupported shortcut");
  if (parts.length > 4 || !Object.hasOwn(KEYS, key))
    throw Error("Unsupported shortcut");
  let flags = 0;
  for (const m of parts) {
    if (!Object.hasOwn(FLAGS, m)) throw Error("Unsupported shortcut");
    flags |= FLAGS[m];
  }
  return { code: KEYS[key], flags, text };
}
// Keys that cannot change anything on their own. Everything else is reviewed.
const SAFE =
  /^(?:tab|shift\+tab|escape|left|right|up|down|home|end|pageup|pagedown|cmd\+[lfta=\-1-9]|ctrl\+(?:shift\+)?tab)$/;
const isSafeChord = (text) => SAFE.test(normalize(text));
module.exports = { KEYS, FLAGS, parseChord, normalize, isSafeChord };
