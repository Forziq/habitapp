import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { desktopInventory, inventory, showEntry, type ScreenEntry } from "./screens";

const BLOCKING_IMPACTS = ["serious", "critical"];
const MIN_TARGET = 44;

type Offender = { tag: string; name: string; width: number; height: number };

/** Interactive elements smaller than 44x44 CSS px. Runs in the page. */
function findSmallTargets(minSize: number): Offender[] {
  const selector = [
    "a[href]",
    "button",
    'input:not([type="hidden"])',
    "select",
    "textarea",
    "summary",
    '[role="button"]',
    '[role="checkbox"]',
    '[role="switch"]',
    '[role="tab"]',
    '[role="link"]',
    '[role="radio"]',
    '[role="menuitem"]',
    '[role="option"]',
    '[tabindex]:not([tabindex="-1"])',
  ].join(",");

  const openDialog = document.querySelector("dialog[open]");
  const roots = openDialog ? [openDialog] : [document.body];

  const isHidden = (el: Element) => {
    for (let node: Element | null = el; node; node = node.parentElement) {
      if (node.getAttribute("aria-hidden") === "true" || node.hasAttribute("inert")) return true;
      const style = getComputedStyle(node);
      if (style.display === "none" || style.visibility === "hidden") return true;
    }
    return false;
  };
  const isDisabled = (el: Element) =>
    (el as HTMLButtonElement).disabled === true || el.getAttribute("aria-disabled") === "true";
  const nameOf = (el: Element) =>
    (
      el.getAttribute("aria-label") ||
      (el as HTMLInputElement).labels?.[0]?.textContent ||
      el.textContent ||
      el.getAttribute("placeholder") ||
      el.getAttribute("href") ||
      ""
    )
      .trim()
      .replace(/\s+/g, " ")
      .slice(0, 50);

  const offenders: Offender[] = [];
  const seen = new Set<Element>();
  for (const root of roots) {
    for (const el of root.querySelectorAll(selector)) {
      if (seen.has(el) || isHidden(el) || isDisabled(el) || el.closest("[data-inline-link]")) continue;
      seen.add(el);
      let target: Element = el;
      let rect = el.getBoundingClientRect();
      const invisible = getComputedStyle(el).opacity === "0" || rect.width < 2 || rect.height < 2;
      if (invisible) {
        const label =
          el.closest("label") ??
          (el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null);
        if (label) {
          target = label;
          rect = label.getBoundingClientRect();
        }
      }
      if (rect.width < minSize - 0.5 || rect.height < minSize - 0.5) {
        offenders.push({
          tag: target.tagName.toLowerCase(),
          name: nameOf(el),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        });
      }
    }
  }
  return offenders;
}

async function overflow(page: Page) {
  return page.evaluate(() => ({
    innerWidth: window.innerWidth,
    html: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
  }));
}

/**
 * Waits until nothing moves: a fade still running (e.g. the compact top-bar title) would be measured at partial opacity
 * on a slow runner. Safari's engine calls a fade finished before it has drawn the end of it, and measures the last frame
 * it drew, so two more frames have to come.
 */
async function settled(page: Page) {
  await page.evaluate(async () => {
    const drawn = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const moving = () => document.getAnimations().some((animation) => animation.playState === "running" && animation.effect?.getTiming().iterations !== Infinity);
    do await drawn();
    while (moving());
    await drawn();
  });
}

function checkEntry(entry: ScreenEntry, { touch }: { touch: boolean }) {
  test(`checks ${entry.id}`, async ({ page }) => {
    await showEntry(page, entry);
    await settled(page);

    // React swaps the title out and in again when a save refreshes the page.
    await page.waitForFunction(() => document.title !== "");

    await test.step("axe", async () => {
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      const serious = results.violations.filter((v) => BLOCKING_IMPACTS.includes(v.impact ?? ""));
      const message = serious
        .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`)
        .join("\n");
      expect.soft(serious.length, `axe violations:\n${message}`).toBe(0);
    });

    await test.step("no horizontal overflow", async () => {
      const o = await overflow(page);
      expect.soft(o.html, `documentElement.scrollWidth ${o.html} > ${o.innerWidth}`).toBeLessThanOrEqual(o.innerWidth);
      expect.soft(o.body, `body.scrollWidth ${o.body} > ${o.innerWidth}`).toBeLessThanOrEqual(o.innerWidth);
    });

    if (!touch) return;
    await test.step("touch targets", async () => {
      const offenders = await page.evaluate(findSmallTargets, MIN_TARGET);
      const message = offenders
        .map((o) => `<${o.tag}> "${o.name}" ${o.width}x${o.height}`)
        .join("\n");
      expect.soft(offenders.length, `touch targets under ${MIN_TARGET}px:\n${message}`).toBe(0);
    });
  });
}

// They only look, so any machine can take any of them, in any order.
test.describe.configure({ mode: "parallel" });

test.describe("phone", () => {
  for (const entry of inventory) checkEntry(entry, { touch: true });
});

test.describe("desktop", () => {
  for (const entry of desktopInventory) checkEntry(entry, { touch: false });
});
