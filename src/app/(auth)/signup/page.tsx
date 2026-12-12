import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import AuthForm from "../AuthForm";

export default async function SignupPage() {
  if (await getUser()) redirect("/dashboard");
  return <AuthForm mode="signup" />;
}
