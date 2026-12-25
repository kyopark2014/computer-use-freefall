"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { parse } = require("../src/commands");
const { instant } = require("../src/instant");
const { Guard } = require("../src/guard");

test("parses the line grammar", () => {
  assert.deepStrictEqual(parse('click 640 360 right x2'), { cmd: "click", x: 640, y: 360, button: "right", count: 2 });
  assert.deepStrictEqual(parse('type #4 "hello \\"you\\""'), { cmd: "type", n: 4, text: 'hello "you"' });
  assert.deepStrictEqual(parse("press #7"), { cmd: "press", n: 7 });
  assert.strictEqual(parse("press Command+L").text, "cmd+l");
  assert.deepStrictEqual(parse("scroll 0 400"), { cmd: "scroll", dx: 0, dy: 400 });
  assert.strictEqual(parse("```"), null);
  assert.strictEqual(parse("done \"ok\"").text, "ok");
});
test("rejects bad lines", () => {
  for (const l of ["fly 1 2", "click 1", "type hello", "open \"a;b|c\"", "press hyper+x", "wait 99999", "focus 3"])
    assert.throws(() => parse(l), l);
});
test("instant commands skip the model", () => {
  assert.deepStrictEqual(instant("scroll down 2"), ["scroll 0 800"]);
  assert.deepStrictEqual(instant("next tab"), ["press ctrl+tab"]);
  assert.deepStrictEqual(instant("open example.com"), ['open "https://example.com"']);
  assert.deepStrictEqual(instant("open Safari"), ['open "Safari"']);
  assert.strictEqual(instant("강남역 맛집 검색해줘"), null);
  assert.strictEqual(instant("open Chrome and search for cats"), null);
});
test("auto never asks", () => {
  const g = new Guard({ mode: "auto" });
  assert.strictEqual(g.review(parse("press cmd+q"), null).ask, false);
  assert.strictEqual(g.review(parse("press enter"), null).ask, false);
  assert.strictEqual(g.review(parse("click 1 1"), { label: "Send" }).ask, false);
});
test("guard modes and quit/close", () => {
  const click = parse("click 1 1"), quit = parse("press cmd+q"), close = parse("press cmd+w");
  const buy = { role: "AXButton", label: "Buy now" };
  assert.strictEqual(new Guard({ mode: "matters" }).review(click, null).ask, false);
  assert.strictEqual(new Guard({ mode: "matters" }).review(click, buy).kind, "pay");
  assert.strictEqual(new Guard({ mode: "matters" }).review(click, buy).ask, true);
  assert.strictEqual(new Guard({ mode: "all" }).review(click, null).ask, true);
  for (const m of ["all", "matters", "never"]) {
    assert.strictEqual(new Guard({ mode: m }).review(quit, null).ask, true);
    assert.strictEqual(new Guard({ mode: m }).review(close, null).ask, true);
  }
  assert.strictEqual(new Guard({ mode: "never" }).review(parse("press enter"), null).ask, false);
});
test("blocks repeats, passwords and the host terminal", () => {
  const g = new Guard({ mode: "matters", hostApp: "Terminal" });
  const c = parse("click 5 5");
  g.precheck(c, null, "Safari"); g.after(c, false); g.freshScreen();
  assert.throws(() => g.precheck(c, null, "Safari"), /no visible effect/);
  assert.throws(() => new Guard().precheck(parse('type #1 "x"'), { secure: true }, "Safari"), /password/);
  assert.throws(() => new Guard({ hostApp: "Terminal" }).precheck(parse('type "x"'), null, "Terminal"), /terminal/);
});

test("window crop: region, padding and pixel rectangle", () => {
  const { regionOf, cropRect } = require("../src/mac/screen");
  const d = { x: 0, y: 0, w: 1440, h: 900 };
  assert.deepStrictEqual(regionOf({ x: 100, y: 100, w: 800, h: 600 }, d), { x: 76, y: 76, w: 848, h: 648 });
  assert.deepStrictEqual(regionOf({ x: -50, y: -10, w: 400, h: 300 }, d), { x: 0, y: 0, w: 374, h: 314 }); // clamped to the display
  assert.strictEqual(regionOf({ x: 0, y: 0, w: 50, h: 40 }, d), null); // too small: use the whole display
  assert.strictEqual(regionOf(null, d), null);
  assert.deepStrictEqual(cropRect({ x: 100, y: 50, w: 400, h: 300 }, d, 2880, 1800), { x: 200, y: 100, w: 800, h: 600 }); // retina x2
});

test("a position command after the screen changed is skipped; typing is not", async () => {
  const { Executor } = require("../src/executor");
  const e = new Executor({ guard: new Guard({ mode: "auto" }), approve: async () => true, log: () => {}, screen: { snapshot: () => ({ thumb: null }), changed: () => false } });
  e.view = { display: { x: 0, y: 0, w: 100, h: 100 }, area: { x: 0, y: 0, w: 100, h: 100 }, shot: { w: 100, h: 100 }, elements: [] };
  e.stale = true;
  const r = await e.runCommand(parse("click 10 10"), new AbortController().signal);
  assert.strictEqual(r.stop, true);
  assert.match(r.text, /out of date/);
});
