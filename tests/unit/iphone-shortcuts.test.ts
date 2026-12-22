import { existsSync } from "node:fs";
import { expect, it } from "vitest";
import { importLink, IPHONE_SHORTCUTS, shortcutPath } from "@/lib/iphone-shortcuts";

it("offers only shortcuts that have a file", () => {
  for (const { file } of IPHONE_SHORTCUTS) expect(existsSync(`public${shortcutPath(file)}`), file).toBe(true);
});

it("opens the Shortcuts app with the file's address and its name", () => {
  const link = new URL(importLink("https://example.com", { file: "whats-left", name: "What’s left" }));
  expect(link.protocol + link.host).toBe("shortcuts:import-shortcut");
  expect(link.searchParams.get("url")).toBe("https://example.com/shortcuts/whats-left.shortcut");
  expect(link.searchParams.get("name")).toBe("What’s left");
});
