"use strict";
// The loop: screenshot + #N list -> stream command lines -> run each line as
// soon as it is complete -> screenshot ... until done.
const cfg = require("./config");
const planner = require("./planner");
const { parse, mutates } = require("./commands");
const { instant } = require("./instant");
const { Guard } = require("./guard");
const { Executor } = require("./executor");
const screen = require("./mac/screen");
const ax = require("./mac/ax");
const q = require("./mac/quartz");

const FATAL = /^(Paused|Action cancelled|Cancelled|Stopped)/;

class Agent {
  constructor({ approve, log = console.log, mode = cfg.askMode } = {}) {
    this.log = log;
    this.history = [];
    this.guard = new Guard({ mode, hostApp: ax.frontApp() });
    const snap = { snapshot: () => screen.capture(cfg.shotWidth, { thumbOnly: true }), changed: (a, b) => screen.difference(a, b) > screen.CHANGED };
    this.executor = new Executor({ guard: this.guard, approve, log, screen: snap });
  }
  // Screenshot + element list, remembered for coordinate mapping.
  observe() {
    const display = q.display();
    const app = ax.frontApp();
    const pid = ax.frontPid();
    // Only the front app's window is sent, unless that is this terminal (the
    // first look should show everything) or the window frame is unknown.
    const region = cfg.windowOnly && app && app !== this.guard.hostApp ? screen.regionOf(ax.frontWindowFrame(pid), display) : null;
    const area = region || display;
    const shot = screen.capture(cfg.shotWidth, { region, display });
    const elements = ax.listElements(display, pid);
    this.executor.setView({ display, area, shot: { w: shot.w, h: shot.h }, elements });
    const list = elements.length
      ? elements.map((e) => `#${e.n} ${e.role.replace(/^AX/, "")}${e.label ? ` "${e.label.slice(0, 50)}"` : ""}${e.secure ? " (password)" : ""} @${Math.round(((e.frame.x + e.frame.w / 2 - area.x) / area.w) * shot.w)},${Math.round(((e.frame.y + e.frame.h / 2 - area.y) / area.h) * shot.h)}`).join("\n")
      : "(no accessibility elements listed; use pixel coordinates)";
    const web = /\b(chrome|edge|brave|arc|vivaldi|opera)\b/i.test(app)
      ? "\nNOTE: this browser does NOT expose web page content in the list. #N are only tabs and toolbar. Click anything inside the page by pixel coordinates from the screenshot."
      : "";
    const scope = region ? "the front window only" : "the main display";
    return { shot, text: `Screenshot ${shot.w}x${shot.h}px (${scope}). Front app: ${app || "unknown"}.${web}\nElements:\n${list}` };
  }
  async runLines(lines, signal) {
    const notes = [];
    let ran = 0, done = null;
    for (const c of lines) {
      if (c.cmd === "done") { done = c.text || "Done."; break; }
      const ts = performance.now();
      const r = await this.executor.runCommand(c, signal);
      if (cfg.timing && mutates(c)) this.log(`      · ${c.cmd} ${Math.round(performance.now() - ts)}ms`);
      ran++;
      if (r.text) notes.push(r.text);
      if (r.stop) break;
    }
    return { notes, done, ran };
  }
  async ask(text, signal) {
    this.guard.reset();
    const messages = (this.history = this.history.slice(-12));
    // Instant commands skip the model entirely.
    const fast = instant(text);
    if (fast) {
      this.observe();
      const { notes, done } = await this.runLines(fast.map(parse), signal);
      return done || notes.join(" ") || "Done.";
    }
    const start = messages.length;
    let obs = this.observe();
    messages.push({ role: "user", content: [{ text: `${text}\n\n${obs.text}` }, planner.image(obs.shot.image)] });
    try {
      for (let turn = 0; turn < cfg.maxTurns; turn++) {
        signal.throwIfAborted();
        this.log("  … thinking");
        const raw = [];
        const notes = [];
        let done = null, ran = 0, bad = 0, stopped = false;
        const t0 = performance.now();
        const lines = planner.lines(messages, signal);
        try {
          for await (const line of lines) {
            if (signal.aborted) throw Error("Stopped");
            raw.push(line);
            let c;
            try { c = parse(line); } catch (e) { notes.push(`Rejected \`${line.trim().slice(0, 80)}\`: ${e.message}`); bad++; continue; }
            if (!c) continue;
            if (ran + 1 > cfg.maxLines) break;
            if (c.cmd === "done") { done = c.text || "Done."; break; }
            const r = await this.executor.runCommand(c, signal);
            ran++;
            if (r.text) notes.push(r.text);
            if (r.stop) { stopped = true; break; }
          }
        } catch (e) {
          if (signal.aborted) throw Error("Stopped");
          if (FATAL.test(e.message)) throw e;
          throw Error(planner.explain(e));
        } finally {
          await lines.return?.(); // cancel the rest of the stream
        }
        if (cfg.timing) this.log(`    ⏱ turn ${Math.round(performance.now() - t0)}ms (${ran} commands)`);
        messages.push({ role: "assistant", content: [{ text: raw.join("\n").trim() || "done \"\"" }] });
        if (done !== null) return done;
        if (!ran && !bad) throw Error("No commands from this model.");
        this.guard.freshScreen();
        obs = this.observe();
        const report = notes.length ? `Results:\n${notes.join("\n")}` : "All commands ran.";
        messages.push({ role: "user", content: [{ text: `${report}${stopped ? "\n(Remaining commands were skipped.)" : ""}\n\n${obs.text}` }, planner.image(obs.shot.image)] });
      }
      throw Error(`Paused after ${cfg.maxTurns} turns.`);
    } catch (e) {
      messages.length = start; // a failed request leaves no half-finished turn behind
      throw e;
    }
  }
  forget() { this.history = []; }
}
module.exports = { Agent };
