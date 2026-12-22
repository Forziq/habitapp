// Creates the single user or changes its password.
// Interactive: npm run set-password   ·   Piped: printf 'pw\npw\n' | npm run set-password
import readline from "node:readline";
import { Writable } from "node:stream";
import { eq } from "drizzle-orm";
import { getDb } from "../src/db/client";
import { settings, users } from "../src/db/schema";
import { DEFAULT_ACCENT } from "../src/lib/accent";
import { MIN_PASSWORD_LENGTH, hashPassword } from "../src/server/auth/password";

const USERNAME = "owner";

async function readPasswords(): Promise<[string, string]> {
  const interactive = process.stdin.isTTY;
  let muted = false;
  const output = new Writable({
    write(chunk, _enc, done) {
      if (!muted) process.stdout.write(chunk);
      done();
    },
  });
  const rl = readline.createInterface({ input: process.stdin, output, terminal: interactive });
  const lines = rl[Symbol.asyncIterator]();

  async function ask(prompt: string): Promise<string> {
    if (interactive) process.stdout.write(prompt);
    muted = true;
    const { value } = await lines.next();
    muted = false;
    if (interactive) process.stdout.write("\n");
    return typeof value === "string" ? value : "";
  }

  const first = await ask("New password: ");
  const second = await ask("Repeat it: ");
  rl.close();
  return [first, second];
}

async function main() {
  const [password, repeat] = await readPasswords();
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`Use at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  if (password !== repeat) throw new Error("The passwords don't match.");

  const db = getDb();
  const passwordHash = await hashPassword(password);
  const existing = db.select().from(users).limit(1).get();
  if (existing) {
    db.update(users).set({ passwordHash }).where(eq(users.id, existing.id)).run();
    console.log("Password updated.");
  } else {
    const user = db.insert(users).values({ username: USERNAME, passwordHash }).returning().get();
    db.insert(settings).values({ userId: user.id, accent: DEFAULT_ACCENT }).onConflictDoNothing().run();
    console.log("User created.");
  }
}

main().catch((err: Error) => {
  console.error(err.message);
  process.exit(1);
});
