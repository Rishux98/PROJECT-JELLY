import "server-only";
import { randomInt } from "node:crypto";
import type { LinkAccess, Role, WorkspaceRow } from "./canvas";
import { adminAuth } from "./firebase/admin";
import { db } from "./supabase/server";

// Join codes: 8 characters without look-alikes (0/O, 1/I/L), shown as XXXX-XXXX so they can
// be read out loud. 30^8 ≈ 6.5e11 codes, and the owner can reset one that leaked.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE = new RegExp(`^[${ALPHABET}]{8}$`);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (s: string) => UUID.test(s);
export const formatCode = (code: string) => `${code.slice(0, 4)}-${code.slice(4)}`;
/** "8k2q-m7xa" / "8K2QM7XA" -> "8K2QM7XA", or null when it can't be a code. */
export function normalizeCode(input: string) {
  const code = decodeURIComponent(input).toUpperCase().replace(/[^A-Z0-9]/g, "");
  return CODE.test(code) ? code : null;
}
const newCode = () => Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");

/** Gives the board a fresh code (reset), or one only if it has none yet. Retries the rare clash. */
export async function writeShareCode(workspaceId: string, onlyIfMissing: boolean) {
  for (let i = 0; i < 5; i++) {
    let q = db().from("workspace").update({ share_code: newCode() }).eq("id", workspaceId);
    if (onlyIfMissing) q = q.is("share_code", null);
    const { data, error } = await q.select("share_code");
    if (error?.code === "23505") continue; // unique violation: another board has this code
    if (error) throw new Error(error.message);
    if (data?.length) return data[0].share_code as string;
    // Nothing updated: another request assigned a code first. Use that one.
    const { data: ws } = await db().from("workspace").select("share_code").eq("id", workspaceId).maybeSingle();
    return (ws?.share_code as string | null) ?? null;
  }
  throw new Error("Could not create a join code. Please try again.");
}

export type JoinTarget = Pick<WorkspaceRow, "id" | "owner" | "name" | "editorId" | "viewerId"> & { link_access: LinkAccess; link_role: Role };
const TARGET = 'id, owner, name, "editorId", "viewerId", link_access, link_role';

/** A board by join code, or (only where it's allowed) by id from a board URL. */
export async function findJoinTarget(ref: string, { allowId }: { allowId: boolean }) {
  const code = normalizeCode(ref);
  const query = code ? db().from("workspace").select(TARGET).eq("share_code", code)
    : allowId && isUuid(ref) ? db().from("workspace").select(TARGET).eq("id", ref)
    : null;
  if (!query) return null;
  const { data } = await query.maybeSingle();
  return data as JoinTarget | null;
}

export function roleOf(ws: Pick<WorkspaceRow, "owner" | "editorId" | "viewerId">, uid: string): "owner" | Role | null {
  if (ws.owner === uid) return "owner";
  if (ws.editorId.includes(uid)) return "editor";
  if (ws.viewerId.includes(uid)) return "viewer";
  return null;
}

/** Add, move, or (role null) remove a member atomically (see set_workspace_member in schema.sql). */
export async function setMember(workspaceId: string, uid: string, role: Role | null) {
  const { error } = await db().rpc("set_workspace_member", { p_id: workspaceId, p_uid: uid, p_role: role });
  if (error) throw new Error(error.message.includes("set_workspace_member") ? "Sharing isn't set up in the database yet: run supabase/schema.sql." : error.message);
}

export type Person = { uid: string; name: string; email: string; avatar: string };

/** Display names and pictures from Firebase, for any number of uids (100 per lookup). */
export async function people(uids: string[]) {
  const unique = [...new Set(uids)];
  const found = new Map<string, Person>();
  for (let i = 0; i < unique.length; i += 100) {
    const { users } = await adminAuth().getUsers(unique.slice(i, i + 100).map((uid) => ({ uid })));
    for (const u of users) {
      const email = u.email ?? "";
      found.set(u.uid, { uid: u.uid, email, name: u.displayName || email.split("@")[0] || "Unnamed", avatar: u.photoURL ?? "" });
    }
  }
  return (uid: string): Person => found.get(uid) ?? { uid, name: "Deleted user", email: "", avatar: "" };
}
