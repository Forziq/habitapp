import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ALL_PARTS, isApp, SMALL, whyBig, whyRun } from "../../scripts/ci-scope";

const changed = (...paths: (string | [string, number])[]) => paths.map((one) => (typeof one === "string" ? { path: one, lines: 5 } : { path: one[0], lines: one[1] }));
const SCREEN = "src/app/(app)/track/money/MoneyScreen.tsx";

describe("what a push goes through on GitHub", () => {
  it("skips the browser tests for a small change, until small ones add up", () => {
    expect(whyBig(changed([SCREEN, SMALL]))).toBeNull();
    expect(whyBig(changed([SCREEN, SMALL], ["src/lib/money.ts", 1]))).toBe("101 lines of the app changed");
    expect(whyBig(changed(["tests/unit/money.test.ts", 900], ["README.md", 400]))).toBeNull();
  });

  it("never calls it small when one line can reach everything", () => {
    for (const path of ["package-lock.json", "drizzle/0069_splits.sql", "src/db/schema.ts", "src/server/auth/session.ts", "src/components/Button.tsx", "src/app/layout.tsx", "src/app/(app)/layout.tsx", "src/app/lifeos.css", ".github/workflows/test.yml", "deploy/docker-compose.yml"]) expect(whyBig(changed([path, 1])), path).toContain(path);
  });

  it("runs a suite whose own tests changed, and only that one", () => {
    const e2e = changed("tests/e2e/money.spec.ts");
    expect([whyRun("e2e", e2e), whyRun("ui", e2e), whyRun("lighthouse", e2e)]).toEqual(["tests/e2e/money.spec.ts is part of it", null, null]);
    expect(whyRun("ui", changed("scripts/seed-demo.ts"))).toContain("seed-demo");
  });

  it("runs everything when it doesn't know what changed", () => {
    expect(whyRun("ui", null)).toBe("nothing to compare with");
  });

  it("deploys for anything it doesn't know to be outside the app", () => {
    expect(changed("tests/ui/checks.spec.ts", "README.md", "docs/screenshots/money.webp", ".github/dependabot.yml", "scripts/ci-scope.ts").some(isApp)).toBe(false);
    for (const path of [SCREEN, "tests/fixtures/demo.json", "tests/fake-solana.ts", "integrations/page-kit/kit.js", "public/icon.png", "a-new-file.ts"]) expect(isApp({ path, lines: 1 }), path).toBe(true);
  });

  it("knows the same parts as the workflow", () => {
    const listed = /'(\["e2e".*?\])'/.exec(readFileSync(".github/workflows/test.yml", "utf8"));
    expect(JSON.parse(listed![1])).toEqual(ALL_PARTS);
  });
});
