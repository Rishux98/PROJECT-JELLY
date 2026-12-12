import AuthForm from "../AuthForm";

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { error } = await searchParams;
  return <AuthForm mode="login" urlError={typeof error === "string" ? error : undefined} />;
}
