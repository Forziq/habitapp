import { getNewBackgrounds } from "@/server/queries";
import { NewBackgrounds } from "./NewBackgrounds";

export default async function BackgroundsPage() {
  return <NewBackgrounds {...await getNewBackgrounds()} />;
}
