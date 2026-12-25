#!/usr/bin/env node
"use strict";
const readline = require("node:readline");
const cfg = require("../src/config");

async function doctor() {
  const q = require("../src/mac/quartz");
  const ok = (v) => (v ? "✓" : "✗");
  const p = q.permissions();
  console.log(`macOS only       ${ok(process.platform === "darwin")}  ${process.platform} ${process.arch}`);
  console.log(`Node >= 24       ${ok(+process.versions.node.split(".")[0] >= 24)}  ${process.version}`);
  console.log(`Accessibility    ${ok(p.accessibility)}  (Privacy & Security → Accessibility → your terminal)`);
  console.log(`Screen Recording ${ok(p.screen)}  (Privacy & Security → Screen & System Audio Recording)`);
  const d = q.display();
  console.log(`Main display     ✓  ${d.w}×${d.h} points`);
  if (p.accessibility) {
    const els = require("../src/mac/ax").listElements(d);
    console.log(`#N elements      ✓  ${els.length} listed in the front app`);
    require("../src/mac/ax").releaseList();
  }
  console.log(`Model            ${cfg.modelId} @ ${cfg.region}`);
  const pl = require("../src/planner");
  try {
    console.log(`Bedrock call     ✓  ${await pl.ping(new AbortController().signal)}`);
  } catch (e) {
    console.log(`Bedrock call     ✗  ${pl.explain(e)}`);
    process.exitCode = 1;
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (process.platform !== "darwin") { console.error("This program runs on macOS only."); process.exit(1); }
  if (args.includes("--help") || args.includes("-h")) {
    console.log(`Usage: computer-use [--ask auto|all|matters|never] [--model ID] [--doctor] ["request"]
  No request starts an interactive session. Ctrl+C stops the current task; again to quit.
  Interactive: /model ID switches the model, /model shows it.
  Instant commands (no model): scroll down, next tab, zoom in, press cmd+t, type "hi", open Safari
  Env: CU_MODEL_ID, CU_AWS_REGION, AWS_PROFILE, CU_ASK, CU_TIMING=1, CU_STRICT_POINTER=1`);
    return;
  }
  const mi = args.indexOf("--model");
  if (mi >= 0) {
    if (!args[mi + 1] || args[mi + 1].startsWith("--")) throw Error("--model needs a Bedrock model or profile ID");
    cfg.modelId = args[mi + 1];
  }
  if (args.includes("--doctor")) return doctor();
  const at = args.indexOf("--ask");
  const mode = at >= 0 ? args[at + 1] : cfg.askMode;
  if (!["auto", "all", "matters", "never"].includes(mode)) throw Error("--ask must be auto, all, matters or never");
  const once = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--ask" && args[i - 1] !== "--model").join(" ");

  const { Agent } = require("../src/agent");
  const { proposal } = require("../src/approve");
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  let controller = null;
  const approve = (p, signal) =>
    new Promise((resolve) => {
      signal.addEventListener("abort", () => resolve(false), { once: true });
      rl.question(proposal(p), { signal }, (a) => resolve(/^y(?:es)?$/i.test(a.trim())));
    });
  const agent = new Agent({ approve, mode });
  rl.on("SIGINT", () => {
    if (controller) { controller.abort(); console.log("\n■ Stop"); } else rl.close();
  });
  const handle = async (text) => {
    controller = new AbortController();
    try { console.log("\n" + (await agent.ask(text, controller.signal)) + "\n"); }
    catch (e) { console.log("\n" + e.message + "\n"); }
    finally { controller = null; }
  };
  console.log(`computer-use-freefall · ${cfg.modelId} · ask=${mode}\nType a request. /new clears memory, /model ID switches model, /quit exits.\n`);
  if (once) { await handle(once); rl.close(); return; }
  rl.setPrompt("› ");
  rl.prompt();
  for await (const line of rl) {
    const text = line.trim();
    if (text === "/quit" || text === "/exit") break;
    if (text === "/model" || text.startsWith("/model ")) {
      const id = text.slice(6).trim();
      if (id) { cfg.modelId = id; agent.forget(); } // another model cannot continue this history
      console.log(`model: ${cfg.modelId}${id ? " (memory cleared)" : ""}`);
    } else if (text === "/new") agent.forget();
    else if (text) await handle(text);
    rl.prompt();
  }
  rl.close();
}
main().catch((e) => { console.error(e.message); process.exit(1); });
