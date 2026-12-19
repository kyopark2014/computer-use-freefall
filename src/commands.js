"use strict";
// The line grammar the model writes, one command per line (as in Freefall).
// Coordinates are pixels of the screenshot the model was shown.
//
//   move X Y                      click X Y [left|right|middle] [xN]
//   double X Y                    drag X1 Y1 X2 Y2
//   scroll [X Y] DX DY            type "text"   |  type #N "text"
//   press KEY[+KEY]  |  press #N  focus #N
//   wait MS                       open "App"  |  open "https://…"
//   note "text"                   done "summary"
const { parseChord } = require("./keys");

const TOKEN = /"((?:\\.|[^"\\])*)"|(\S+)/g;
const unescape = (s) => s.replace(/\\(.)/g, (_, c) => ({ n: "\n", t: "\t" })[c] ?? c);
function tokenize(line) {
  const out = [];
  for (const m of line.matchAll(TOKEN)) out.push(m[1] !== undefined ? { q: true, v: unescape(m[1]) } : { q: false, v: m[2] });
  return out;
}
const num = (t, lo, hi, what) => {
  const n = Number(t?.v);
  if (!t || t.q || !Number.isFinite(n) || n < lo || n > hi) throw Error(`Invalid ${what}`);
  return n;
};
const elem = (t) => (t && !t.q && /^#\d{1,3}$/.test(t.v) ? +t.v.slice(1) : null);
const APP = /^[\p{L}\p{N} .+_-]{1,60}$/u;
const URL_OK = /^(?:https?:\/\/|mailto:)[^\s]{1,2000}$/i;

// Returns { cmd, ... } or null for blank / fence lines. Throws on a bad line.
function parse(line) {
  const text = line.trim();
  if (!text || text.startsWith("```")) return null;
  const t = tokenize(text);
  const cmd = t[0].v.toLowerCase();
  const a = t.slice(1);
  const need = (n) => { if (a.length < n) throw Error(`Invalid ${cmd}`); };
  switch (cmd) {
    case "move": case "double": need(2);
      return { cmd, x: num(a[0], 0, 20000, "x"), y: num(a[1], 0, 20000, "y") };
    case "click": {
      need(2);
      const c = { cmd, x: num(a[0], 0, 20000, "x"), y: num(a[1], 0, 20000, "y"), button: "left", count: 1 };
      for (const x of a.slice(2)) {
        if (["left", "right", "middle"].includes(x.v)) c.button = x.v;
        else if (/^x[1-3]$/.test(x.v)) c.count = +x.v.slice(1);
        else throw Error("Invalid click option");
      }
      return c;
    }
    case "drag": need(4);
      return { cmd, x: num(a[0], 0, 20000, "x"), y: num(a[1], 0, 20000, "y"), x2: num(a[2], 0, 20000, "x"), y2: num(a[3], 0, 20000, "y") };
    case "scroll": {
      if (a.length === 2) return { cmd, dx: num(a[0], -3000, 3000, "dx"), dy: num(a[1], -3000, 3000, "dy") };
      need(4);
      return { cmd, x: num(a[0], 0, 20000, "x"), y: num(a[1], 0, 20000, "y"), dx: num(a[2], -3000, 3000, "dx"), dy: num(a[3], -3000, 3000, "dy") };
    }
    case "type": {
      const n = elem(a[0]);
      const s = n ? a[1] : a[0];
      if (!s || !s.q || !s.v || s.v.length > 5000) throw Error("type needs quoted text");
      return { cmd, n, text: s.v };
    }
    case "press": {
      const n = elem(a[0]);
      if (n) return { cmd, n };
      need(1);
      return { cmd, text: parseChord(a.map((x) => x.v).join("+")).text };
    }
    case "focus": {
      const n = elem(a[0]);
      if (!n) throw Error("focus needs #N");
      return { cmd, n };
    }
    case "wait": need(1);
      return { cmd, ms: num(a[0], 100, 5000, "wait") };
    case "open": {
      need(1);
      const v = a.map((x) => x.v).join(" ");
      if (!APP.test(v) && !URL_OK.test(v)) throw Error("Unsupported open target");
      return { cmd, text: v };
    }
    case "note": case "done":
      return { cmd, text: a.map((x) => x.v).join(" ").slice(0, 2000) };
    default:
      throw Error(`Unknown command: ${cmd}`);
  }
}
// Commands that can change the screen. Everything else is free.
const MUTATES = new Set(["click", "double", "drag", "scroll", "type", "press", "focus", "open"]);
const mutates = (c) => MUTATES.has(c.cmd);
const show = (c) => {
  const p = c.x != null ? ` @${Math.round(c.x)},${Math.round(c.y)}` : "";
  const t = c.n ? ` #${c.n}` : "";
  return `${c.cmd}${t}${c.text ? " " + JSON.stringify(c.text.slice(0, 60)) : ""}${p}`;
};
module.exports = { parse, mutates, show, tokenize };
