import { getBooksView } from "@/server/queries";
import { BooksScreen } from "./BooksScreen";

export default async function BrainPage() {
  return <BooksScreen {...await getBooksView()} />;
}
