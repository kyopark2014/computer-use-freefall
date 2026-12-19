"use strict";
// One place for every tunable. Environment variables override the defaults.
const env = process.env;
module.exports = {
  // Same model as computer-use-opensky: GPT-6.1 Terra via the US inference profile.
  modelId: env.CU_MODEL_ID || "us.openai.gpt-6.1-terra",
  region: env.CU_AWS_REGION || env.AWS_REGION || env.AWS_DEFAULT_REGION || "us-west-2",
  strictPointer: env.CU_STRICT_POINTER === "1",
  timing: env.CU_TIMING === "1",
  maxTurns: 15, // model round trips per request
  maxLines: 12, // commands run from one model reply; the rest is dropped
  maxTokens: 800,
  requestTimeoutMs: 90_000,
  shotWidth: 1280,
  // auto (default): never ask. Every command is still validated and checked.
  // all: ask for every click, text and unsafe key.
  // matters: ask when something is paid, sent, deleted, run or agreed to.
  // never: ask only for the mandatory kinds. Quit and close are always asked.
  askMode: env.CU_ASK || "auto",
};
