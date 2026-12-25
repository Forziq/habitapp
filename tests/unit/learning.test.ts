import { describe, expect, it } from "vitest";
import { playlistIdOf, videoIdOf, watchUrl } from "@/lib/learning";

describe("YouTube's links", () => {
  it.each([
    ["https://www.youtube.com/playlist?list=PLabc_123-def456", "PLabc_123-def456"],
    ["youtube.com/watch?v=abcdefghijk&list=PLabc_123-def456&index=4", "PLabc_123-def456"],
    ["https://youtu.be/abcdefghijk?list=PLabc_123-def456", "PLabc_123-def456"],
    [" PLabc_123-def456 ", "PLabc_123-def456"],
    ["https://www.youtube.com/watch?v=abcdefghijk", null],
    ["https://youtube.com.example.com/playlist?list=PLabc_123-def456", null],
    ["", null],
  ])("finds the playlist in %s", (text, id) => expect(playlistIdOf(text)).toBe(id));

  it.each([
    ["https://www.youtube.com/watch?v=abcdefghijk&t=30", "abcdefghijk"],
    ["https://youtu.be/abcdefghijk", "abcdefghijk"],
    ["https://m.youtube.com/shorts/abcdefghijk", "abcdefghijk"],
    ["abcdefghijk", "abcdefghijk"],
    ["https://example.com/watch?v=abcdefghijk", null],
  ])("finds the video in %s", (text, id) => expect(videoIdOf(text)).toBe(id));

  it("opens a video inside its playlist", () => {
    expect(watchUrl("abcdefghijk", "PLabc")).toBe("https://www.youtube.com/watch?v=abcdefghijk&list=PLabc");
  });
});
