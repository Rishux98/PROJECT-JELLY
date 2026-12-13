import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import ResetForm from "./ResetForm";

export const metadata = { title: "Reset password · JellyFlow" };

export default async function ForgotPasswordPage({ searchParams }: PageProps<"/forgot-password">) {
  if (await getUser()) redirect("/dashboard");
  const { email } = await searchParams;
  return <ResetForm initialEmail={typeof email === "string" ? email.slice(0, 254) : ""} />;
}
