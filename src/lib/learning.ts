// The YouTube playlist Egor is learning from: reading its link, and where he is in it.

/** A playlist's id, from its link, the link of a video inside it, or the id itself. Null when there's none in it. */
export function playlistIdOf(text: string): string | null {
  const typed = text.trim();
  const id = youtubeUrl(typed)?.searchParams.get("list") ?? typed;
  return /^[\w-]{12,64}$/.test(id) ? id : null;
}

/** A video's id, from any of YouTube's links or the id itself. */
export function videoIdOf(text: string): string | null {
  const typed = text.trim();
  const url = youtubeUrl(typed);
  const id = url ? (url.searchParams.get("v") ?? url.pathname.split("/").filter(Boolean).at(-1) ?? "") : typed;
  return /^[\w-]{11}$/.test(id) ? id : null;
}

function youtubeUrl(text: string): URL | null {
  const address = /^https?:\/\//i.test(text) ? text : `https://${text}`;
  if (!URL.canParse(address)) return null;
  const url = new URL(address);
  return /^((www|m|music)\.)?youtube\.com$|^youtu\.be$/.test(url.hostname) ? url : null;
}

/** Opens the video with the playlist beside it, so YouTube carries on in order. */
export const watchUrl = (videoId: string, playlistId: string): string => `https://www.youtube.com/watch?${new URLSearchParams({ v: videoId, list: playlistId })}`;
