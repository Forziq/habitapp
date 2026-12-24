import { notFound } from "next/navigation";
import { getWrappedView } from "@/server/queries";
import { WrappedPage } from "../WrappedPage";

export default async function WrappedRoute({ params }: { params: Promise<{ period: string }> }) {
  const found = await getWrappedView((await params).period);
  if (!found) notFound();
  return <WrappedPage found={found} />;
}
