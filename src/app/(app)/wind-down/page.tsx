import { getWindDownView } from "@/server/queries";
import { WindDown } from "./WindDown";

export default async function WindDownPage() {
  return <WindDown {...(await getWindDownView())} />;
}
