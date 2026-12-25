"use strict";
// Runs one parsed command. Everything that must hold right before input
// (takeover, same target, same app, same #N element) lives here.
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { setTimeout: sleep } = require("node:timers/promises");
const q = require("./mac/quartz");
const ax = require("./mac/ax");
const cfg = require("./config");
const { parseChord } = require("./keys");
const { mutates, show } = require("./commands");
const { sameControl } = require("./guard");
const run = promisify(execFile);

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const center = (f) => ({ x: f.x + f.w / 2, y: f.y + f.h / 2 });

class Executor {
  // `view` is { display, shot:{w,h}, elements } of the screenshot the model saw.
  constructor({ guard, approve, log = () => {}, screen }) {
    Object.assign(this, { guard, approve, log, screen });
    this.last = q.cursor();
    this.view = null;
    this.stale = false;
  }
  setView(view) {
    this.view = view;
    this.stale = false;
    this.last = q.cursor();
  }
  toPoint(x, y) {
    const { area: d, shot: s } = this.view; // the region the screenshot shows, in points
    return { x: d.x + (x / s.w) * d.w, y: d.y + (y / s.h) * d.h };
  }
  checkTakeover(signal) {
    signal.throwIfAborted();
    const moved = dist(q.cursor(), this.last);
    const why = cfg.strictPointer && moved > 6 ? `pointer moved ${Math.round(moved)}pt` : q.typing() ? "keyboard activity" : "";
    if (why) throw Error(`Paused · You took control (${why})`);
    const now = performance.now();
    if (q.pressing()) {
      this.heldSince ??= now;
      if (now - this.heldSince > 400) throw Error("Paused · You took control (mouse button held)");
    } else this.heldSince = null;
  }
  goto(p) { q.move(p); this.last = p; }

  // Returns { text, stop }. Throws "Paused …" to end the whole request.
  async runCommand(c, signal) {
    this.checkTakeover(signal);
    if (c.cmd === "note") { this.log(`  ✎ ${c.text}`); return { text: "" }; }
    // After the screen changed, a position from the old screenshot points at
    // something else. Keys and typing still run; positions wait for a new picture.
    if (this.stale && c.x != null && ["click", "double", "drag", "move"].includes(c.cmd))
      return { stop: true, text: `\`${show(c)}\` skipped: the screen changed earlier in this reply, so this position is out of date. Use the new screenshot.` };
    let point = c.x != null ? this.toPoint(c.x, c.y) : null;
    let item = null; // a listed #N element
    let hit = null; // AX control under a pixel click (read-only)
    if (c.n) {
      if (this.stale) return { stop: true, text: `#${c.n} skipped: the screen changed, so element numbers are out of date. Use the new list.` };
      item = this.view.elements[c.n - 1];
      if (!item) return { stop: true, text: `#${c.n} does not exist in the current list.` };
      point = center(item.frame);
    } else if (point && ["click", "double"].includes(c.cmd)) hit = ax.controlAt(point.x, point.y);
    const probe = item || hit;
    const front = ax.frontApp();
    try {
      this.guard.precheck(c, probe, front);
      const times = this.guard.tally(c, probe);
      if (times >= 5) throw Error("Paused · The same command keeps repeating without progress.");
      if (times >= 3)
        return { stop: true, text: `You already ran \`${show(c)}\` ${times - 1} times and the task is not progressing. Do NOT run it again. Web page content is not in the #N list: click it by pixel coordinates from the screenshot, or finish with done.` };
      const { ask, kind } = this.guard.review(c, probe);
      let before;
      if (ask) {
        before = this.screen.snapshot();
        const ok = await this.approve({ cmd: c, item: probe, kind, app: front }, signal);
        signal.throwIfAborted();
        if (!ok) throw Error("Action cancelled");
        if (front && ax.frontApp() !== front) {
          await run("/usr/bin/open", ["-a", front], { timeout: 5000 }).catch(() => {});
          await sleep(350);
        }
        if (ax.frontApp() !== front) throw Error("Paused · The target changed. Ask again.");
        await sleep(150);
        if (item && !ax.recheck(item)) throw Error("Paused · The target changed. Ask again.");
        if (hit) {
          const now = ax.controlAt(point.x, point.y);
          const same = sameControl(hit, now);
          ax.free(now);
          if (!same) throw Error("Paused · The target changed. Ask again.");
        }
        this.last = q.cursor();
        this.checkTakeover(signal);
      } else if (item && !ax.recheck(item)) {
        // Freefall re-checks the element right before acting and refuses if it changed.
        return { stop: true, text: `#${c.n} changed since it was listed. Use the new list.` };
      }
      const before2 = before?.thumb ?? (mutates(c) ? this.screen.snapshot().thumb : null);
      this.checkTakeover(signal);
      await this.perform(c, point, item);
      return await this.settle(c, before2);
    } finally {
      ax.free(hit);
    }
  }
  async perform(c, point, item) {
    this.log(`  → ${show(c)}`);
    switch (c.cmd) {
      case "wait": return sleep(c.ms);
      case "open": return void (await run("/usr/bin/open", /^(?:https?:|mailto:)/i.test(c.text) ? [c.text] : ["-a", c.text], { timeout: 10000 }));
      case "move": return this.goto(point);
      case "scroll":
        if (point) this.goto(point);
        return q.scroll(c.dy, c.dx);
      case "drag": {
        const b = this.toPoint(c.x2, c.y2);
        q.drag(point, b);
        this.last = b;
        return;
      }
      case "press":
        if (c.n) return this.pressElement(item, point);
        return q.chord(parseChord(c.text));
      case "focus": return this.clickAt(point);
      case "type":
        if (c.n) { this.clickAt(point); await sleep(120); }
        return q.type(c.text);
      case "double": return this.clickAt(point, { count: 2 });
      case "click": return this.clickAt(point, { button: c.button, count: c.count });
    }
  }
  pressElement(item, point) {
    // A native press never moves the mouse. A timed-out press is never retried by clicking.
    if (item.role === "AXButton" || item.role === "AXMenuItem") {
      if (ax.nativePress(item)) return;
      if (item.role === "AXButton") throw Error("Paused · Couldn’t confirm this button. No second click was sent.");
    }
    this.clickAt(point);
  }
  clickAt(point, opts) {
    q.click(point, opts);
    this.last = point;
  }
  // Wait for the screen to react (40 ms samples, must hold still for two).
  async settle(c, before) {
    if (!mutates(c)) return { text: "" };
    const limit = c.cmd === "open" ? cfg.settleOpenMs : cfg.settleMs;
    const started = performance.now();
    let changed = !before, latest = before, steady = 0;
    while (before && performance.now() - started < limit) {
      await sleep(cfg.settlePollMs);
      const now = this.screen.snapshot().thumb;
      if (this.screen.changed(before, now)) {
        steady = changed && latest !== before && !this.screen.changed(latest, now) ? steady + 1 : 0;
        changed = true;
        latest = now;
        if (steady >= cfg.settleSteady) break;
      }
    }
    this.guard.after(c, changed);
    if (changed) {
      this.stale = true; // #N numbers belong to the old screen
      return { text: "" };
    }
    return { stop: true, text: `No visible change after \`${show(c)}\`. Do not repeat it or assume it worked.` };
  }
}
module.exports = { Executor };
