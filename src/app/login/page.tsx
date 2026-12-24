import { redirect } from "next/navigation";
import { getCurrentUser } from "@/server/auth/session";
import { SignedOut } from "@/components/shell/SignedOut";
import { dublinParts } from "@/lib/day";
import { env } from "@/server/env";
import { DemoForm } from "./DemoForm";
import { LoginForm } from "./LoginForm";
import { Now } from "./Now";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  if (await getCurrentUser()) redirect("/");
  const { next: asked } = await searchParams;
  const next = typeof asked === "string" ? asked : "/";
  return (
    <SignedOut aside={<Now date={dublinParts(new Date())} />}>
      {env.demo ? <DemoForm next={next} /> : <LoginForm next={next} />}
    </SignedOut>
  );
}
