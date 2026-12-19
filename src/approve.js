"use strict";
// Only a typed "y" counts; a model reply or a timer can never approve.
const { show } = require("./commands");
function proposal({ cmd, item, kind, app }) {
  const lines = ["", "┌─ Approval needed" + (kind ? `  [${kind}]` : ""), `│ ${show(cmd)}`];
  if (item) lines.push(`│ control: ${String(item.role).replace(/^AX/, "")} “${item.label ?? item.name ?? "unnamed"}”`);
  if (app) lines.push(`│ app: ${app}`);
  lines.push("└─ Allow? [y/N] ");
  return lines.join("\n");
}
module.exports = { proposal };
