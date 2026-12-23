import { notFound } from "next/navigation";
import { getAccountView } from "@/server/queries";
import { AccountScreen } from "./AccountScreen";

export default async function AccountPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const view = /^\d+$/.test(id) ? await getAccountView(Number(id)) : null;
  if (!view) notFound();
  return <AccountScreen {...view} />;
}
