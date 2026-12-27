import { existsSync } from "node:fs";
import { expect, it } from "vitest";
import { IPHONE_SHORTCUTS, shortcutPath } from "@/lib/iphone-shortcuts";

it("offers only shortcuts that have a file", () => {
  for (const { file } of IPHONE_SHORTCUTS) expect(existsSync(`public${shortcutPath(file)}`), file).toBe(true);
});
