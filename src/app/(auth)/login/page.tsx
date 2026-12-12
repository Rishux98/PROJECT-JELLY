import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import AuthForm from "../AuthForm";

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  if (await getUser()) redirect("/dashboard");
  const { error } = await searchParams;
  return <AuthForm mode="login" urlError={typeof error === "string" ? error : undefined} />;
}
