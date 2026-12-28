import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { activityLog, parcels, settings, users } from "@/db/schema";
import { refreshDueParcels, trackingState } from "@/server/services/parcel-tracking";
import { cockpitParcels, createParcel, deleteParcel, getParcel, listParcels, markArrived, markNotArrived, restoreParcel, retryParcel, updateParcel } from "@/server/services/parcels";
import { fakeInfo, fakeTrack17 } from "../fake-track17";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

const track17 = vi.fn<typeof fetch>();
const bodyOf = (init: RequestInit | undefined) => JSON.parse(String(init?.body));
const answer: typeof fetch = async (url, init) => Response.json(fakeTrack17(new URL(String(url)), bodyOf(init)));
const asked = () => track17.mock.calls.map(([url]) => String(url).split("/").at(-1));
/** Lets time pass, and the scheduler's minute come. */
async function after(minutes: number) {
  vi.setSystemTime(Date.now() + minutes * 60_000);
  await refreshDueParcels();
}
type Shared = { parcelsPausedUntil?: number; parcelsRefused?: boolean };

beforeEach(() => {
  freshDb();
  vi.useFakeTimers({ now: new Date("2026-12-28T10:00:00Z"), toFake: ["Date"] });
  const { id: userId } = getDb().insert(users).values({ username: "owner", passwordHash: "x" }).returning().get();
  getDb().insert(settings).values({ userId }).run();
  vi.stubGlobal("fetch", track17.mockReset().mockImplementation(answer));
  vi.stubEnv("TRACK17_API_KEY", "secret-key");
  vi.spyOn(console, "error").mockImplementation(() => {});
  delete (globalThis as Shared).parcelsPausedUntil;
  delete (globalThis as Shared).parcelsRefused;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("parcels by hand", () => {
  it("come on their day, and are here when he says so", () => {
    const { id } = createParcel({ name: "Desk lamp", date: "2026-12-28" });
    expect(getParcel(id)).toMatchObject({ tracking: "none", number: null, status: "waiting", ownDate: "2026-12-28" });
    expect(cockpitParcels().map((one) => one.name)).toEqual(["Desk lamp"]);
    expect(markArrived(id)).toMatchObject({ status: "delivered", deliveredAt: "2026-12-28T10:00:00.000Z", arrivedByHand: true });
    expect(cockpitParcels()).toEqual([]);
    expect(listParcels()).toMatchObject({ coming: [], delivered: [{ id }] });
    expect(markNotArrived(id)).toMatchObject({ status: "waiting", deliveredAt: null });
  });

  it("can be removed and brought back", () => {
    const { id } = createParcel({ name: "Desk lamp" });
    deleteParcel(id);
    expect(listParcels().coming).toEqual([]);
    expect(() => getParcel(id)).toThrow("Unknown parcel.");
    restoreParcel(id);
    expect(listParcels().coming).toHaveLength(1);
  });

  it("have a number once only, however it was typed", () => {
    const { id } = createParcel({ name: "Running shoes", number: " ab 1234 5678 " });
    expect(getParcel(id).number).toBe("AB12345678");
    expect(() => createParcel({ name: "Again", number: "ab12345678" })).toThrow("That number is here already: Running shoes.");
    expect(() => createParcel({ name: "Odd", number: "€€€€€€" })).toThrow("doesn’t look like a tracking number");
    expect(updateParcel(id, { name: "Shoes", number: "AB12345678" })).toMatchObject({ name: "Shoes", tracking: "queued" });
    deleteParcel(id);
    createParcel({ name: "Again", number: "AB12345678" });
    expect(() => restoreParcel(id)).toThrow("That number is here already: Again.");
  });
});

describe("parcels 17TRACK follows", () => {
  it("are registered once, looked up after a minute and then once an hour, with the key in a header", async () => {
    const { id } = createParcel({ name: "Running shoes", number: "MOVING12345" });
    await after(0);
    expect(asked()).toEqual(["register", "getquota"]);
    expect(trackingState()).toEqual({ on: true, refused: false, left: 188 });
    expect(getParcel(id)).toMatchObject({ tracking: "on", courierName: "DPD Ireland" });
    await after(1);
    expect(getParcel(id)).toMatchObject({ status: "transit", expectedFrom: "2026-12-30", expectedTo: "2026-12-30", courierUrl: "https://dpd.ie/", events: [{ text: "Left the depot", place: "Dublin, IE" }, {}, {}] });
    await after(58);
    expect(asked()).toHaveLength(3);
    await after(2);
    expect(asked()).toEqual(["register", "getquota", "gettrackinfo", "gettrackinfo"]);
    for (const [url, init] of track17.mock.calls) {
      expect(String(url)).not.toMatch(/secret-key|MOVING/);
      expect(new Headers(init?.headers).get("17token")).toBe("secret-key");
    }
  });

  it("are asked about together, and early on every five minutes until there's news", async () => {
    track17.mockImplementation(async (url, init) => (String(url).endsWith("gettrackinfo") ? Response.json({ code: 0, data: { accepted: [], rejected: bodyOf(init).map(({ number }: { number: string }) => ({ number, error: { code: -18019909, message: "x" } })) } }) : answer(url, init)));
    createParcel({ name: "A", number: "MOVING11111" });
    createParcel({ name: "B", number: "MOVING22222" });
    await after(0);
    await after(1);
    await after(4);
    await after(1);
    const looks = track17.mock.calls.filter(([url]) => String(url).endsWith("gettrackinfo"));
    expect(looks.map(([, init]) => bodyOf(init))).toHaveLength(2);
    expect(bodyOf(looks[0][1])).toHaveLength(2);
    await after(60);
    await after(5);
    expect(track17.mock.calls.filter(([url]) => String(url).endsWith("gettrackinfo"))).toHaveLength(3);
  });

  it("count as registered when they were already", async () => {
    track17.mockImplementation(async (url, init) => (String(url).endsWith("register") ? Response.json({ code: 0, data: { accepted: [], rejected: [{ number: "MOVING12345", error: { code: -18019901, message: "x" } }] } }) : answer(url, init)));
    const { id } = createParcel({ name: "Running shoes", number: "MOVING12345" });
    await after(0);
    await after(1);
    expect(getParcel(id)).toMatchObject({ tracking: "on", courier: 100142, status: "transit" });
  });

  it("ask him whose they are when that can't be told, without asking again and again", async () => {
    const { id } = createParcel({ name: "Phone case", number: "WHOSE12345" });
    await after(0);
    await after(5);
    expect(asked()).toEqual(["register", "getquota"]);
    expect(getParcel(id)).toMatchObject({ tracking: "stopped", issue: "courier" });
    updateParcel(id, { courier: 9051 });
    await after(1);
    expect(bodyOf(track17.mock.calls[2][1])).toEqual([{ number: "WHOSE12345", carrier: 9051 }]);
    expect(getParcel(id)).toMatchObject({ tracking: "on", issue: null, courierName: "An Post" });
  });

  it("go on by hand once the free ones are used up, until he tries again", async () => {
    const { id } = createParcel({ name: "Book", number: "NONELEFT12345" });
    await after(0);
    await after(120);
    expect(asked()).toEqual(["register", "getquota"]);
    expect(getParcel(id)).toMatchObject({ tracking: "stopped", issue: "quota" });
    track17.mockImplementation(async (url, init) => (String(url).endsWith("register") ? Response.json({ code: 0, data: { accepted: [{ number: "NONELEFT12345", carrier: 9051 }], rejected: [] } }) : answer(url, init)));
    retryParcel(id);
    await after(1);
    expect(getParcel(id)).toMatchObject({ tracking: "on", issue: null });
  });

  it("stay delivered once he has them, whatever the courier says later, and are let go after ten minutes", async () => {
    const { id } = createParcel({ name: "Running shoes", number: "MOVING12345" });
    await after(0);
    await after(1);
    markArrived(id);
    await after(9);
    expect(asked()).not.toContain("stoptrack");
    expect(getParcel(id).status).toBe("delivered");
    await after(2);
    await after(200);
    expect(asked().filter((method) => method === "stoptrack")).toHaveLength(1);
    expect(asked().filter((method) => method === "gettrackinfo")).toHaveLength(1);
    expect(getParcel(id).status).toBe("delivered");
  });

  it("are delivered when the courier says so", async () => {
    const { id } = createParcel({ name: "Kettle", number: "DONE12345" });
    await after(0);
    await after(1);
    expect(listParcels()).toMatchObject({ coming: [], delivered: [{ id, status: "delivered", arrivedByHand: false }] });
  });

  it("keep his own date until the courier gives a new one", async () => {
    const { id } = createParcel({ name: "Running shoes", number: "MOVING12345" });
    await after(0);
    await after(1);
    updateParcel(id, { date: "2027-01-03" });
    await after(60);
    expect(getParcel(id)).toMatchObject({ ownDate: "2027-01-03", expectedTo: "2026-12-30" });
    await after(24 * 60);
    expect(getParcel(id)).toMatchObject({ ownDate: null, expectedTo: "2026-12-31" });
  });

  it("keep what was known when the courier can't be reached", async () => {
    const { id } = createParcel({ name: "Running shoes", number: "MOVING12345" });
    await after(0);
    await after(1);
    const nothing = { ...fakeInfo("MOVING"), latest_status: { status: "NotFound", sub_status: "NotFound_Other" }, tracking: { providers: [] } };
    track17.mockImplementation(async () => Response.json({ code: 0, data: { accepted: [{ number: "MOVING12345", carrier: 100142, track_info: nothing }], rejected: [] } }));
    await after(60);
    expect(getParcel(id)).toMatchObject({ status: "transit", courierName: "DPD Ireland" });
    expect(getParcel(id).events).toHaveLength(3);
  });

  it("stay as they were when 17TRACK fails, which never names a parcel", async () => {
    const { id } = createParcel({ name: "Running shoes", number: "MOVING12345" });
    await after(0);
    await after(1);
    const before = getParcel(id);
    const failures = [() => new Response("<html>", { status: 200 }), () => new Response("", { status: 503 }), () => Response.json({ code: 0, data: { accepted: "MOVING12345" } }), () => Response.json({ code: -1, message: "MOVING12345" }), () => { throw new TypeError("fetch failed"); }];
    for (const fail of failures) {
      track17.mockClear().mockImplementation(async () => fail());
      await after(130);
      await after(1);
      expect(track17).toHaveBeenCalledTimes(1);
      expect(getParcel(id)).toEqual(before);
    }
    expect(vi.mocked(console.error).mock.calls.flat().map(String).join("\n")).not.toMatch(/MOVING|secret-key/);
    track17.mockImplementation(async () => new Response("", { status: 401 }));
    await after(130);
    expect(trackingState().refused).toBe(true);
    track17.mockImplementation(answer);
    await after(61);
    expect(trackingState().refused).toBe(false);
  });

  it("aren't sent anywhere without a key", async () => {
    vi.stubEnv("TRACK17_API_KEY", "");
    createParcel({ name: "Running shoes", number: "MOVING12345" });
    await after(5);
    expect(track17).not.toHaveBeenCalled();
    expect(trackingState().on).toBe(false);
  });

  it("forget nothing when the number is changed while 17TRACK is being asked", async () => {
    const { id } = createParcel({ name: "Running shoes", number: "MOVING12345" });
    await after(0);
    track17.mockImplementationOnce(async (url, init) => {
      updateParcel(id, { number: "MOVING99999" });
      return answer(url, init);
    });
    await after(1);
    expect(getDb().select().from(parcels).where(eq(parcels.id, id)).get()).toMatchObject({ number: "MOVING99999", tracking: "queued", events: [], courierName: "" });
  });
});

describe("over REST and MCP", () => {
  it("are listed, added, changed and removed, and the log never has the number", async () => {
    const token = newToken("write");
    const added = await rest("POST", "/parcels", { token, body: { name: "Running shoes", number: "MOVING12345" } });
    expect(added).toMatchObject({ status: 200, body: { parcel: { name: "Running shoes", status: "waiting", statusText: "Waiting for the courier" } } });
    const { id } = added.body.parcel;
    expect((await rest("PATCH", `/parcels/${id}`, { token, body: { arrived: true } })).body.parcel).toMatchObject({ status: "delivered" });
    expect((await rest("PATCH", `/parcels/${id}`, { token, body: { arrived: false, date: "2026-12-30" } })).body.parcel).toMatchObject({ status: "waiting", ownDate: "2026-12-30" });
    const client = await mcpClient(token);
    const listed = await client.callTool({ name: "list_parcels", arguments: {} });
    expect(JSON.parse((listed.content as { text: string }[])[0].text)).toMatchObject({ coming: [{ id, number: "MOVING12345" }], delivered: [] });
    expect((await rest("DELETE", `/parcels/${id}`, { token })).body).toEqual({ deleted: true });
    expect((await rest("GET", "/parcels", { token })).body.coming).toEqual([]);
    const log = getDb().select().from(activityLog).all();
    expect(log.map((one) => one.entity)).toEqual(["parcel", "parcel", "parcel", "parcel"]);
    expect(JSON.stringify(log)).not.toContain("MOVING12345");
  });

  it("are out of Claude's reach when he switches them off", async () => {
    const token = newToken("write");
    getDb().update(settings).set({ claudeModulesOff: ["parcels"] }).run();
    const refused = await (await mcpClient(token)).callTool({ name: "list_parcels", arguments: {} });
    expect(refused).toMatchObject({ isError: true });
    expect((await rest("GET", "/parcels", { token })).status).toBe(200);
  });
});
