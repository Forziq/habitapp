// Pages of Media that Claude designs: the design in use, the earlier ones, what Egor wished for and his taste. A design
// is only data here. What it needs to work is in lib/page-design-check.ts, and where it runs in api/media-page.
import { and, asc, desc, eq, inArray, isNull, lt, notInArray } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { aiJobs, mediaCollections, mediaItems, mediaPages, mediaPageTaste, mediaPageVersions, type MediaPage } from "@/db/schema";
import { OPEN_STATUSES } from "@/lib/ai-queue";
import { collectionHref, MEDIA_TABS, TAB_NAMES, tabOf, type MediaTab } from "@/lib/media";
import { DESIGN_STANDARD, LINE_MAX, NEEDS, rightLooks, TASTE_LINES, TASTE_MAX, VERSIONS_KEPT, WISH_MAX, type Art, type DesignCheck, type DesignTarget, type Looks, type PageKind } from "@/lib/page-design";
import { designFaults } from "@/lib/page-design-check";
import { DESIGN_GUIDE } from "@/lib/page-design-guide";
import { env } from "@/server/env";
import { imageUrl } from "@/server/media-links";
import { queueJobRow, stoppedJobs, targetsWithOpenJob } from "./ai-queue-rows";
import { getCollection, listCollections } from "./collections";
import { conflict, invalid, notFound, parseInput, ServiceError } from "./errors";
import { listMedia, oneLine } from "./media-items";
import { id } from "./validation";

const TABLE = "media_pages";

// Which page ---------------------------------------------------------------------------------------

export const designTarget = z.strictObject({
  collectionId: id.optional().describe("A collection or theme: see list_collections."),
  tab: z.enum(MEDIA_TABS).optional().describe("Or one of Media's tabs."),
});

/** The one of the two that was given. */
export function toTarget({ collectionId, tab }: { collectionId?: number; tab?: MediaTab }): DesignTarget {
  if ((collectionId === undefined) === (tab === undefined)) throw invalid("Say which page: a collectionId or a tab.");
  return collectionId !== undefined ? { collectionId } : { tab: tab! };
}

type About = { kind: PageKind; name: string; line: string; href: string };
function aboutPage(target: DesignTarget): About {
  if ("tab" in target) return { kind: target.tab, name: TAB_NAMES[target.tab], line: "", href: `/brain/media?kind=${target.tab}` };
  const { style, name, line } = getCollection(target.collectionId);
  return { kind: style, name, line, href: collectionHref(target.collectionId) };
}

const where = (target: DesignTarget) => ("tab" in target ? eq(mediaPages.tab, target.tab) : eq(mediaPages.collectionId, target.collectionId));
const findPage = (target: DesignTarget): MediaPage | undefined => getDb().select().from(mediaPages).where(where(target)).get();
const targetOf = ({ collectionId, tab }: MediaPage): DesignTarget => (tab ? { tab } : { collectionId: collectionId! });

function ensurePage(target: DesignTarget): MediaPage {
  aboutPage(target);
  return findPage(target) ?? getDb().insert(mediaPages).values(target).returning().get();
}

function requirePage(pageId: number): MediaPage {
  const page = getDb().select().from(mediaPages).where(eq(mediaPages.id, pageId)).get();
  if (!page) throw notFound("Unknown page.");
  return page;
}

function requireVersion(pageId: number, versionId: number) {
  const version = getDb().select().from(mediaPageVersions).where(and(eq(mediaPageVersions.id, versionId), eq(mediaPageVersions.pageId, pageId))).get();
  if (!version) throw notFound("That design isn't kept any more.");
  return version;
}

const versionsOf = (pageId: number) =>
  getDb().select({ id: mediaPageVersions.id, line: mediaPageVersions.line, createdAt: mediaPageVersions.createdAt }).from(mediaPageVersions).where(eq(mediaPageVersions.pageId, pageId)).orderBy(desc(mediaPageVersions.id)).all();

// In the app ---------------------------------------------------------------------------------------

export type EarlierDesign = { id: number; line: string; /** When it was saved, in milliseconds. */ at: number };
export type PageDesign = {
  /** Null: the app's own page. */
  inUse: { pageId: number; versionId: number; looks: Looks; /** Why it isn't shown: it broke when it was last opened. */ broken: string | null } | null;
  /** All that are kept, newest first. */
  designs: EarlierDesign[];
  queued: boolean;
  /** Claude's reason, when it closed the last wish without a design. */
  closed: string | null;
};

const NO_DESIGN: PageDesign = { inUse: null, designs: [], queued: false, closed: null };

/** What a page's screen needs to know about its design. */
export function pageDesign(target: DesignTarget): PageDesign {
  const page = findPage(target);
  if (!page) return NO_DESIGN;
  const stopped = stoppedJobs("design_page", TABLE, [page.id]).get(page.id);
  const check = page.lastCheck?.versionId === page.versionId ? page.lastCheck : null;
  return {
    inUse: page.versionId === null ? null : { pageId: page.id, versionId: page.versionId, looks: rightLooks(requireVersion(page.id, page.versionId).html), broken: check && !check.late ? check.broken : null },
    designs: versionsOf(page.id).map(({ createdAt, ...version }) => ({ ...version, at: createdAt.getTime() })),
    queued: targetsWithOpenJob("design_page", TABLE, [page.id]).has(page.id),
    closed: stopped?.by === "claude" ? stopped.reason : null,
  };
}

/** The wide pictures and colours that a design can use. */
export function pageArt(mediaIds: number[]): Art {
  if (mediaIds.length === 0) return {};
  const rows = getDb().select({ id: mediaItems.id, backdropKey: mediaItems.backdropKey, colours: mediaItems.colours }).from(mediaItems).where(inArray(mediaItems.id, mediaIds)).all();
  return Object.fromEntries(rows.map(({ id: mediaId, backdropKey, colours }) => [mediaId, { wide: backdropKey && imageUrl(backdropKey, "full"), colours: colours ?? [] }]));
}

/** The design a page's frame shows. Null: it has none. */
export function designHtml(pageId: number): { html: string; kind: PageKind } | null {
  const page = getDb().select().from(mediaPages).where(eq(mediaPages.id, pageId)).get();
  if (!page?.versionId) return null;
  const { html } = requireVersion(page.id, page.versionId);
  const style = page.collectionId === null ? null : getDb().select({ style: mediaCollections.style }).from(mediaCollections).where(eq(mediaCollections.id, page.collectionId)).get()?.style;
  return { html, kind: page.tab ?? style! };
}

export const wishInput = oneLine(WISH_MAX).refine((text) => text !== "", "Say what it should feel like.");

/** "Design this page": the wish goes to the queue. A second one before Claude has begun replaces the first. */
export function wishForDesign(target: DesignTarget, wish: string): void {
  const text = parseInput(wishInput, wish);
  getDb().transaction((tx) => {
    const page = ensurePage(target);
    tx.update(mediaPages).set({ wish: text }).where(eq(mediaPages.id, page.id)).run();
    queueJobRow("design_page", TABLE, page.id);
  });
}

/** The page of a target, for taking its job back. */
export const pageIdOf = (target: DesignTarget): number | null => findPage(target)?.id ?? null;

/** Another of its designs, or null for the app's own page. */
export function putDesign(target: DesignTarget, versionId: number | null): void {
  const page = findPage(target);
  if (!page) throw notFound("This page has no designs.");
  if (versionId !== null) requireVersion(page.id, versionId);
  getDb().update(mediaPages).set({ versionId, lastCheck: null }).where(eq(mediaPages.id, page.id)).run();
}

const FAULTS_KEPT = 12;
export const reportInput = z.strictObject({
  versionId: id,
  broken: z.string().max(400).nullable(),
  late: z.boolean(),
  faults: z.array(z.string().max(300)).max(FAULTS_KEPT),
});

/** What was found on his screen. One about a design that isn't in use any more is let go. */
export function reportDesign(pageId: number, report: z.input<typeof reportInput>): void {
  const found = parseInput(reportInput, report);
  const page = requirePage(pageId);
  if (page.versionId !== found.versionId) return;
  // The phone and the desktop each find their own.
  const before = page.lastCheck?.versionId === found.versionId ? page.lastCheck.faults : [];
  const lastCheck: DesignCheck = { ...found, faults: [...new Set([...found.faults, ...before])].slice(0, FAULTS_KEPT), at: new Date().toISOString() };
  getDb().update(mediaPages).set({ lastCheck }).where(eq(mediaPages.id, pageId)).run();
}

/** Gives a broken one another chance. */
export function forgetCheck(pageId: number): void {
  requirePage(pageId);
  getDb().update(mediaPages).set({ lastCheck: null }).where(eq(mediaPages.id, pageId)).run();
}

// His taste ----------------------------------------------------------------------------------------

export type TasteLine = { id: number; line: string };
const liveTaste = isNull(mediaPageTaste.deletedAt);
export const listTaste = (): TasteLine[] => getDb().select({ id: mediaPageTaste.id, line: mediaPageTaste.line }).from(mediaPageTaste).where(liveTaste).orderBy(asc(mediaPageTaste.id)).all();

const tasteLine = oneLine(TASTE_MAX).refine((text) => text !== "", "An empty line says nothing.");
export const tasteInput = z.strictObject({
  add: z.array(tasteLine).max(TASTE_LINES).default([]).describe("New lines, each one short and about every page: “Always make the posters bigger”."),
  change: z.array(z.strictObject({ id, line: tasteLine })).max(TASTE_LINES).default([]),
  remove: z.array(id).max(TASTE_LINES).default([]),
});

export function saveTaste(input: z.input<typeof tasteInput>): TasteLine[] {
  const { add, change, remove } = parseInput(tasteInput, input);
  if (add.length + change.length + remove.length === 0) throw invalid("Nothing to change.");
  return getDb().transaction((tx) => {
    const known = new Set(listTaste().map((one) => one.id));
    const unknown = [...change.map((one) => one.id), ...remove].filter((one) => !known.has(one));
    if (unknown.length > 0) throw notFound(`Unknown line: ${unknown.join(", ")}.`);
    if (known.size - new Set(remove).size + add.length > TASTE_LINES) throw invalid(`Keep it to ${TASTE_LINES} lines. Take one out first.`);
    for (const one of change) tx.update(mediaPageTaste).set({ line: one.line }).where(eq(mediaPageTaste.id, one.id)).run();
    if (remove.length > 0) tx.update(mediaPageTaste).set({ deletedAt: new Date() }).where(inArray(mediaPageTaste.id, remove)).run();
    const here = new Set(listTaste().map((one) => one.line.toLowerCase()));
    for (const line of add) if (!here.has(line.toLowerCase())) tx.insert(mediaPageTaste).values({ line }).run();
    return listTaste();
  });
}

/** Undo for a line he deleted in Settings. */
export function restoreTaste(lineId: number): void {
  getDb().update(mediaPageTaste).set({ deletedAt: null }).where(eq(mediaPageTaste.id, lineId)).run();
}

// Claude's way in ----------------------------------------------------------------------------------

const openJobOf = (pageId: number): number | null =>
  getDb().select({ id: aiJobs.id }).from(aiJobs).where(and(eq(aiJobs.type, "design_page"), eq(aiJobs.targetId, pageId), inArray(aiJobs.status, OPEN_STATUSES))).get()?.id ?? null;

/** What a page is about, for its job. */
export type DesignForJob = { collectionId: number | null; tab: MediaTab | null; name: string; wish: string };
export function designForJob(pageId: number): DesignForJob {
  const page = requirePage(pageId);
  return { collectionId: page.collectionId, tab: page.tab, name: aboutPage(targetOf(page)).name, wish: page.wish };
}

export function isPageHere(pageId: number): boolean {
  const page = getDb().select().from(mediaPages).where(eq(mediaPages.id, pageId)).get();
  if (!page) return false;
  return page.tab !== null || listCollections().some((one) => one.id === page.collectionId);
}

/** "Marvel: neon Tokyo street style", for the queue's rows. */
export function pageNames(pageIds: number[]): Map<number, string> {
  return new Map(pageIds.flatMap((pageId) => (isPageHere(pageId) ? [[pageId, `${designForJob(pageId).name}: ${designForJob(pageId).wish}`] as const] : [])));
}

/** Whether Claude put a design live since this moment: only then is the job done. */
export const designedSince = (pageId: number, since: Date): boolean => (requirePage(pageId).designedAt?.getTime() ?? 0) >= since.getTime();

/** A page for Claude to design. Which of its titles may be named is up to the caller (operations.ts). */
export function pageToDesign(target: DesignTarget) {
  const { kind, name, line, href } = aboutPage(target);
  const page = findPage(target);
  const version = page?.versionId ? requireVersion(page.id, page.versionId) : null;
  return {
    standard: DESIGN_STANDARD,
    howTo: DESIGN_GUIDE,
    taste: listTaste(),
    kind, name, line,
    page: new URL(href, env.appUrl).href,
    needs: [...NEEDS[kind]],
    design: version && { version: version.id, line: version.line, html: version.html },
    earlier: page ? versionsOf(page.id).filter((one) => one.id !== version?.id).map((one) => ({ version: one.id, line: one.line, savedAt: one.createdAt.toISOString() })) : [],
    lastCheck: page?.lastCheck && page.lastCheck.versionId === version?.id ? { broken: page.lastCheck.broken, faults: page.lastCheck.faults, at: page.lastCheck.at } : null,
    wish: page && openJobOf(page.id) ? page.wish : "",
    jobId: page ? openJobOf(page.id) : null,
    titles: "tab" in target ? listMedia().filter((item) => tabOf(item.kind) === target.tab) : getCollection(target.collectionId).items,
  };
}

const edit = z.strictObject({ old: z.string().min(1).max(100_000).describe("Text that is in the design exactly once."), new: z.string().max(200_000) });
export const saveDesignInput = z.strictObject({
  ...designTarget.shape,
  standard: z.number().int().describe("The number get_page_design gave."),
  html: z.string().min(1).max(400_000).optional().describe("A whole page."),
  edits: z.array(edit).min(1).max(60).optional().describe("Or changes to the design in use, one after the other. All of them, or none."),
  restore: id.optional().describe("Or the version of an earlier design, to use that again."),
  line: oneLine(LINE_MAX).refine((text) => text !== "").optional().describe("What it is or what changed, in a short line for Egor. Needed with html and edits."),
});

export type SavedDesign = { version: number; name: string; page: string; kind: PageKind; kept: number };

function applyEdits(html: string, edits: z.output<typeof edit>[]): string {
  return edits.reduce((text, one, i) => {
    const pieces = text.split(one.old);
    if (pieces.length !== 2) throw invalid(`Edit ${i + 1}: the old text is there ${pieces.length === 1 ? "no" : pieces.length - 1} times, and has to be there exactly once. Nothing was changed.`);
    return pieces.join(one.new);
  }, html);
}

/** Puts a design live: a whole one, a changed one or an earlier one. */
export function saveDesign(input: z.input<typeof saveDesignInput>): SavedDesign {
  const { collectionId, tab, standard, html, edits, restore, line } = parseInput(saveDesignInput, input);
  // Anyone may write to the demo, and it isn't there to show their pages.
  if (env.demo) throw new ServiceError("forbidden", "The demo keeps the pages it has.");
  const target = toTarget({ collectionId, tab });
  if ([html, edits, restore].filter((one) => one !== undefined).length !== 1) throw invalid("Send one of the three: html, edits or restore.");
  if (standard !== DESIGN_STANDARD) throw invalid(`The standard is number ${DESIGN_STANDARD} now. Read it with get_page_design before you design.`);
  const { kind, name, href } = aboutPage(target);
  return getDb().transaction((tx) => {
    const page = ensurePage(target);
    let versionId = restore;
    if (restore !== undefined) requireVersion(page.id, restore);
    else {
      if (!line) throw invalid("Say in line what it is, or what changed.");
      if (edits && page.versionId === null) throw conflict("No design is in use, so there is nothing to edit. Send html, or restore an earlier one first.");
      const made = html ?? applyEdits(requireVersion(page.id, page.versionId!).html, edits!);
      const faults = designFaults(made, kind);
      if (faults.length > 0) throw invalid(`Not saved. ${faults.join(" ")}`);
      versionId = tx.insert(mediaPageVersions).values({ pageId: page.id, html: made, line, standard }).returning().get().id;
    }
    tx.update(mediaPages).set({ versionId, lastCheck: null, designedAt: new Date() }).where(eq(mediaPages.id, page.id)).run();
    const newest = versionsOf(page.id).slice(0, VERSIONS_KEPT).map((one) => one.id);
    tx.delete(mediaPageVersions).where(and(eq(mediaPageVersions.pageId, page.id), notInArray(mediaPageVersions.id, [...newest, versionId!]), lt(mediaPageVersions.id, newest.at(-1)!))).run();
    return { version: versionId!, name, page: new URL(href, env.appUrl).href, kind, kept: versionsOf(page.id).length };
  });
}
