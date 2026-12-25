"use strict";
// Accessibility (AX) lookups: what control sits under a point, which app is in
// front, and a native "press" for buttons. Only role, title and description
// are read - never field values.
const { ffi, lib, permissions } = require("./quartz");

const cf = ffi.load("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation");
const g = {
  system: lib.func("void *AXUIElementCreateSystemWide()"),
  hit: lib.func("int AXUIElementCopyElementAtPosition(void *, float, float, _Out_ void **)"),
  attr: lib.func("int AXUIElementCopyAttributeValue(void *, void *, _Out_ void **)"),
  actions: lib.func("int AXUIElementCopyActionNames(void *, _Out_ void **)"),
  perform: lib.func("int AXUIElementPerformAction(void *, void *)"),
  timeout: lib.func("int AXUIElementSetMessagingTimeout(void *, float)"),
  pid: lib.func("int AXUIElementGetPid(void *, _Out_ int *)"),
  app: lib.func("void *AXUIElementCreateApplication(int)"),
  axValue: lib.func("bool AXValueGetValue(void *, int, _Out_ double *)"),
  mk: cf.func("void *CFStringCreateWithCString(void *, const char *, uint32_t)"),
  get: cf.func("bool CFStringGetCString(void *, void *, long, uint32_t)"),
  typeOf: cf.func("unsigned long CFGetTypeID(void *)"),
  strType: cf.func("unsigned long CFStringGetTypeID()"),
  arrCount: cf.func("long CFArrayGetCount(void *)"),
  arrAt: cf.func("void *CFArrayGetValueAtIndex(void *, long)"),
  release: cf.func("void CFRelease(void *)"),
};
const UTF8 = 0x08000100;
const strings = new Map();
const cfs = (s) => {
  if (!strings.has(s)) strings.set(s, g.mk(null, s, UTF8));
  return strings.get(s);
};
function text(ref) {
  if (!ref || g.typeOf(ref) !== g.strType()) return "";
  const buf = Buffer.alloc(300);
  return g.get(ref, buf, buf.length, UTF8) ? buf.toString("utf8").replace(/\0.*$/s, "").slice(0, 96) : "";
}
function read(el, name) {
  const out = [null];
  if (g.attr(el, cfs(name), out) !== 0 || !out[0]) return null;
  return out[0];
}
const readText = (el, name) => {
  const ref = read(el, name);
  if (!ref) return "";
  const s = text(ref);
  g.release(ref);
  return s;
};

// { role, name, element } for the control at a screen point (points).
function controlAt(x, y) {
  if (!permissions().accessibility) return null;
  const sys = g.system();
  g.timeout(sys, 0.25);
  const out = [null];
  if (g.hit(sys, x, y, out) !== 0 || !out[0]) return null;
  const el = out[0];
  const role = readText(el, "AXRole");
  const name = readText(el, "AXTitle") || readText(el, "AXDescription") || readText(el, "AXHelp");
  return { role, name, element: el };
}
function pressable(item) {
  if (!item || item.role !== "AXButton") return false;
  const out = [null];
  if (g.actions(item.element, out) !== 0 || !out[0]) return false;
  let ok = false;
  for (let i = 0, n = g.arrCount(out[0]); i < n; i++)
    if (text(g.arrAt(out[0], i)) === "AXPress") ok = true;
  g.release(out[0]);
  return ok;
}
// true when the native press was accepted.
const press = (item) => g.perform(item.element, cfs("AXPress")) === 0;
const free = (item) => item?.element && g.release(item.element);

// Name of the app in front, or "" when unknown. AXFocusedApplication on the
// system-wide element fails on recent macOS, so ask Launch Services instead.
const { execFileSync } = require("node:child_process");
function frontApp() {
  try {
    const run = (args) =>
      execFileSync("/usr/bin/lsappinfo", args, { encoding: "utf8", timeout: 400 });
    const asn = run(["front"]).trim();
    if (!asn) return "";
    const out = run(["info", "-only", "name", asn]);
    const m = /"LSDisplayName"="([^"]*)"/.exec(out) || /^\s*"([^"]+)"\s+ASN:/m.exec(out);
    return m ? m[1] : "";
  } catch {
    return "";
  }
}

function frontPid() {
  try {
    const run = (args) => execFileSync("/usr/bin/lsappinfo", args, { encoding: "utf8", timeout: 400 });
    const asn = run(["front"]).trim();
    const out = asn ? run(["info", "-only", "pid", asn]) : "";
    const m = /"pid"=(\d+)/.exec(out) || /\bpid\s*=\s*(\d+)/.exec(out);
    return m ? +m[1] : 0;
  } catch {
    return 0;
  }
}

// ---- #N element list for the front app --------------------------------------
// Only role, label and frame are read. Field values are never read, and
// secure (password) fields are flagged so nothing can be typed into them.
const LISTED = new Set([
  "AXButton", "AXTextField", "AXTextArea", "AXCheckBox", "AXRadioButton", "AXPopUpButton",
  "AXComboBox", "AXLink", "AXMenuItem", "AXMenuBarItem", "AXMenuButton", "AXTab",
  "AXSlider", "AXDisclosureTriangle", "AXSearchField",
]);
const TEXT_ROLES = new Set(["AXTextField", "AXTextArea", "AXComboBox", "AXSearchField"]);
const MAX_ELEMENTS = 120, MAX_DEPTH = 10, BUDGET_MS = 1500;
let holders = []; // CFArrays that keep the listed elements alive
function releaseList() {
  holders.forEach((r) => g.release(r));
  holders = [];
}
function frame(el) {
  const num = (name, type) => {
    const ref = read(el, name);
    if (!ref) return null;
    const out = [0, 0];
    const ok = g.axValue(ref, type, out);
    g.release(ref);
    return ok ? out : null;
  };
  const p = num("AXPosition", 1), sz = num("AXSize", 2);
  return p && sz ? { x: p[0], y: p[1], w: sz[0], h: sz[1] } : null;
}
function describe(el) {
  const role = readText(el, "AXRole");
  const label = readText(el, "AXTitle") || readText(el, "AXDescription") || readText(el, "AXPlaceholderValue") || readText(el, "AXHelp");
  return { role, label, secure: readText(el, "AXSubrole") === "AXSecureTextField" };
}
// -> [{ n, role, label, secure, text, frame, element }] numbered from 1.
// `bounds` is the display rectangle in points; elements outside it are skipped.
function listElements(bounds, pidOverride) {
  releaseList();
  if (!permissions().accessibility) return [];
  const pid = pidOverride || frontPid();
  if (!pid) return [];
  const root = g.app(pid);
  g.timeout(root, 0.25);
  holders.push(root);
  const out = [];
  const started = performance.now();
  const walk = (el, depth) => {
    if (depth > MAX_DEPTH || out.length >= MAX_ELEMENTS || performance.now() - started > BUDGET_MS) return;
    const kids = read(el, "AXChildren");
    if (!kids) return;
    holders.push(kids);
    for (let i = 0, n = g.arrCount(kids); i < n && out.length < MAX_ELEMENTS; i++) {
      const kid = g.arrAt(kids, i);
      const role = readText(kid, "AXRole");
      if (LISTED.has(role)) {
        const fr = frame(kid);
        const onScreen = fr && fr.w > 2 && fr.h > 2 && fr.x + fr.w > bounds.x && fr.y + fr.h > bounds.y &&
          fr.x < bounds.x + bounds.w && fr.y < bounds.y + bounds.h;
        const d = onScreen ? describe(kid) : null;
        // Nameless buttons (window controls, icons) only add noise.
        if (d && !(role === "AXButton" && !d.label)) {
          out.push({ n: out.length + 1, ...d, text: TEXT_ROLES.has(role), frame: fr, element: kid });
        }
      }
      walk(kid, depth + 1);
    }
  };
  // Only the front window: other windows and the menu bar are noise.
  const win = read(root, "AXFocusedWindow") || read(root, "AXMainWindow");
  if (win) holders.push(win);
  walk(win || root, 0);
  return out;
}
// Frame (points) of the front app's focused window, or null.
function frontWindowFrame(pid = frontPid()) {
  if (!pid || !permissions().accessibility) return null;
  const root = g.app(pid);
  g.timeout(root, 0.25);
  try {
    const win = read(root, "AXFocusedWindow") || read(root, "AXMainWindow");
    if (!win) return null;
    try { return frame(win); } finally { g.release(win); }
  } finally {
    g.release(root);
  }
}
// Is this still the control that was listed? Called right before acting.
function recheck(item) {
  const d = describe(item.element);
  return d.role === item.role && d.label === item.label;
}
const nativePress = (item) => pressable({ role: "AXButton", element: item.element }) && press(item);
module.exports = { controlAt, pressable, press, free, frontApp, frontPid, listElements, releaseList, recheck, nativePress, frontWindowFrame };
