import { getSubscriptionsView } from "@/server/queries";
import { SubscriptionsScreen } from "./SubscriptionsScreen";

export default async function SubscriptionsPage() {
  return <SubscriptionsScreen {...await getSubscriptionsView()} />;
}
