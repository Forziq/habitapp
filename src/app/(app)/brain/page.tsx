import { getBrainView } from "@/server/queries";
import { BrainHome } from "./BrainHome";

export default async function BrainPage() {
  return <BrainHome {...await getBrainView()} />;
}
