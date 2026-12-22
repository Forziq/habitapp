import { redirect } from "next/navigation";
import { getCurrentUser } from "@/server/auth/session";
import { SignedOut } from "@/components/shell/SignedOut";
import { dublinParts } from "@/lib/day";
import { LoginForm } from "./LoginForm";
import { Now } from "./Now";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  if (await getCurrentUser()) redirect("/");
  const { next } = await searchParams;
  return (
    <SignedOut aside={<Now date={dublinParts(new Date())} />}>
      <LoginForm next={typeof next === "string" ? next : "/"} />
    </SignedOut>
  );
}
