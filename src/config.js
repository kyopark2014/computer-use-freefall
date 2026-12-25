"use strict";
// One place for every tunable. Environment variables override the defaults.
const env = process.env;
module.exports = {
  // GPT-6.1 Terra via the US inference profile. Switch with --model, /model or CU_MODEL_ID,
  // e.g. us.anthropic.claude-sonnet-5-6 or us.anthropic.claude-haiku-5-5.
  modelId: env.CU_MODEL_ID || "us.openai.gpt-6.1-terra",
  region: env.CU_AWS_REGION || env.AWS_REGION || env.AWS_DEFAULT_REGION || "us-west-2",
  strictPointer: env.CU_STRICT_POINTER === "1",
  timing: env.CU_TIMING === "1",
  maxTurns: Number(env.CU_MAX_TURNS) || 100, // model round trips per request
  maxLines: 12, // commands run from one model reply; the rest is dropped
  maxTokens: 800,
  requestTimeoutMs: 90_000,
  shotWidth: Number(env.CU_SHOT_WIDTH) || 1280, // long side of the picture sent to the model
  // Send only the front app's window (not the whole display). The terminal that
  // runs this program is never cropped, so the first look still shows every app.
  windowOnly: env.CU_FULL_SCREEN !== "1",
  // How long to wait for the screen to react to a command (ms).
  settleMs: 400, // ordinary commands
  settleOpenMs: 1200, // open "App" / open "https://…"
  settlePollMs: 30,
  settleSteady: 1, // identical samples in a row that count as "finished moving"
  // auto (default): never ask. Every command is still validated and checked.
  // all: ask for every click, text and unsafe key.
  // matters: ask when something is paid, sent, deleted, run or agreed to.
  // never: ask only for the mandatory kinds. Quit and close are always asked.
  askMode: env.CU_ASK || "auto",
};
