// A title's pictures: fetched from where they are, kept in the app's own storage, and a cover's colours read.
import sharp from "sharp";
import { mainColours } from "@/lib/poster-colours";
import { backgroundBands, groundOf, type Ground } from "@/lib/poster-ground";
import { readImage, removeImage, storeImage } from "./media";
import { fetchCover } from "./media-lookup";
import { reportError } from "./report-error";

/** Small enough to look at every pixel, large enough that nothing that matters is lost. */
const TINY = { width: 96, height: 144 };

/** What a title's page takes from its cover: its strongest colours, and its background from top to bottom. */
export type CoverLook = { colours: string[]; ground: Ground };

export async function coverLook(picture: Buffer): Promise<CoverLook> {
  const pixels = await sharp(picture).resize(TINY.width, TINY.height, { fit: "cover" }).flatten({ background: "#ffffff" }).toColourspace("srgb").removeAlpha().raw().toBuffer();
  return { colours: mainColours(pixels), ground: groundOf(backgroundBands(pixels, TINY.width, TINY.height)) };
}

/** The same of a cover that's stored already. Null: its picture can't be read now. */
export async function storedLook(coverKey: string): Promise<CoverLook | null> {
  const picture = await readImage(coverKey, "thumb");
  return picture && coverLook(picture);
}

/** A picture's key, or null when it can't be had: a title does without. */
export async function savePicture(address: string | null | undefined): Promise<({ key: string } & CoverLook) | null> {
  if (typeof address !== "string") return null;
  const picture = await fetchCover(address);
  if (!picture) return null;
  try {
    const { key } = await storeImage("cover", picture);
    return { key, ...(await coverLook(picture)) };
  } catch (error) {
    reportError("[media] saving a cover failed", error);
    return null;
  }
}

/** A picture nothing shows any more. */
export async function dropPicture(key: string | null): Promise<void> {
  if (key) await removeImage(key).catch((error) => reportError("[media] removing a cover failed", error));
}

/** A small copy inside the page, to choose a title by: nothing is kept and the browser asks nobody. */
export async function previewPicture(address: string | null): Promise<string | null> {
  const picture = address && (await fetchCover(address));
  if (!picture) return null;
  return sharp(picture).resize(200, 300, { fit: "cover" }).webp({ quality: 70 }).toBuffer().then((bytes) => `data:image/webp;base64,${bytes.toString("base64")}`, () => null);
}
