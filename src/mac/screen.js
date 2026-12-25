"use strict";
// Screenshot of the main display, all in memory: CoreGraphics grabs the pixels,
// scales them, and ImageIO encodes the JPEG. No child process and no temp files.
// Returns a JPEG for the model and a tiny thumbnail used locally to tell
// whether the screen changed.
const ffi = require("koffi");

const cg = ffi.load("/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices");
const cf = ffi.load("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation");
const io = ffi.load("/System/Library/Frameworks/ImageIO.framework/ImageIO");

const Rect = ffi.struct("CUScreenRect", { x: "double", y: "double", w: "double", h: "double" });
const f = {
  mainId: cg.func("uint32_t CGMainDisplayID()"),
  grab: cg.func("void *CGDisplayCreateImage(uint32_t)"),
  crop: cg.func("void *CGImageCreateWithImageInRect(void *, CUScreenRect)"),
  width: cg.func("size_t CGImageGetWidth(void *)"),
  height: cg.func("size_t CGImageGetHeight(void *)"),
  space: cg.func("void *CGColorSpaceCreateDeviceRGB()"),
  context: cg.func("void *CGBitmapContextCreate(void *, size_t, size_t, size_t, size_t, void *, uint32_t)"),
  draw: cg.func("void CGContextDrawImage(void *, CUScreenRect, void *)"),
  quality: cg.func("void CGContextSetInterpolationQuality(void *, int)"),
  pixels: cg.func("void *CGBitmapContextGetData(void *)"),
  snapshot: cg.func("void *CGBitmapContextCreateImage(void *)"),
  release: cf.func("void CFRelease(void *)"),
  dataNew: cf.func("void *CFDataCreateMutable(void *, long)"),
  dataLen: cf.func("long CFDataGetLength(void *)"),
  dataPtr: cf.func("void *CFDataGetBytePtr(void *)"),
  string: cf.func("void *CFStringCreateWithCString(void *, const char *, uint32_t)"),
  number: cf.func("void *CFNumberCreate(void *, int, const void *)"),
  dictNew: cf.func("void *CFDictionaryCreateMutable(void *, long, void *, void *)"),
  dictSet: cf.func("void CFDictionarySetValue(void *, void *, void *)"),
  dest: io.func("void *CGImageDestinationCreateWithData(void *, void *, size_t, void *)"),
  add: io.func("void CGImageDestinationAddImage(void *, void *, void *)"),
  finish: io.func("bool CGImageDestinationFinalize(void *)"),
};
const UTF8 = 0x08000100;
const RGBA = 0x2002; // premultiplied first, 32-bit little endian
const THUMB = { w: 64, h: 36 };
const JPEG_QUALITY = 0.7;

// Constants live for the whole process.
const jpegType = f.string(null, "public.jpeg", UTF8);
const qualityKey = f.string(null, "kCGImageDestinationLossyCompressionQuality", UTF8);
const qualityValue = (() => {
  const b = Buffer.alloc(8);
  b.writeDoubleLE(JPEG_QUALITY);
  return f.number(null, 6, b); // kCFNumberFloat64Type
})();
const colorSpace = f.space();

// Draw `image` scaled to w x h into a new bitmap context. Caller releases it.
function scaled(image, w, h) {
  const ctx = f.context(null, w, h, 8, w * 4, colorSpace, RGBA);
  if (!ctx) throw Error("Couldn’t create an image buffer");
  f.quality(ctx, 3); // high
  f.draw(ctx, { x: 0, y: 0, w, h }, image);
  return ctx;
}
function encodeJpeg(image) {
  const data = f.dataNew(null, 0);
  const out = f.dest(data, jpegType, 1, null);
  const options = f.dictNew(null, 0, null, null);
  f.dictSet(options, qualityKey, qualityValue);
  f.add(out, image, options);
  try {
    if (!f.finish(out)) throw Error("Couldn’t encode the screenshot");
    return Buffer.from(ffi.decode(f.dataPtr(data), "uint8_t", f.dataLen(data)));
  } finally {
    [options, out, data].forEach(f.release);
  }
}
// Grayscale 64x36 from the BGRA thumbnail: one byte per pixel.
function gray(ctx) {
  const raw = Buffer.from(ffi.decode(f.pixels(ctx), "uint8_t", THUMB.w * THUMB.h * 4));
  const out = Buffer.alloc(THUMB.w * THUMB.h);
  for (let i = 0; i < out.length; i++)
    out[i] = (raw[i * 4] * 29 + raw[i * 4 + 1] * 150 + raw[i * 4 + 2] * 77) >> 8;
  return out;
}

// The part of `display` (points) a window frame covers, padded so pop-up menus
// that hang just outside the window still show. null when it is too small to
// be a real window (then the whole display is used).
function regionOf(frame, display, pad = 24) {
  if (!frame) return null;
  const x0 = Math.max(display.x, frame.x - pad), y0 = Math.max(display.y, frame.y - pad);
  const x1 = Math.min(display.x + display.w, frame.x + frame.w + pad);
  const y1 = Math.min(display.y + display.h, frame.y + frame.h + pad);
  if (x1 - x0 < 200 || y1 - y0 < 150) return null;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
// `region` (points) as a pixel rectangle of an image of the whole `display`.
function cropRect(region, display, imageW, imageH) {
  const kx = imageW / display.w, ky = imageH / display.h;
  const x = Math.max(0, Math.floor((region.x - display.x) * kx)), y = Math.max(0, Math.floor((region.y - display.y) * ky));
  return { x, y, w: Math.min(imageW - x, Math.round(region.w * kx)), h: Math.min(imageH - y, Math.round(region.h * ky)) };
}

// { image: JPEG Buffer (long side <= width), thumb: Buffer, w, h } of the main
// display, or of `region` (points) inside it when given with `display`.
// `thumbOnly` skips the JPEG when only a change check is needed. The thumbnail
// always covers the whole display so a menu outside the window still counts.
function capture(width = 1280, { thumbOnly = false, region = null, display = null } = {}) {
  const shot = f.grab(f.mainId());
  if (!shot) throw Error("Couldn’t capture the screen. Check Screen Recording permission.");
  const cleanup = [shot];
  try {
    const small = scaled(shot, THUMB.w, THUMB.h);
    cleanup.push(small);
    const thumb = gray(small);
    if (thumbOnly) return { image: null, thumb, w: 0, h: 0 };
    let source = shot, sw = f.width(shot), sh = f.height(shot);
    if (region && display) {
      const r = cropRect(region, display, sw, sh);
      const part = r.w > 0 && r.h > 0 ? f.crop(shot, r) : null;
      if (part) { cleanup.push(part); source = part; sw = r.w; sh = r.h; }
    }
    const k = Math.min(1, width / Math.max(sw, sh));
    const w = Math.round(sw * k), h = Math.round(sh * k);
    const big = scaled(source, w, h);
    cleanup.push(big);
    const picture = f.snapshot(big);
    cleanup.push(picture);
    return { image: encodeJpeg(picture), thumb, w, h };
  } finally {
    cleanup.forEach(f.release);
  }
}
// Fraction of thumbnail bytes that differ noticeably. A ticking clock stays
// far below the threshold; opening a menu or a page goes far above it.
function difference(a, b) {
  if (!a || !b || a.length !== b.length) return 1;
  let changed = 0;
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 24) changed++;
  return changed / a.length;
}
const CHANGED = 0.004;
module.exports = { capture, difference, regionOf, cropRect, CHANGED, THUMB };
