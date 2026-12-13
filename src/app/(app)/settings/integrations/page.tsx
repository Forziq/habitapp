import { getIntegrationsView } from "@/server/queries";
import { IntegrationsView } from "./IntegrationsView";

export default async function IntegrationsPage() {
  const { tokens, mcpUrl } = await getIntegrationsView();
  return <IntegrationsView tokens={tokens} mcpUrl={mcpUrl} />;
}
