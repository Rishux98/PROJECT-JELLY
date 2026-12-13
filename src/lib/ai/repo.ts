// A GitHub repository as the model reads it, and the model's answer checked against the real repository.
// Pure (no network) so it runs in the node self-check; src/lib/github.ts does the fetching.
import { clip, extractJson, type FlowSpec } from "./flow.ts";

export type RepoRef = { owner: string; repo: string };
export type TreeEntry = { path: string; type: "blob" | "tree" };
export type RepoDigest = {
  name: string; // owner/repo
  description: string;
  language: string;
  readme: string;
  manifest: { path: string; text: string } | null; // package.json, pyproject.toml, go.mod, ...
  entries: TreeEntry[];
  truncated: boolean; // GitHub cut the file listing short (very large repositories)
};

const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/, NAME = /^[A-Za-z0-9._-]{1,100}$/;

// "owner/name", or any github.com link into the repository (a branch, folder or file link works too).
export function parseRepoRef(input: string): RepoRef | null {
  const s = input.trim().replace(/^git@github\.com:/i, "").replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, "");
  const [owner = "", name = ""] = s.split(/[/?#]/);
  const repo = name.replace(/\.git$/i, "");
  return OWNER.test(owner) && NAME.test(repo) && repo !== "." && repo !== ".." ? { owner, repo } : null;
}

// Folders and files that say nothing about how the code works.
const SKIP_DIR = /(^|\/)(node_modules|vendor|dist|build|out|target|coverage|__pycache__|__snapshots__|fixtures|venv)(\/|$)/;
const SKIP_FILE = /\.(png|jpe?g|gif|webp|ico|svg|bmp|tiff?|mp[34]|wav|ogg|webm|mov|pdf|zip|tar|gz|tgz|rar|7z|jar|woff2?|ttf|otf|eot|lock|map|pyc|class|so|dll|exe|db|sqlite)$|\.min\.(js|css)$|(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|go\.sum)$/i;

// The paths worth showing, shallow ones first (they say the most about the layout), at most `limit`.
export function filterTree(entries: TreeEntry[], limit = 400): { lines: string[]; total: number } {
  const keep = entries.filter((e) =>
    !e.path.split("/").some((part) => part.startsWith(".") && part !== ".github") &&
    !SKIP_DIR.test(e.path) && (e.type === "tree" || !SKIP_FILE.test(e.path)));
  const depth = (p: string) => p.split("/").length;
  const byPath = (a: TreeEntry, b: TreeEntry) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0); // same order on every machine
  const shown = [...keep].sort((a, b) => depth(a.path) - depth(b.path) || byPath(a, b)).slice(0, limit).sort(byPath);
  return { lines: shown.map((e) => (e.type === "tree" ? `${e.path}/` : e.path)), total: keep.length };
}

const README_CHARS = 6000, MANIFEST_CHARS = 2500;

// The user message for the REPO prompt.
export function repoMessage(d: RepoDigest, focus: string): string {
  const tree = filterTree(d.entries);
  return [
    `Repository: ${d.name}${d.description ? `\nDescription: ${d.description}` : ""}${d.language ? `\nMain language: ${d.language}` : ""}`,
    focus && `Focus: ${focus}`,
    d.readme && `README (start):\n${d.readme.slice(0, README_CHARS)}`,
    d.manifest && `${d.manifest.path}:\n${d.manifest.text.slice(0, MANIFEST_CHARS)}`,
    `File tree (${tree.lines.length} of ${tree.total} paths${d.truncated ? "; GitHub cut the listing short" : ""}):\n${tree.lines.join("\n")}`,
  ].filter(Boolean).join("\n\n");
}

// A node keeps its path only if the repository really has it; the path then shows under the label.
export function attachPaths(spec: FlowSpec, reply: string, entries: TreeEntry[]): FlowSpec {
  const known = new Set(entries.map((e) => e.path));
  const raw = extractJson(reply) as { nodes?: unknown };
  const paths = new Map<string, string>();
  for (const n of (Array.isArray(raw?.nodes) ? raw.nodes : []) as Record<string, unknown>[]) {
    const id = clip(n?.id, 40), path = clip(n?.path, 160).replace(/^\.?\/+/, "").replace(/\/+$/, "");
    if (id && known.has(path)) paths.set(id, path);
  }
  return { ...spec, nodes: spec.nodes.map((n) => (paths.has(n.id) ? { ...n, label: `${n.label}\n${paths.get(n.id)}` } : n)) };
}
