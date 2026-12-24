import { notFound } from "next/navigation";
import { getWrappedView } from "@/server/queries";
import { WrappedPage } from "./WrappedPage";

/** The latest year there is. */
export default async function LatestWrappedRoute() {
  const found = await getWrappedView();
  if (!found) notFound();
  return <WrappedPage found={found} />;
}
