export type UploadResult = { ok: true; key: string; width: number; height: number; thumb: string } | { ok: false; error: string };

/** Sends one image to a signed upload link. */
export async function uploadImage(url: string, file: File): Promise<UploadResult> {
  try {
    const response = await fetch(url, { method: "POST", body: file, headers: { "Content-Type": file.type || "application/octet-stream" } });
    const body = (await response.json()) as { key: string; width: number; height: number; thumb: string; error?: string };
    return response.ok ? { ok: true, key: body.key, width: body.width, height: body.height, thumb: body.thumb } : { ok: false, error: body.error ?? "Couldn't upload the image." };
  } catch {
    return { ok: false, error: "Couldn't upload the image. Check your connection." };
  }
}
