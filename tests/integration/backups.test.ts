import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { settings, users } from "@/db/schema";
import { backupCheck, refreshBackupCheck } from "@/server/services/backups";
import { freshDb } from "./helpers";

const sent = vi.hoisted(() => [] as { title: string; body: string; tag: string }[]);
vi.mock("@/server/push", () => ({
  pushEnabled: () => true,
  sendToAllDevices: async (message: { title: string; body: string; tag: string }) => {
    sent.push(message);
    return { sent: 1, failed: 0, removed: 0 };
  },
}));
const { runTick } = await import("@/server/scheduler");

/** The storage account: its files, or null while it doesn't answer. */
let files: { at: string; bytes: number }[] | null;
let asked: string[];

const listing = (all: { at: string; bytes: number }[]) =>
  `<?xml version="1.0"?><EnumerationResults><Blobs>${all.map(({ at, bytes }, n) => `<Blob><Name>app-${n}.db.gz</Name><Properties><Last-Modified>${new Date(at).toUTCString()}</Last-Modified><Content-Length>${bytes}</Content-Length></Properties></Blob>`).join("")}</Blobs><NextMarker /></EnumerationResults>`;

/** What the scheduler does each minute. */
async function tick(iso: string) {
  vi.setSystemTime(new Date(iso));
  await refreshBackupCheck();
  await runTick();
}
const row = () => getDb().select().from(settings).get()!;

beforeEach(() => {
  freshDb();
  sent.length = 0;
  asked = [];
  delete (globalThis as { backupTriedAt?: number }).backupTriedAt;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-16T12:00:00Z"));
  vi.stubEnv("BACKUP_ACCOUNT", "account");
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", async (url: string) => {
    if (url.startsWith("http://169.254.169.254/")) return Response.json({ access_token: "t", expires_on: String(Date.parse("2030-01-01") / 1000) });
    asked.push(url);
    return files ? new Response(listing(files)) : new Response("", { status: 403 });
  });
  const user = getDb().insert(users).values({ username: "owner", passwordHash: "x" }).returning().get();
  getDb().insert(settings).values({ userId: user.id, morningOn: false, reviewOn: false }).run();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const LAST_NIGHT = { at: "2026-12-16T03:30:05Z", bytes: 900 };
const NIGHT_BEFORE = { at: "2026-12-15T03:30:05Z", bytes: 900 };

describe("the nightly backup", () => {
  it("is looked at once a day, and says nothing when it's there", async () => {
    files = [NIGHT_BEFORE, LAST_NIGHT];
    await tick("2026-12-16T08:00:00Z");
    await tick("2026-12-16T09:00:00Z");
    await tick("2026-12-16T11:00:00Z");
    await tick("2026-12-16T23:00:00Z");
    expect(asked).toEqual(Array(2).fill("https://account.blob.core.windows.net/backups?restype=container&comp=list&prefix=app-"));
    expect(row().backupAt).toEqual(new Date(LAST_NIGHT.at));
    // The next one isn't known yet, which is no reason to warn.
    files = [LAST_NIGHT, { at: "2026-12-17T03:30:05Z", bytes: 900 }];
    await tick("2026-12-17T08:59:00Z");
    expect(asked).toHaveLength(2);
    await tick("2026-12-17T09:00:00Z");
    expect(asked).toHaveLength(3);
    expect(sent).toEqual([]);
  });

  it("warns once a day when it's missing, never before 09:00, and stops once it's back", async () => {
    files = [NIGHT_BEFORE, { ...LAST_NIGHT, bytes: 0 }];
    await tick("2026-12-16T07:30:00Z");
    expect(sent).toEqual([]);
    for (const time of ["09:00", "09:01", "10:01", "15:00"]) await tick(`2026-12-16T${time}:00Z`);
    expect(sent.map(({ title, body, tag }) => [tag, title, body])).toEqual([["backup:2026-12-16", "Last night's backup didn't run", "The last good one is from Tue 15 Dec at 03:30."]]);
    await tick("2026-12-17T09:00:00Z");
    expect(sent).toHaveLength(2);
    files = [{ at: "2026-12-17T10:00:00Z", bytes: 900 }];
    await tick("2026-12-17T10:30:00Z");
    await tick("2026-12-18T09:00:00Z");
    expect(sent).toHaveLength(2);
  });

  it("says so when there is none at all", async () => {
    files = [];
    await tick("2026-12-16T09:00:00Z");
    expect(sent[0].body).toBe("There's no backup in storage at all.");
    expect(backupCheck(row())).toEqual({ newestAt: null, checkedAt: new Date("2026-12-16T09:00:00Z") });
  });

  it("tries again each hour when the storage doesn't answer, and warns after a day of that", async () => {
    files = [LAST_NIGHT];
    await tick("2026-12-16T09:00:00Z");
    files = null;
    asked = [];
    for (let hour = 9; hour < 24; hour++) for (const minute of ["00", "30"]) await tick(`2026-12-17T${String(hour).padStart(2, "0")}:${minute}:00Z`);
    expect(asked).toHaveLength(15);
    expect(sent).toEqual([]);
    await tick("2026-12-18T09:00:00Z");
    await tick("2026-12-18T12:00:00Z");
    expect(sent.map(({ title, body }) => [title, body])).toEqual([["Can't check your backups", "The storage they're in hasn't answered since Wed 16 Dec at 09:00."]]);
  });

  it("isn't looked for without the account, or in the demo", async () => {
    files = [];
    vi.stubEnv("BACKUP_ACCOUNT", "");
    await tick("2026-12-16T09:00:00Z");
    vi.stubEnv("BACKUP_ACCOUNT", "account");
    vi.stubEnv("DEMO_MODE", "1");
    await tick("2026-12-16T09:00:00Z");
    expect([asked, sent]).toEqual([[], []]);
    expect(row().backupCheckedAt).toBeNull();
  });
});
