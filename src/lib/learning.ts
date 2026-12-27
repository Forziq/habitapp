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

/** The player's address: YouTube's own without cookies. It says where it is and takes commands by message. */
export const PLAYER_ORIGIN = "https://www.youtube-nocookie.com";
export function playerUrl(videoId: string, from: number, origin: string): string {
  const query = new URLSearchParams({ enablejsapi: "1", origin, autoplay: "1", playsinline: "1", rel: "0", ...(from > 0 && { start: String(from) }) });
  return `${PLAYER_ORIGIN}/embed/${videoId}?${query}`;
}

/** Longer than any video of a playlist. */
export const MOST_SECONDS = 24 * 3600 - 1;

/** "4:07", "1:04:07". */
export function clockOf(seconds: number): string {
  const [h, m, s] = [Math.floor(seconds / 3600), Math.floor((seconds % 3600) / 60), Math.floor(seconds % 60)];
  const two = (value: number) => String(value).padStart(2, "0");
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

/** Seconds, from "4:07", "1:04:07" or "90". Null when it isn't a time. */
export function secondsOf(text: string): number | null {
  const parts = text.trim().split(":");
  if (parts.length > 3 || !parts.every((part) => /^\d{1,5}$/.test(part)) || parts.slice(1).some((part) => Number(part) > 59)) return null;
  const seconds = parts.reduce((total, part) => total * 60 + Number(part), 0);
  return seconds <= MOST_SECONDS ? seconds : null;
}

/** Where the player says it is, in whole seconds. Null: the message is about something else. */
export function playerTime(message: unknown): number | null {
  if (typeof message !== "string") return null;
  try {
    const { info } = JSON.parse(message) as { info?: { currentTime?: unknown } };
    return typeof info?.currentTime === "number" && info.currentTime >= 0 ? Math.floor(info.currentTime) : null;
  } catch {
    return null;
  }
}
