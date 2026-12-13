import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { findJoinTarget, normalizeCode, roleOf } from "@/lib/sharing";
import { InvalidInvite, JoinGate } from "../JoinGate";

// Invite links: /join/8K2Q-M7XA. Signed-out visitors are sent to log in and come back here.
export default async function JoinPage({ params }: PageProps<"/join/[code]">) {
  const { code } = await params;
  const { uid } = await requireUser();
  const ws = await findJoinTarget(code, { allowId: false });
  if (!ws || ws.link_access === "restricted") return <InvalidInvite />;
  if (roleOf(ws, uid)) redirect(`/workspace/${ws.id}`);
  return <JoinGate refId={normalizeCode(code)!} ws={ws} uid={uid} />;
}
