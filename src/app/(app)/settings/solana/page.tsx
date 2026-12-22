import { getSolanaView } from "@/server/queries";
import { SolanaView } from "./SolanaView";

export default async function SolanaPage() {
  return <SolanaView {...await getSolanaView()} />;
}
