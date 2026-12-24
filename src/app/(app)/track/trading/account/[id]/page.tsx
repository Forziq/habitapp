import { notFound } from "next/navigation";
import { getAccountView } from "@/server/queries";
import { AccountScreen } from "./AccountScreen";
import { SideLook } from "../../SideLook";

export default async function AccountPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const view = /^\d+$/.test(id) ? await getAccountView(Number(id)) : null;
  if (!view) notFound();
  return (
    <SideLook side="futures_forex">
      <AccountScreen {...view} />
    </SideLook>
  );
}
