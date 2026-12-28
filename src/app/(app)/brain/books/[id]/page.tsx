import type { Viewport } from "next";
import { notFound } from "next/navigation";
import { getBookView, getTitleLook } from "@/server/queries";
import { RecordLinks } from "../../RecordLinks";
import { BookScreen } from "./BookScreen";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ in?: string }> };

/** The status bar carries on the top of the page. */
export async function generateViewport({ params }: Props): Promise<Viewport> {
  const look = await getTitleLook(Number((await params).id));
  return look ? { themeColor: look.ground.colours[0] } : {};
}

export default async function BookPage({ params, searchParams }: Props) {
  const bookId = Number((await params).id);
  const view = Number.isInteger(bookId) ? await getBookView(bookId, Number((await searchParams).in) || null) : null;
  if (!view) notFound();
  return (
    <div className="flex flex-col gap-6">
      <BookScreen {...view} />
      <RecordLinks type="media" id={bookId} />
    </div>
  );
}
