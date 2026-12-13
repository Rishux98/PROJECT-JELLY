import { redirect } from "next/navigation";
import { getUser, safeNext } from "@/lib/auth";
import AuthForm from "../AuthForm";

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { error, next } = await searchParams;
  if (await getUser()) redirect(safeNext(next));
  return <AuthForm mode="login" urlError={typeof error === "string" ? error : undefined} next={safeNext(next)} />;
}
