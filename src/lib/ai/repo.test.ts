// Run: node --experimental-strip-types src/lib/ai/repo.test.ts
import assert from "node:assert/strict";
import { parseFlowSpec } from "./flow.ts";
import { attachPaths, filterTree, parseRepoRef, repoMessage, type TreeEntry } from "./repo.ts";

// Links people paste, and things that aren't GitHub repositories.
const ref = { owner: "expressjs", repo: "express" };
for (const s of [
  "expressjs/express", " https://github.com/expressjs/express ", "github.com/expressjs/express.git", "http://www.github.com/expressjs/express/",
  "https://github.com/expressjs/express/tree/master/lib", "https://github.com/expressjs/express#readme", "git@github.com:expressjs/express.git",
]) assert.deepEqual(parseRepoRef(s), ref, s);
for (const s of ["express", "https://gitlab.com/a/b", "gitlab.com/a/b", "https://github.com/", "a b/c", "-bad/name", "owner/..", "../../etc/passwd"])
  assert.equal(parseRepoRef(s), null, s);

const entries: TreeEntry[] = [
  { path: "README.md", type: "blob" }, { path: "package.json", type: "blob" }, { path: "package-lock.json", type: "blob" },
  { path: "lib", type: "tree" }, { path: "lib/router", type: "tree" }, { path: "lib/router/index.js", type: "blob" },
  { path: "lib/app.js", type: "blob" }, { path: "docs/logo.png", type: "blob" }, { path: "node_modules/x/index.js", type: "blob" },
  { path: ".github/workflows/ci.yml", type: "blob" }, { path: ".vscode/settings.json", type: "blob" }, { path: "dist/app.min.js", type: "blob" },
];
const tree = filterTree(entries);
assert.deepEqual(tree.lines, [".github/workflows/ci.yml", "README.md", "lib/", "lib/app.js", "lib/router/", "lib/router/index.js", "package.json"],
  "noise is dropped, folders end in a slash, the rest reads in order");
assert.equal(filterTree(entries, 3).lines.length, 3, "the limit holds");
assert.deepEqual(filterTree(entries, 3).lines, ["README.md", "lib/", "package.json"], "shallow paths win when cut");

const message = repoMessage({
  name: "expressjs/express", description: "Web framework", language: "JavaScript", readme: "x".repeat(10_000),
  manifest: { path: "package.json", text: "{}" }, entries, truncated: false,
}, "routing");
assert.ok(message.includes("Focus: routing") && message.includes("lib/router/index.js") && message.includes("package.json:\n{}"));
assert.ok(message.length < 7000, "the README is cut short");

// Real paths stay and show under the label; invented ones go.
const reply = JSON.stringify({
  title: "Express", summary: "", nodes: [
    { id: "a", label: "Client", kind: "start" }, { id: "b", label: "Router", kind: "process", path: "lib/router/" },
    { id: "c", label: "App", kind: "process", path: "./lib/app.js" }, { id: "d", label: "Made up", kind: "end", path: "src/nope.ts" },
  ], edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }, { from: "c", to: "d" }],
});
const spec = attachPaths(parseFlowSpec(reply), reply, entries);
assert.deepEqual(spec.nodes.map((n) => n.label), ["Client", "Router\nlib/router", "App\nlib/app.js", "Made up"]);
console.log("repo: ok");
