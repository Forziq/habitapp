import { notFound } from "next/navigation";
import { getParcelView } from "@/server/queries";
import { ParcelScreen } from "./ParcelScreen";

export default async function ParcelPage({ params }: { params: Promise<{ id: string }> }) {
  const view = await getParcelView(Number((await params).id));
  if (!view) notFound();
  return <ParcelScreen key={view.parcel.id} {...view} />;
}
