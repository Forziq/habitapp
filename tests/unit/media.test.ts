import { describe, expect, it } from "vitest";
import { dayCount, excerpt } from "@/lib/media";

describe("excerpt", () => {
  it("shows a short text whole and the words around a match in a long one", () => {
    expect(excerpt("Small steps", "steps")).toBe("Small steps");
    const long = `${"before ".repeat(20)}the plateau of latent potential ${"after ".repeat(30)}`;
    const cut = excerpt(long, "PLATEAU");
    expect(cut).toMatch(/^…before .*the plateau of latent potential.*…$/);
    expect(cut.length).toBeLessThan(140);
  });

  it("reads several lines as one", () => {
    expect(excerpt("one\n\ntwo", "two")).toBe("one two");
  });
});

it("counts days in words", () => {
  expect([0, 1, 12].map(dayCount)).toEqual(["0 days", "1 day", "12 days"]);
});
