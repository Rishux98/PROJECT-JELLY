// Live check of the AI copilot against the real model, through the same code the app runs: draw a flowchart,
// change it, explain it and map a public repository. Costs a fraction of a cent.
// Needs PRUNE_API_KEY (or FEATHERLESS_API_KEY) in .env.local. Run: npm run smoke:ai
import { applyEdits, describeBoard, parseEditSpec } from "../src/lib/ai/edit.ts";
import { layoutFlow, parseFlowSpec } from "../src/lib/ai/flow.ts";
import { chat } from "../src/lib/ai/llm.ts";
import { DRAW, EDIT, EXPLAIN, REPO } from "../src/lib/ai/prompts.ts";
import { attachPaths, parseRepoRef, repoMessage } from "../src/lib/ai/repo.ts";
import { fetchRepo } from "../src/lib/github.ts";

let total = 0;
async function ask(step: string, system: string, user: string) {
  const started = Date.now();
  const res = await chat([{ role: "system", content: system }, { role: "user", content: user }], { customerId: "smoke-test" });
  total += res.costUsd;
  console.log(`${step}: ${res.model} via ${res.provider}, $${res.costUsd.toFixed(5)}, ${((Date.now() - started) / 1000).toFixed(1)} s`);
  return res.text;
}

try {
  const drawn = parseFlowSpec(await ask("draw", DRAW, "Order food online: browse the menu, place the order, pay, retry if the payment fails, the restaurant confirms, delivery"));
  const board = layoutFlow(drawn, { x: 0, y: 0 }).objects;
  console.log(`  "${drawn.title}", ${drawn.nodes.length} steps. ${drawn.summary}`);

  const { graph, ids } = describeBoard(board);
  const edit = parseEditSpec(await ask("change", EDIT, `Board:\n${JSON.stringify(graph)}\n\nChange request:\nAdd an OTP check after placing the order`));
  const changed = applyEdits(board, edit, ids);
  if (!changed.upsert.length && !changed.remove.length) throw new Error("The change request changed nothing.");
  console.log(`  ${edit.ops.length} operations, ${changed.upsert.length} objects saved, ${changed.remove.length} removed. ${edit.summary}`);

  console.log(`  ${(await ask("explain", EXPLAIN, JSON.stringify(graph))).replace(/\s+/g, " ").trim()}`);

  const digest = await fetchRepo(parseRepoRef("expressjs/express")!);
  const reply = await ask("repo", REPO, repoMessage(digest, ""));
  const repo = attachPaths(parseFlowSpec(reply), reply, digest.entries);
  console.log(`  "${repo.title}", ${repo.nodes.length} parts, ${repo.nodes.filter((n) => n.label.includes("\n")).length} with a real file path. ${repo.summary}`);

  console.log(`All four work. Total $${total.toFixed(5)}.`);
} catch (e) {
  console.error(`smoke:ai failed: ${e instanceof Error ? e.message : e}`);
  process.exitCode = 1;
}
