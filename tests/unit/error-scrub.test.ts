import { expect, it } from "vitest";
import { keepBreadcrumb, scrubEvent, scrubSpan, scrubText } from "@/lib/error-scrub";

const token = "x".repeat(10) + "AbC-d_9".repeat(5);

it("takes tokens, sign-in codes and email addresses out of text", () => {
  expect(scrubText(`GET https://habit.egorgrigorciuc.dev/cal/${token}.ics failed`)).toBe("GET https://habit.egorgrigorciuc.dev/cal/[secret].ics failed");
  expect(scrubText(`token habit_${token} refused`)).toBe("token [secret] refused");
  expect(scrubText("Authorization: Bearer abc.def")).toBe("Authorization: Bearer [secret]");
  expect(scrubText("/oauth/authorize?code=abc&state=xyz was slow")).toBe("/oauth/authorize was slow");
  expect(scrubText("https://example.com/a/b?x=1#top")).toBe("https://example.com/a/b#top");
  expect(scrubText("sent to someone.else+tag@example.co.uk")).toBe("sent to [email]");
});

it("leaves ordinary messages alone", () => {
  for (const text of ["Cannot read properties of undefined (reading 'id')", "Why did this fail? No idea.", "/settings/data", "SQLITE_BUSY: database is locked"]) {
    expect(scrubText(text)).toBe(text);
  }
});

it("drops cookies, bodies, headers and who sent it from an event", () => {
  const event = scrubEvent({
    message: `link /cal/${token}`,
    request: {
      url: "https://habit.egorgrigorciuc.dev/oauth/authorize?code=secret",
      cookies: { habit_session: token },
      data: { title: "Doctor" },
      query_string: "code=secret",
      headers: { cookie: "habit_session=1", authorization: "Bearer 1", "user-agent": "Safari" },
    },
    user: { ip_address: "203.0.113.9" },
    extra: { nested: [{ url: "/api/v1/tasks?q=doctor" }] },
    release: "9924776d1f0c4b7a8e2f3a6b5c4d3e2f1a0b9c8d",
    exception: { values: [{ stacktrace: { frames: [{ filename: "app:///_next/static/chunks/src_app_(app)_settings_data_page_tsx_0f1e2d3c._.js" }] } }] },
  });
  expect(event).toEqual({
    message: "link /cal/[secret]",
    release: "9924776d1f0c4b7a8e2f3a6b5c4d3e2f1a0b9c8d",
    exception: { values: [{ stacktrace: { frames: [{ filename: "app:///_next/static/chunks/src_app_(app)_settings_data_page_tsx_0f1e2d3c._.js" }] } }] },
    request: { url: "https://habit.egorgrigorciuc.dev/oauth/authorize", headers: { "user-agent": "Safari" } },
    extra: { nested: [{ url: "/api/v1/tasks" }] },
  });
});

it("keeps page changes and requests but not clicks, typing or console lines", () => {
  expect(keepBreadcrumb({ category: "ui.click", message: 'button[aria-label="Tick Gym"]' })).toBeNull();
  expect(keepBreadcrumb({ category: "ui.input" })).toBeNull();
  expect(keepBreadcrumb({ category: "console", message: "Doctor at 9" })).toBeNull();
  expect(keepBreadcrumb({ category: "fetch", data: { url: "/api/v1/search?q=doctor" } })).toEqual({ category: "fetch", data: { url: "/api/v1/search" } });
  expect(keepBreadcrumb({ category: "navigation", data: { from: "/", to: "/tasks" } })).toEqual({ category: "navigation", data: { from: "/", to: "/tasks" } });
});

it("drops a span's headers, query and address but keeps what it timed", () => {
  const span = scrubSpan({
    name: `GET /cal/${token}`,
    span_id: "9cb10b54db1b952f",
    attributes: {
      "url.full": "https://habit.egorgrigorciuc.dev/tasks/inbox?_rsc=A0Lk",
      "url.query": "_rsc=A0Lk",
      "http.request.header.cookie": ["habit_session=[Filtered]"],
      "http.request.header.referer": "https://habit.egorgrigorciuc.dev/oauth/authorize?code=1",
      "http.request.header.authorization": "Bearer x",
      "http.request.header.user-agent": "Safari",
      "user.ip_address": "203.0.113.9",
      "client.address": "203.0.113.9",
      "http.request.method": "GET",
    },
  });
  expect(span).toEqual({
    name: "GET /cal/[secret]",
    span_id: "9cb10b54db1b952f",
    attributes: {
      "url.full": "https://habit.egorgrigorciuc.dev/tasks/inbox",
      "http.request.header.user-agent": "Safari",
      "http.request.method": "GET",
    },
  });
});
