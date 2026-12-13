import type { Page } from "@playwright/test";
import { swipeRow } from "./gestures";

export type ScreenEntry = {
  id: string;
  path: string;
  signedIn: boolean;
  /** Runs after the page loads: navigates within the screen or opens a dialog. */
  open?: (page: Page) => Promise<void>;
};

async function openDialog(page: Page, name: string, trigger: () => Promise<void>) {
  await trigger();
  // Confirmations are alert dialogs, sheets are plain dialogs.
  await page.getByRole("dialog", { name }).or(page.getByRole("alertdialog", { name })).waitFor({ state: "visible" });
}

async function goToHabitDetail(page: Page) {
  await page.getByRole("link", { name: /Drink water/ }).click();
  await page.waitForURL(/\/habits\/\d+$/);
  await page.getByRole("heading", { level: 1 }).waitFor();
}

async function goToTaskList(page: Page, name: string) {
  await page
    .getByRole("navigation", { name: "Task views" })
    .getByRole("link", { name: new RegExp(`^${name}`) })
    .click();
  await page.waitForURL(/\/tasks\/\d+$/);
  await page.getByRole("heading", { level: 1, name }).waitFor();
}

const passkeyRow = (page: Page) => () =>
  page.getByRole("list", { name: "Passkeys" }).getByRole("button", { name: /^iPhone/ }).click();

const click = (page: Page, role: "button", name: string | RegExp) => () =>
  page.getByRole(role, { name }).click();

export const screens: ScreenEntry[] = [
  { id: "login", path: "/login", signedIn: false },
  { id: "today", path: "/", signedIn: true },
  { id: "habits", path: "/habits", signedIn: true },
  { id: "habit-detail", path: "/habits", signedIn: true, open: goToHabitDetail },
  { id: "tasks-inbox", path: "/tasks/inbox", signedIn: true },
  { id: "tasks-today", path: "/tasks/today", signedIn: true },
  { id: "tasks-upcoming", path: "/tasks/upcoming", signedIn: true },
  { id: "tasks-list", path: "/tasks/inbox", signedIn: true, open: (page) => goToTaskList(page, "Work") },
  { id: "tasks-list-empty", path: "/tasks/inbox", signedIn: true, open: (page) => goToTaskList(page, "Someday") },
  { id: "settings", path: "/settings", signedIn: true },
  { id: "settings-integrations", path: "/settings/integrations", signedIn: true },
  { id: "settings-activity", path: "/settings/activity", signedIn: true },
];

/** Dialogs opened on top of a screen. */
export const openStates: ScreenEntry[] = [
  {
    id: "today-new-task",
    path: "/",
    signedIn: true,
    open: (page) => openDialog(page, "New task", click(page, "button", "Add task")),
  },
  {
    id: "habits-new-habit",
    path: "/habits",
    signedIn: true,
    open: (page) => openDialog(page, "New habit", click(page, "button", "New habit")),
  },
  {
    id: "habits-delete-archived",
    path: "/habits",
    signedIn: true,
    open: async (page) => {
      await page.getByRole("button", { name: /^Archived/ }).click();
      await openDialog(page, "Delete habit", click(page, "button", "Delete Learn Spanish"));
    },
  },
  {
    id: "habit-detail-edit",
    path: "/habits",
    signedIn: true,
    open: async (page) => {
      await goToHabitDetail(page);
      await openDialog(page, "Edit habit", click(page, "button", "Edit"));
    },
  },
  {
    id: "habit-detail-delete",
    path: "/habits",
    signedIn: true,
    open: async (page) => {
      await goToHabitDetail(page);
      await openDialog(page, "Delete habit", click(page, "button", "Delete habit"));
    },
  },
  {
    id: "tasks-new-task",
    path: "/tasks/inbox",
    signedIn: true,
    open: (page) => openDialog(page, "New task", click(page, "button", "Add task")),
  },
  {
    id: "tasks-edit-task",
    path: "/tasks/inbox",
    signedIn: true,
    open: async (page) => {
      await openDialog(page, "Edit task", click(page, "button", /Book dentist/));
      await page.getByRole("button", { name: "Move to tomorrow" }).scrollIntoViewIfNeeded();
    },
  },
  {
    id: "tasks-swiped-open",
    path: "/tasks/inbox",
    signedIn: true,
    open: async (page) => {
      await swipeRow(page, /Book dentist/, -120);
    },
  },
  {
    id: "habits-reorder",
    path: "/habits",
    signedIn: true,
    open: (page) => click(page, "button", "Reorder")(),
  },
  {
    id: "tasks-edit-lists",
    path: "/tasks/inbox",
    signedIn: true,
    open: (page) => openDialog(page, "Edit lists", click(page, "button", "Edit lists")),
  },
  {
    id: "tasks-delete-list",
    path: "/tasks/inbox",
    signedIn: true,
    open: async (page) => {
      await openDialog(page, "Edit lists", click(page, "button", "Edit lists"));
      await openDialog(page, "Delete list", click(page, "button", "Delete Someday"));
    },
  },
  {
    id: "settings-add-passkey",
    path: "/settings",
    signedIn: true,
    open: (page) => openDialog(page, "Add a passkey", click(page, "button", "Add a passkey")),
  },
  {
    id: "settings-rename-passkey",
    path: "/settings",
    signedIn: true,
    open: (page) => openDialog(page, "Rename passkey", passkeyRow(page)),
  },
  {
    id: "settings-remove-passkey",
    path: "/settings",
    signedIn: true,
    open: async (page) => {
      await openDialog(page, "Rename passkey", passkeyRow(page));
      await openDialog(page, "Remove passkey", click(page, "button", "Remove passkey"));
    },
  },
  {
    id: "settings-remove-device",
    path: "/settings",
    signedIn: true,
    open: (page) =>
      openDialog(page, "Remove device", click(page, "button", /^Remove iPhone/)),
  },
  {
    id: "settings-regenerate-calendar",
    path: "/settings",
    signedIn: true,
    open: (page) => openDialog(page, "Create a new link", click(page, "button", "New link")),
  },
  {
    id: "integrations-create-token",
    path: "/settings/integrations",
    signedIn: true,
    open: (page) => openDialog(page, "Create a token", click(page, "button", "Create a token")),
  },
  {
    id: "integrations-new-token",
    path: "/settings/integrations",
    signedIn: true,
    open: async (page) => {
      await openDialog(page, "Create a token", click(page, "button", "Create a token"));
      await page.getByRole("dialog", { name: "Create a token" }).getByLabel("Name").fill("Shortcuts");
      await openDialog(page, "Your new token", () => page.getByRole("dialog", { name: "Create a token" }).getByRole("button", { name: "Create", exact: true }).click());
    },
  },
  {
    id: "integrations-token",
    path: "/settings/integrations",
    signedIn: true,
    open: (page) =>
      openDialog(page, "Claude Code", () =>
        page.getByRole("list", { name: "Access tokens" }).getByRole("button", { name: /^Claude Code/ }).click(),
      ),
  },
  {
    id: "integrations-revoke-token",
    path: "/settings/integrations",
    signedIn: true,
    open: async (page) => {
      await openDialog(page, "Widget", () =>
        page.getByRole("list", { name: "Access tokens" }).getByRole("button", { name: /^Widget/ }).click(),
      );
      await openDialog(page, "Revoke token", click(page, "button", "Revoke token"));
    },
  },
];

/** Every captured state, screens first. */
export const inventory: ScreenEntry[] = [...screens, ...openStates];

/** Opens an entry's page, runs its action and waits until the page has settled. */
export async function showEntry(page: Page, entry: ScreenEntry) {
  if (!entry.signedIn) await page.context().clearCookies();
  await page.goto(entry.path);
  await page.waitForLoadState("networkidle");
  // On a slow machine the route's loading skeleton can still be showing.
  await page.getByRole("status", { name: "Loading" }).waitFor({ state: "detached" });
  await entry.open?.(page);
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}
