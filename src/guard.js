"use strict";
// What the model cannot decide for itself: which commands need a person's
// approval, and whether a command that did nothing may be tried again (no).
const { isSafeChord } = require("./keys");
const { mutates } = require("./commands");

const MANDATORY = new Set(["pay", "delete", "run", "agree", "quit", "close"]);
const ALWAYS = new Set(["quit", "close"]); // asked in every mode
const RISKY = [
  [/\b(pay|buy|purchase|place order|checkout|check out|subscribe|결제|구매|주문)\b/i, "pay"],
  [/\b(delete|remove|erase|empty trash|삭제)\b/i, "delete"],
  [/\b(send|post|publish|share|submit|reply|전송|보내기)\b/i, "send"],
  [/\b(install|agree|accept|allow|grant|동의|허용)\b/i, "agree"],
  [/\b(password|passcode|credit card|비밀번호)\b/i, "credentials"],
];
const needsReview = (c) => {
  if (["click", "double"].includes(c.cmd)) return true;
  if (c.cmd === "press") return c.n ? true : !isSafeChord(c.text);
  return ["type", "drag"].includes(c.cmd);
};
function kindOf(c, item) {
  if (c.cmd === "press" && c.text) {
    if (c.text === "cmd+q") return "quit";
    if (/^cmd\+(?:shift\+)?w$/.test(c.text)) return "close";
    if (/^(?:enter|return)$/.test(c.text)) return "send";
  }
  const name = item?.label ?? item?.name ?? "";
  for (const [re, kind] of RISKY) if (re.test(name)) return kind;
  return null;
}
function asks(mode, kind) {
  if (mode === "auto") return false; // the person chose never to be asked
  if (kind && ALWAYS.has(kind)) return true;
  if (kind && MANDATORY.has(kind)) return true;
  if (mode === "never") return false;
  if (mode === "matters") return !!kind;
  return true; // "all"
}
const signature = (c, item) =>
  JSON.stringify(c.n ? [c.cmd, c.n, item?.role, item?.label] : [c.cmd, c.text, Math.round((c.x ?? 0) / 5), Math.round((c.y ?? 0) / 5), c.dx, c.dy]);

class Guard {
  constructor({ mode = "matters", hostApp = "" } = {}) {
    this.mode = mode;
    this.hostApp = hostApp; // the terminal running this program
    this.reset();
  }
  reset() { this.attempt = this.retry = null; this.unverified = false; this.counts = new Map(); }
  // How many times this same command has now been tried in this request.
  tally(c, item) {
    if (!mutates(c) || c.cmd === "scroll") return 0;
    const key = signature(c, item);
    const n = (this.counts.get(key) || 0) + 1;
    this.counts.set(key, n);
    return n;
  }
  precheck(c, item, front) {
    if (this.unverified && mutates(c)) throw Error("Paused · Waiting for a new screen.");
    if (mutates(c)) {
      this.attempt = signature(c, item);
      if (this.attempt === this.retry) throw Error("Paused · That command had no visible effect.");
    }
    if (item?.secure && c.cmd === "type") throw Error("Paused · Typing into a password field is not allowed.");
    if (this.hostApp && front === this.hostApp && ["type", "press"].includes(c.cmd) && needsReview(c))
      throw Error("Paused · The keyboard focus is on this terminal. Switch to the target app first.");
  }
  review(c, item) {
    if (!needsReview(c)) return { ask: false, kind: null };
    const kind = kindOf(c, item);
    return { ask: asks(this.mode, kind), kind };
  }
  freshScreen() { this.unverified = false; }
  after(c, changed) {
    if (!mutates(c)) return;
    this.unverified = !changed;
    this.retry = changed ? null : this.attempt;
  }
}
const sameControl = (a, b) => !!a && !!b && a.role === b.role && (a.label ?? a.name) === (b.label ?? b.name);
module.exports = { Guard, needsReview, kindOf, asks, sameControl, MANDATORY };
