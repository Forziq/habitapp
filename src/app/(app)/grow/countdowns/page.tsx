import { getCountdownsView } from "@/server/queries";
import { CountdownsScreen } from "./CountdownsScreen";

export default async function CountdownsPage() {
  return <CountdownsScreen {...await getCountdownsView()} />;
}
