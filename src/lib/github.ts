import "server-only";
import type { RepoDigest, RepoRef, TreeEntry } from "./ai/repo";

// Reads a public GitHub repository for the copilot: its details, file tree, README and one manifest file.
// GITHUB_TOKEN is optional and only raises GitHub's limit (60 -> 5,000 requests an hour for this server).
// Private repositories are refused even when the token could read them, so nobody can map someone else's
// private code through this server.

export class RepoError extends Error {}

const MANIFESTS = ["package.json", "pyproject.toml", "requirements.txt", "go.mod", "Cargo.toml", "pom.xml", "build.gradle", "Gemfile", "composer.json"];
const MAX_TEXT = 1_000_000; // skip a README or manifest bigger than this rather than download it

async function get(url: string): Promise<Response | null> {
  const headers: Record<string, string> = { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "JellyFlow" };
  if (process.env.GITHUB_TOKEN && url.startsWith("https://api.github.com/")) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(20_000) }).catch(() => {
    throw new RepoError("GitHub did not answer. Try again in a moment.");
  });
  if (res.status === 404) return null;
  if (res.status === 429 || (res.status === 403 && res.headers.get("x-ratelimit-remaining") === "0"))
    throw new RepoError("GitHub's hourly limit for this server is used up. Try again later, or add GITHUB_TOKEN to the server.");
  if (res.status === 409) throw new RepoError("That repository is empty.");
  if (!res.ok) throw new RepoError(`GitHub answered with error ${res.status}. Try again in a moment.`);
  return res;
}

const segments = (p: string) => p.split("/").map(encodeURIComponent).join("/");

export async function fetchRepo({ owner, repo }: RepoRef): Promise<RepoDigest> {
  const api = `https://api.github.com/repos/${owner}/${repo}`;
  const meta = (await (await get(api))?.json()) as
    | { full_name: string; private: boolean; default_branch: string; description: string | null; language: string | null } | undefined;
  if (!meta) throw new RepoError(`github.com/${owner}/${repo} was not found. Only public repositories can be mapped.`);
  if (meta.private) throw new RepoError("That repository is private. Only public repositories can be mapped.");

  const branch = meta.default_branch;
  const tree = (await (await get(`${api}/git/trees/${encodeURIComponent(branch)}?recursive=1`))?.json()) as
    | { tree: { path: string; type: string }[]; truncated: boolean } | undefined;
  if (!tree?.tree?.length) throw new RepoError("That repository has no files to map.");
  const entries = tree.tree.filter((e): e is TreeEntry => e.type === "blob" || e.type === "tree").map(({ path, type }) => ({ path, type }));

  // README and manifest come from GitHub's file host, which doesn't count against the API limit.
  const top = entries.filter((e) => e.type === "blob" && !e.path.includes("/")).map((e) => e.path);
  const readmePath = top.find((p) => /^readme(\.(md|markdown|rst|txt))?$/i.test(p));
  const manifestPath = MANIFESTS.find((m) => top.includes(m));
  const text = async (path?: string) => {
    if (!path) return "";
    const res = await get(`https://raw.githubusercontent.com/${owner}/${repo}/${segments(branch)}/${segments(path)}`);
    return res && Number(res.headers.get("content-length") ?? 0) <= MAX_TEXT ? res.text() : "";
  };
  const [readme, manifest] = await Promise.all([text(readmePath), text(manifestPath)]);

  return {
    name: meta.full_name, description: meta.description ?? "", language: meta.language ?? "", readme,
    manifest: manifestPath ? { path: manifestPath, text: manifest } : null, entries, truncated: !!tree.truncated,
  };
}
