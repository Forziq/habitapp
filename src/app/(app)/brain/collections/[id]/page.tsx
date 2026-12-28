import { notFound } from "next/navigation";
import { getCollectionView } from "@/server/queries";
import { CollectionScreen } from "./CollectionScreen";

export default async function CollectionPage({ params }: { params: Promise<{ id: string }> }) {
  const view = await getCollectionView(Number((await params).id));
  if (!view) notFound();
  return <CollectionScreen {...view} />;
}
