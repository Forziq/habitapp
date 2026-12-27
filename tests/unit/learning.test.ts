import { describe, expect, it } from "vitest";
import { clockOf, playerTime, playerUrl, playlistIdOf, secondsOf, videoIdOf, watchUrl } from "@/lib/learning";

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

describe("a moment of a video", () => {
  it.each([[0, "0:00"], [247, "4:07"], [3847, "1:04:07"]])("writes %d seconds as %s, and reads it back", (seconds, text) => {
    expect(clockOf(seconds)).toBe(text);
    expect(secondsOf(text)).toBe(seconds);
  });

  it("takes bare seconds, and nothing that isn't a time", () => {
    expect(secondsOf("90")).toBe(90);
    for (const text of ["", "4:75", "1:2:3:4", "four", "-3", "99999"]) expect(secondsOf(text)).toBeNull();
  });

  it("hears where the player is, and ignores the rest", () => {
    expect(playerTime('{"event":"infoDelivery","info":{"currentTime":247.8}}')).toBe(247);
    for (const message of ['{"event":"onReady"}', '{"info":null}', "not json", { info: { currentTime: 3 } }]) expect(playerTime(message)).toBeNull();
  });

  it("opens the player at a moment, without cookies", () => {
    expect(playerUrl("abcdefghijk", 90, "http://localhost:3000")).toMatch(/^https:\/\/www\.youtube-nocookie\.com\/embed\/abcdefghijk\?.*start=90/);
    expect(playerUrl("abcdefghijk", 0, "http://localhost:3000")).not.toContain("start");
  });
});
