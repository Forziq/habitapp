import { getAiView } from "@/server/queries";
import { AiView } from "./AiView";

export default async function AiPage() {
  const { status, queue, resets } = await getAiView();
  return <AiView status={status} queued={queue.total} resets={resets} />;
}
