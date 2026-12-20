import { getInboxView } from "@/server/queries";
import { InboxView } from "./InboxView";

export default async function InboxPage() {
  return <InboxView {...await getInboxView()} />;
}
