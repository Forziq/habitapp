import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { activityLog, mediaPageVersions } from "@/db/schema";
import { NEEDS, type PageKind } from "@/lib/page-design";
import { designDocument, designPolicy } from "@/server/page-document";
import { cancelJob, completeJob, getJob, listQueue } from "@/server/services/ai-queue";
import { createCollection, deleteCollection, restoreCollection } from "@/server/services/collections";
import { addMedia } from "@/server/services/media-items";
import { designHtml, forgetCheck, listTaste, pageDesign, pageIdOf, pageToDesign, putDesign, reportDesign, restoreTaste, saveDesign, saveTaste, wishForDesign } from "@/server/services/media-pages";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

const LOOK = `<meta name="look-dark" content="#0b0d14 #f3f1ea #ff8fbf #14060d">`;
const page = (kind: PageKind, inside = "") => `${LOOK}${NEEDS[kind].map((name) => `<${name}></${name}>`).join("")}${inside}`;

beforeEach(() => {
  freshDb();
  vi.stubEnv("SESSION_SECRET", "test-secret-test-secret-test-secret-test");
  vi.stubEnv("APP_URL", "https://example.org");
});

function tides(): { collectionId: number } {
  const film = addMedia({ kind: "film", title: "Tide One", year: 2020 });
  return { collectionId: createCollection({ name: "Tides", style: "collection", mediaIds: [film.id] }).id };
}
const save = (target: { collectionId: number }, inside = "", line = "First") => saveDesign({ ...target, standard: 1, html: page("collection", inside), line });

describe("a page's design", () => {
  it("is live once it's saved, changed by an edit, and goes back", () => {
    const target = tides();
    expect(pageDesign(target)).toEqual({ inUse: null, designs: [], queued: false, closed: null });
    const first = save(target, "<h1>Tides</h1>");
    expect(first).toMatchObject({ name: "Tides", page: `https://example.org/brain/collections/${target.collectionId}`, kept: 1 });
    const second = saveDesign({ ...target, standard: 1, edits: [{ old: "<h1>Tides</h1>", new: "<h1>The tides</h1>" }, { old: "#ff8fbf", new: "#8fffbf" }], line: "Green" });
    const pageId = pageIdOf(target)!;
    expect(designHtml(pageId)).toEqual({ html: page("collection", "<h1>The tides</h1>").replace("#ff8fbf", "#8fffbf"), kind: "collection" });
    expect(pageDesign(target)).toMatchObject({ inUse: { versionId: second.version, looks: { dark: { accent: "#8fffbf" } }, broken: null }, designs: [{ line: "Green" }, { line: "First" }] });
    saveDesign({ ...target, standard: 1, restore: first.version });
    expect(pageDesign(target)).toMatchObject({ inUse: { versionId: first.version }, designs: [{ line: "Green" }, { line: "First" }] });
    putDesign(target, null);
    expect(pageDesign(target).inUse).toBeNull();
    expect(designHtml(pageId)).toBeNull();
    putDesign(target, second.version);
    expect(pageDesign(target).inUse?.versionId).toBe(second.version);
  });

  it("isn't changed at all by one that is refused", () => {
    const target = tides();
    const refused = (input: object, reason: RegExp) => expect(() => saveDesign({ ...target, standard: 1, ...input })).toThrow(reason);
    refused({ edits: [{ old: "a", new: "b" }], line: "x" }, /No design is in use/);
    save(target, "<p>one</p><p>one</p><b>two</b>");
    refused({ standard: 0, restore: 1 }, /standard is number 1/);
    refused({ html: page("collection") }, /Say in line/);
    refused({ html: page("theme"), line: "x" }, /Not saved.*<lo-next> is missing/);
    refused({ html: page("collection"), restore: 1, line: "x" }, /one of the three/);
    refused({ edits: [{ old: "<b>two</b>", new: "" }, { old: "one", new: "" }], line: "x" }, /Edit 2: the old text is there 2 times/);
    refused({ edits: [{ old: "three", new: "" }], line: "x" }, /there no times/);
    refused({ edits: [{ old: "<lo-next></lo-next>", new: "" }], line: "x" }, /<lo-next> is missing/);
    refused({ restore: 99 }, /isn't kept any more/);
    refused({ tab: "watch", restore: 1 }, /collectionId or a tab/);
    expect(pageDesign(target).designs).toHaveLength(1);
  });

  it("keeps the last twenty, and the one in use", () => {
    const target = tides();
    const first = save(target);
    for (let i = 0; i < 24; i++) save(target, `<p>${i}</p>`, `Number ${i}`);
    expect(pageDesign(target).designs.map(({ line }) => line)).toEqual(Array.from({ length: 20 }, (_, i) => `Number ${23 - i}`));
    expect(() => putDesign(target, first.version)).toThrow(/isn't kept/);
    const other = { tab: "game" as const };
    saveDesign({ ...other, standard: 1, html: page("game"), line: "Games" });
    expect(getDb().select().from(mediaPageVersions).all()).toHaveLength(21);
    expect(() => putDesign(other, pageDesign(target).designs[0].id)).toThrow(/isn't kept/);
  });

  it("stays away once it broke, until it gets another chance or a new one comes", () => {
    const target = tides();
    const { version: versionId } = save(target);
    const pageId = pageIdOf(target)!;
    reportDesign(pageId, { versionId, broken: "x is not defined", late: false, faults: [] });
    expect(pageDesign(target).inUse?.broken).toBe("x is not defined");
    expect(pageToDesign(target).lastCheck).toMatchObject({ broken: "x is not defined", faults: [] });
    forgetCheck(pageId);
    expect(pageDesign(target).inUse?.broken).toBeNull();
    // Slow isn't broken.
    reportDesign(pageId, { versionId, broken: "It took too long.", late: true, faults: [] });
    expect(pageDesign(target).inUse?.broken).toBeNull();
    save(target, "<p>new</p>");
    reportDesign(pageId, { versionId, broken: "From the old one", late: false, faults: [] });
    expect([pageDesign(target).inUse?.broken, pageToDesign(target).lastCheck]).toEqual([null, null]);
  });
});

describe("Design this page", () => {
  it("queues his wish, and the job is only done once a design is there", () => {
    const target = tides();
    wishForDesign(target, "neon");
    wishForDesign(target, "neon  Tokyo");
    const [{ jobs, label }] = listQueue().groups;
    expect([label, jobs.map(({ summary }) => summary)]).toEqual(["Design a page", ["Tides: neon Tokyo"]]);
    expect(pageDesign(target).queued).toBe(true);
    const job = getJob(jobs[0].id);
    expect(job.design).toEqual({ ...target, tab: null, name: "Tides", wish: "neon Tokyo" });
    expect(pageToDesign(target)).toMatchObject({ standard: 1, wish: "neon Tokyo", jobId: jobs[0].id, needs: ["lo-next", "lo-progress", "lo-route", "lo-titles"], design: null });
    expect(() => completeJob({ id: jobs[0].id })).toThrow(/save_page_design/);
    save(target);
    expect(completeJob({ id: jobs[0].id, summary: "Neon it is." }).job).toMatchObject({ status: "done", result: "Neon it is." });
    expect(pageToDesign(target)).toMatchObject({ wish: "", jobId: null, design: { line: "First", html: page("collection") } });
  });

  it("can be taken back, and goes when the collection does", () => {
    const target = tides();
    wishForDesign(target, "neon");
    cancelJob("design_page", pageIdOf(target)!);
    expect(pageDesign(target)).toMatchObject({ queued: false, closed: null });
    wishForDesign(target, "calm");
    save(target);
    deleteCollection(target.collectionId);
    expect(listQueue().total).toBe(0);
    restoreCollection(target.collectionId);
    expect(pageDesign(target)).toMatchObject({ queued: false, inUse: { broken: null } });
    expect(() => wishForDesign({ collectionId: 99 }, "neon")).toThrow(/Unknown/);
    expect(() => wishForDesign(target, "  ")).toThrow(/feel like/);
  });
});

describe("Claude's tools", () => {
  it("make a page, change one colour in it, go back, and keep a line of taste for the next one", async () => {
    const target = tides();
    const client = await mcpClient(newToken("write"));
    const call = async (name: string, args: object = {}) => {
      const result = await client.callTool({ name, arguments: args as Record<string, unknown> });
      const text = (result.content as { text: string }[])[0].text;
      return result.isError ? text : JSON.parse(text);
    };
    wishForDesign(target, "neon");
    const [{ jobs: [job] }] = (await call("list_ai_queue")).groups;
    const { design, instructions } = await call("get_ai_job", { id: job.id });
    expect(design).toEqual({ ...target, tab: null, name: "Tides", wish: "neon" });
    expect(instructions).toContain("get_page_design");
    const asked = await call("get_page_design", target);
    expect(asked).toMatchObject({ standard: 1, name: "Tides", kind: "collection", wish: "neon", jobId: job.id, design: null, lastCheck: null, moreTitles: false, titles: [{ title: "Tide One", year: 2020 }] });
    expect(asked.howTo).toContain("ALWAYS THERE");
    expect(await call("save_page_design", { ...target, standard: 1, html: "<p>hello</p>", line: "x" })).toMatch(/Not saved\. <lo-next> is missing.*named colours are missing/);
    const first = await call("save_page_design", { ...target, standard: asked.standard, html: page("collection"), line: "Neon" });
    expect(first).toMatchObject({ name: "Tides", page: asked.page });
    await call("complete_ai_job", { id: job.id, summary: "Neon." });
    await call("save_page_design", { ...target, standard: 1, edits: [{ old: "#ff8fbf", new: "#8fffbf" }], line: "Green instead of pink" });
    expect((await call("get_page_design", target)).design).toMatchObject({ line: "Green instead of pink", html: expect.stringContaining("#8fffbf") });
    await call("save_page_design", { ...target, standard: 1, restore: first.version });
    expect(await call("get_page_design", target)).toMatchObject({ design: { version: first.version }, earlier: [{ line: "Green instead of pink" }], jobId: null });
    await call("save_page_taste", { add: ["Always make the posters bigger"] });
    expect((await call("get_page_design", { tab: "book" })).taste).toEqual([{ id: 1, line: "Always make the posters bigger" }]);
    expect(getDb().select().from(activityLog).all().map(({ summary }) => summary)).toEqual(["Designed the page “Tides”: Neon", "Did “design_page”: Neon.", "Designed the page “Tides”: Green instead of pink", "Went back to an earlier design of “Tides”", "Changed his taste in pages: “Always make the posters bigger”"]);
  });

  it("work over REST too, and only read with a reading token", async () => {
    const target = tides();
    const [writer, reader] = [newToken("write"), newToken("read")];
    const saved = await rest("POST", "/media/page-design", { token: writer, body: { ...target, standard: 1, html: page("collection"), line: "First" } });
    expect(saved.status).toBe(200);
    expect((await rest("GET", `/media/page-design?collectionId=${target.collectionId}`, { token: reader })).status).toBe(200);
    expect((await rest("GET", "/media/page-design", { token: reader })).status).toBe(400);
    expect((await rest("POST", "/media/page-taste", { token: reader, body: { add: ["x"] } })).status).toBe(403);
  });
});

describe("his taste", () => {
  it("is added to, changed, taken away and brought back", () => {
    expect(saveTaste({ add: ["Always make the posters bigger", "No pink"] })).toEqual([{ id: 1, line: "Always make the posters bigger" }, { id: 2, line: "No pink" }]);
    expect(saveTaste({ add: ["no pink"], change: [{ id: 1, line: "Bigger posters" }], remove: [2] }).map(({ line }) => line)).toEqual(["Bigger posters", "no pink"]);
    restoreTaste(2);
    expect(pageToDesign({ tab: "watch" }).taste).toEqual(listTaste());
    expect(() => saveTaste({ remove: [77] })).toThrow(/Unknown line: 77/);
    expect(() => saveTaste({})).toThrow(/Nothing to change/);
    expect(() => saveTaste({ add: Array.from({ length: 39 }, (_, i) => `Line ${i}`) })).toThrow(/40 lines/);
  });
});

describe("the page in its frame", () => {
  it("has the kit in front of it, its colours, and nothing of the app within reach", async () => {
    const html = `<!DOCTYPE html><html><head>${page("theme").replace("dark", "light").replace("#0b0d14 #f3f1ea #ff8fbf #14060d", "#ffffff #111111 #0b5c3b #ffffff")}<link href='https://fonts.googleapis.com/css2?family=Lexend' rel='stylesheet'>`;
    const made = await designDocument({ html, kind: "theme" }, "dark", true);
    expect(made).toMatch(/^<!doctype html><html lang="en-GB" data-look="light" data-calm>/);
    expect(made.match(/<!doctype/gi)).toHaveLength(1);
    expect(made).toContain(`<script data-needs="lo-pick lo-progress lo-titles">`);
    expect(made).toContain(`rel='stylesheet' media="print" onload="this.media='all'">`);
    expect(made.indexOf("customElements.define")).toBeLessThan(made.indexOf("<lo-pick>"));
    const policy = designPolicy()["Content-Security-Policy"];
    expect(policy).toMatch(/^sandbox allow-scripts; default-src 'none'; /);
    for (const rule of ["connect-src 'none'", "form-action 'none'", "base-uri 'none'", "img-src https://example.org data:", "frame-ancestors https://example.org"]) expect(policy.split("; ")).toContain(rule);
    expect(policy).not.toContain("same-origin");
  });

  it("numbers the design's own scripts, and leaves what they say alone", async () => {
    const said = `const text = "<script>"; // <!-- <script> -->`;
    const made = await designDocument({ html: `${page("collection")}<!-- <script>old()</script> --><style>/* <script> */</style><script>${said}</script><SCRIPT type="module">two()</SCRIPT>`, kind: "collection" }, "dark", false);
    const design = made.slice(made.indexOf("<lo-next>"));
    expect(design).toContain(`<!-- <script>old()</script> --><style>/* <script> */</style>`);
    expect(design).toContain(`<script data-own="1">${said}</script><SCRIPT data-own="2" type="module">two()</SCRIPT>`);
    expect(made.match(/ data-own="/g)).toHaveLength(2);
  });
});
