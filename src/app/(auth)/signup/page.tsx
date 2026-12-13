import { redirect } from "next/navigation";
import { getUser, safeNext } from "@/lib/auth";
import AuthForm from "../AuthForm";

export default async function SignupPage({ searchParams }: PageProps<"/signup">) {
  const { next } = await searchParams;
  if (await getUser()) redirect(safeNext(next));
  return <AuthForm mode="signup" next={safeNext(next)} />;
}
