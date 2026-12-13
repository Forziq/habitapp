import { getIntegrationsView } from "@/server/queries";
import { IntegrationsView } from "./IntegrationsView";

export default async function IntegrationsPage() {
  return <IntegrationsView {...await getIntegrationsView()} />;
}
