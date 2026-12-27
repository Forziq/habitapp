// Images: trade and money screenshots, and capture photos. Stored privately (Azure Blob in production,
// a folder next to the database elsewhere) and only ever reached through short-lived links
// that the app signs itself. Every image is resized on upload: a thumbnail and a copy no
// larger than 1600 px. The original isn't kept, and neither is its metadata (location).
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp, { type OutputInfo } from "sharp";
import { env } from "./env";
import { VARIANTS, isMediaKey, type MediaKind, type Variant } from "./media-links";
import { reportError } from "./report-error";

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
export const FULL_MAX_PX = 1600;
const THUMB_MAX_PX = 480;

type Store = {
  put(name: string, bytes: Buffer): Promise<void>;
  get(name: string): Promise<Buffer | null>;
  remove(name: string): Promise<void>;
};

function localStore(dir: string): Store {
  const file = (name: string) => path.join(dir, ...name.split("/"));
  return {
    async put(name, bytes) {
      await mkdir(path.dirname(file(name)), { recursive: true });
      await writeFile(file(name), bytes);
    },
    async get(name) {
      try {
        return await readFile(file(name));
      } catch {
        return null;
      }
    },
    async remove(name) {
      await rm(file(name), { force: true });
    },
  };
}

let cachedToken: { value: string; expires: number } | null = null;

/** A storage token from the VM's managed identity (Azure instance metadata). */
async function storageToken(): Promise<string> {
  if (cachedToken && cachedToken.expires - 300_000 > Date.now()) return cachedToken.value;
  const response = await fetch(
    "http://169.254.169.254/metadata/identity/oauth2/token?api-version=2018-02-01&resource=https://storage.azure.com/",
    { headers: { Metadata: "true" }, signal: AbortSignal.timeout(5000) },
  );
  if (!response.ok) throw new Error(`Managed identity token failed: ${response.status}`);
  const body = (await response.json()) as { access_token: string; expires_on: string };
  cachedToken = { value: body.access_token, expires: Number(body.expires_on) * 1000 };
  return cachedToken.value;
}

function azureStore(account: string, container: string): Store {
  const url = (name: string) => `https://${account}.blob.core.windows.net/${container}/${name}`;
  const headers = async (extra: Record<string, string> = {}) => ({
    Authorization: `Bearer ${await storageToken()}`,
    "x-ms-version": "2023-11-03",
    ...extra,
  });
  return {
    async put(name, bytes) {
      const response = await fetch(url(name), {
        method: "PUT",
        headers: await headers({ "x-ms-blob-type": "BlockBlob", "Content-Type": "image/webp" }),
        body: new Uint8Array(bytes),
      });
      if (!response.ok) throw new Error(`Blob upload failed: ${response.status}`);
    },
    async get(name) {
      const response = await fetch(url(name), { headers: await headers() });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`Blob read failed: ${response.status}`);
      return Buffer.from(await response.arrayBuffer());
    },
    async remove(name) {
      const response = await fetch(url(name), { method: "DELETE", headers: await headers() });
      if (!response.ok && response.status !== 404) throw new Error(`Blob delete failed: ${response.status}`);
    },
  };
}

function store(): Store {
  const account = process.env.MEDIA_ACCOUNT || process.env.BACKUP_ACCOUNT;
  if (account) return azureStore(account, process.env.MEDIA_CONTAINER || "media");
  const database = process.env.DATABASE_PATH ?? "./data/app.db";
  return localStore(process.env.MEDIA_DIR || path.join(path.dirname(database), "media"));
}

export class MediaError extends Error {}

export const DEMO_TAKES_NO_IMAGES = "The demo doesn't take pictures.";

export type StoredImage = { key: string; width: number; height: number };

/** Resizes an uploaded image and stores both copies under a new key. */
export async function storeImage(kind: MediaKind, bytes: Buffer): Promise<StoredImage> {
  if (env.demo) throw new MediaError(DEMO_TAKES_NO_IMAGES);
  if (bytes.length === 0) throw new MediaError("The file is empty.");
  if (bytes.length > MAX_UPLOAD_BYTES) throw new MediaError("That image is over 15 MB.");
  let full: { data: Buffer; info: OutputInfo };
  let thumb: Buffer;
  try {
    // rotate() applies the EXIF orientation; metadata isn't copied unless asked for.
    const image = sharp(bytes, { limitInputPixels: 100_000_000 }).rotate();
    full = await image.clone().resize(FULL_MAX_PX, FULL_MAX_PX, { fit: "inside", withoutEnlargement: true }).webp({ quality: 82 }).toBuffer({ resolveWithObject: true });
    thumb = await image.clone().resize(THUMB_MAX_PX, THUMB_MAX_PX, { fit: "inside", withoutEnlargement: true }).webp({ quality: 70 }).toBuffer();
  } catch {
    throw new MediaError("That file isn't an image the app can read.");
  }
  const key = `${kind}/${randomUUID()}`;
  const target = store();
  await target.put(`${key}/full.webp`, full.data);
  await target.put(`${key}/thumb.webp`, thumb);
  return { key, width: full.info.width, height: full.info.height };
}

export async function readImage(key: string, variant: Variant): Promise<Buffer | null> {
  if (!isMediaKey(key)) return null;
  return store().get(`${key}/${variant}.webp`);
}

/** Keeps one answer within what a model takes. */
const MAX_IMAGES = 8;

/** The full copies, eight at most. One that can't be loaded is left out. over: SVG to lay on some of them. */
export async function readImages(keys: string[], over: Map<string, string> = new Map()): Promise<Buffer[]> {
  const read = async (key: string) => {
    const [bytes, svg] = [await readImage(key, "full"), over.get(key)];
    return bytes && svg ? sharp(bytes).composite([{ input: Buffer.from(svg) }]).webp({ quality: 82 }).toBuffer() : bytes;
  };
  const loaded = await Promise.allSettled(keys.slice(0, MAX_IMAGES).map(read));
  return loaded.flatMap((result) => {
    if (result.status === "rejected") reportError("[media] image failed", result.reason);
    return result.status === "fulfilled" && result.value ? [result.value] : [];
  });
}

export async function removeImage(key: string): Promise<void> {
  if (!isMediaKey(key)) return;
  const target = store();
  await Promise.all(VARIANTS.map((variant) => target.remove(`${key}/${variant}.webp`)));
}
