import { redirect } from "next/navigation";

// The proxy sends signed-out users from /dashboard to /login.
export default function Home() {
  redirect("/dashboard");
}
