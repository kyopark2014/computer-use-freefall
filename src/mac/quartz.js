"use strict";
// Thin koffi bindings to Quartz Event Services. No shell, no helper process on
// the input path. Only used from the main process.
const ffi = require("koffi");

const lib = ffi.load(
  "/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices",
);
const Point = ffi.struct("CUPoint", { x: "double", y: "double" });
const Rect = ffi.struct("CURect", { x: "double", y: "double", w: "double", h: "double" });

const f = {
  mouse: lib.func("void *CGEventCreateMouseEvent(void *, int, CUPoint, int)"),
  wheel: lib.func("void *CGEventCreateScrollWheelEvent(void *, int, uint32_t, ...)"),
  key: lib.func("void *CGEventCreateKeyboardEvent(void *, uint16_t, bool)"),
  unicode: lib.func("void CGEventKeyboardSetUnicodeString(void *, unsigned long, const void *)"),
  flags: lib.func("void CGEventSetFlags(void *, uint64_t)"),
  field: lib.func("void CGEventSetIntegerValueField(void *, int, int64_t)"),
  post: lib.func("void CGEventPost(int, void *)"),
  release: lib.func("void CFRelease(void *)"),
  idle: lib.func("double CGEventSourceSecondsSinceLastEventType(int, uint32_t)"),
  held: lib.func("bool CGEventSourceButtonState(int, uint32_t)"),
  mainId: lib.func("uint32_t CGMainDisplayID()"),
  bounds: lib.func("CURect CGDisplayBounds(uint32_t)"),
  trusted: lib.func("bool AXIsProcessTrusted()"),
  screenOk: lib.func("bool CGPreflightScreenCaptureAccess()"),
  location: lib.func("void *CGEventCreate(void *)"),
  where: lib.func("CUPoint CGEventGetLocation(void *)"),
};

const emit = (e) => {
  f.post(0, e); // kCGHIDEventTap
  f.release(e);
};
// Combined session state IDs: 1 = kCGEventSourceStateCombinedSessionState.
const SESSION = 1;
const ANY = 0xffffffff; // kCGAnyInputEventType

const permissions = () => ({ accessibility: f.trusted(), screen: f.screenOk() });
const display = () => f.bounds(f.mainId()); // points, origin top-left
const cursor = () => {
  const e = f.location(null);
  const p = f.where(e);
  f.release(e);
  return { x: p.x, y: p.y };
};
// Seconds since the person last touched the keyboard (type 10 = keyDown).
const typing = () => f.idle(SESSION, 10) < 0.04;
const pressing = () => [0, 1, 2].some((b) => f.held(SESSION, b));

const move = (p) => emit(f.mouse(null, 5, p, 0));
function click(p, { button = "left", count = 1 } = {}) {
  const [down, up, btn] = button === "right" ? [3, 4, 1] : button === "middle" ? [25, 26, 2] : [1, 2, 0];
  move(p);
  for (let i = 1; i <= count; i++)
    for (const type of [down, up]) {
      const e = f.mouse(null, type, p, btn);
      f.field(e, 1, i); // kCGMouseEventClickState
      emit(e);
    }
}
// dy > 0 scrolls down, dx > 0 scrolls right (pixels).
const scroll = (dy, dx = 0) => emit(f.wheel(null, 0, 2, "int", -dy, "int", -dx));
// Press at a, drag in a few steps, release at b.
function drag(a, b, steps = 12) {
  move(a);
  emit(f.mouse(null, 1, a, 0));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    emit(f.mouse(null, 6, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, 0));
  }
  emit(f.mouse(null, 2, b, 0));
}
function key(code, down, mask = 0) {
  const e = f.key(null, code, down);
  f.flags(e, mask);
  emit(e);
}
function chord({ code, flags }) {
  key(code, true, flags);
  key(code, false, flags);
}
// Unicode typing in small chunks so any language and emoji work.
function type(value) {
  for (const chunk of value.match(/.{1,12}/gsu) || [])
    for (const down of [true, false]) {
      const e = f.key(null, 0, down);
      f.flags(e, 0);
      f.unicode(e, chunk.length, Buffer.from(chunk, "utf16le"));
      emit(e);
    }
}
module.exports = { permissions, display, cursor, typing, pressing, move, click, drag, scroll, chord, type, ffi, lib, Point, ANY };
