import { beforeEach, describe, expect, it } from "vitest";
import { activityTokens, listActivity, recordActivity } from "@/server/services/activity";
import { createToken, listRevokedTokens, listTokens, revokeToken } from "@/server/services/tokens";
import { freshDb } from "./helpers";

let claude: number;
let shortcuts: number;

beforeEach(() => {
  freshDb();
  for (const name of ["Claude Code", "Shortcuts", "Unused"]) createToken({ name, scope: "write" });
  const id = (name: string) => listTokens().find((token) => token.name === name)!.id;
  claude = id("Claude Code");
  shortcuts = id("Shortcuts");
  const entry = { action: "complete", entity: "task", entityId: 1 } as const;
  for (let i = 1; i <= 5; i++) {
    recordActivity({ ...entry, source: i === 2 ? "api" : "mcp", tokenId: i === 2 ? shortcuts : claude, summary: `Change ${i}` });
  }
});

const summaries = (page: ReturnType<typeof listActivity>) => page.items.map((item) => item.summary);

describe("listActivity", () => {
  it("pages through the log, newest first", () => {
    const first = listActivity({}, 3);
    expect(summaries(first)).toEqual(["Change 5", "Change 4", "Change 3"]);
    expect(first.more).toBe(true);
    const second = listActivity({ before: first.items[2].id }, 3);
    expect(summaries(second)).toEqual(["Change 2", "Change 1"]);
    expect(second.more).toBe(false);
  });

  it("filters by token and says how each change was made", () => {
    const page = listActivity({ tokenId: shortcuts });
    expect(page.items).toMatchObject([{ summary: "Change 2", tokenName: "Shortcuts", via: "REST · complete task" }]);
    expect(listActivity({ tokenId: claude }).items[0].via).toBe("MCP · complete task");
  });

  it("only offers tokens that made a change, revoked ones included", () => {
    revokeToken(claude);
    expect(activityTokens().map((token) => token.name)).toEqual(["Claude Code", "Shortcuts"]);
  });
});

it("a revoked token moves to its own list with the date", () => {
  revokeToken(shortcuts);
  expect(listTokens().map((token) => token.name)).toEqual(["Unused", "Claude Code"]);
  expect(listRevokedTokens()).toMatchObject([{ name: "Shortcuts", revokedAt: expect.any(String) }]);
});
