import Link from "next/link";
import { Avatar } from "@/app/Avatar";
import { Logo } from "@/app/Logo";
import { isUuid, people, type JoinTarget } from "@/lib/sharing";
import { db } from "@/lib/supabase/server";
import { cancelRequest, joinBoard, requestAccess } from "./actions";

function Screen({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-md space-y-5 rounded-2xl border border-tab-border bg-tab p-8 shadow-sm">
        <Link href="/dashboard" className="flex items-center gap-2 font-bold text-primary"><Logo size={22} />JellyFlow</Link>
        <h1 className="text-2xl font-bold">{title}</h1>
        {children}
      </div>
    </main>
  );
}

const back = <Link href="/dashboard" className="btn-outline">Back to dashboard</Link>;

export function InvalidInvite() {
  return (
    <Screen title="This invite doesn't work">
      <p className="text-neutral-600">The link or code may have been reset or turned off. Ask the board owner for a new one.</p>
      <div className="flex justify-end">{back}</div>
    </Screen>
  );
}

/** What someone who isn't on a board sees, from an invite (ref = code) or the board URL (ref = id). */
export async function JoinGate({ refId, ws, uid }: { refId: string; ws: JoinTarget; uid: string }) {
  const owner = (await people([ws.owner]))(ws.owner);
  const board = (
    <div className="flex items-center gap-3 rounded-xl bg-scaffold p-3">
      <Avatar name={owner.name} src={owner.avatar} size={40} />
      <div className="min-w-0">
        <div className="truncate font-medium">{ws.name}</div>
        <div className="truncate text-sm text-neutral-500">Owned by {owner.name}</div>
      </div>
    </div>
  );

  // A code joins straight away; a board URL never does by itself (see joinBoard).
  if (ws.link_access === "anyone" && !isUuid(refId)) {
    return (
      <Screen title="You're invited">
        {board}
        <p className="text-neutral-600">You&apos;ll join as {ws.link_role === "editor" ? "an editor: you can draw and change things" : "a viewer: you can look and follow along"}.</p>
        <form action={joinBoard.bind(null, refId)} className="flex justify-end gap-2">{back}<button className="btn-primary">Join board</button></form>
      </Screen>
    );
  }

  if (ws.link_access === "approval") {
    const { data: pending } = await db().from("join_request").select("created_at").eq("workspace_id", ws.id).eq("uid", uid).maybeSingle();
    if (pending)
      return (
        <Screen title="Request sent">
          {board}
          <p className="text-neutral-600">{owner.name} will see your request in the board&apos;s Share menu. Once it&apos;s approved, the board appears under <b>Shared with me</b> on your dashboard.</p>
          <form action={cancelRequest.bind(null, ws.id, true)} className="flex justify-end gap-2">
            <button className="btn-outline text-red-600">Withdraw request</button>
            <Link href="/dashboard" className="btn-primary">Go to dashboard</Link>
          </form>
        </Screen>
      );
    return (
      <Screen title="Ask to join">
        {board}
        <p className="text-neutral-600">This board needs the owner&apos;s approval. Send a request and {owner.name} can let you in.</p>
        <form action={requestAccess.bind(null, refId)} className="flex justify-end gap-2">{back}<button className="btn-primary">Request access</button></form>
      </Screen>
    );
  }

  return (
    <Screen title="You don't have access">
      <p className="text-neutral-600">This board is private. Ask its owner to share an invite link or code with you.</p>
      <div className="flex justify-end">{back}</div>
    </Screen>
  );
}
