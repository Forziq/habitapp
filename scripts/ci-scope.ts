// Decides what a push has to go through on GitHub (.github/workflows/deploy.yml). The code checks always run. The browser
// tests, which take most of the time, run for a big change, and a deploy only happens when the app itself changed.
// Each part is compared with the last push that passed it, not with the last push: small changes add up until they are
// a big one, and what a failed run never got through is looked at again.
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";

export type Changed = { path: string; lines: number };

/** Lines of the app that may change without the browser tests. */
export const SMALL = 100;
const UI_MACHINES = 12;

/** Not in the app that is deployed. What isn't named here counts as the app. The demo is made from the fakes and fixtures. */
const NOT_THE_APP = /^(tests\/(?!fake-|fixtures\/)|docs\/|\.github\/|[^/]+\.md$|LICENSE$|\.gitignore$|\.env\.example$|playwright\.|vitest\.|eslint\.|lighthouserc\.|scripts\/(ci-scope|contact-sheet|compare-sheet)\.ts$)/;

/** One line here can reach every screen, the data or who gets in, so it's never small. */
const WIDE = /^(package(-lock)?\.json$|next\.config|postcss\.config|tsconfig|Dockerfile$|\.dockerignore$|deploy\/|\.github\/workflows\/|drizzle\/|src\/db\/|src\/server\/auth\/|src\/components\/|src\/(proxy|middleware|instrumentation)|src\/app\/(\([^/]+\)\/)?layout\.tsx$|src\/app\/.*\.css$)/;

const SUITES = {
  e2e: { parts: ["e2e"], own: /^(tests\/(e2e\/|fake-|fixtures\/)|playwright\.config)/ },
  lighthouse: { parts: ["lighthouse"], own: /^lighthouserc\./ },
  ui: { parts: Array.from({ length: UI_MACHINES }, (_, index) => `ui-${index + 1}`), own: /^(tests\/(ui\/|fake-|fixtures\/)|playwright\.ui\.config|scripts\/seed-demo\.ts$)/ },
};
type Suite = keyof typeof SUITES;
export const ALL_PARTS = Object.values(SUITES).flatMap(({ parts }) => parts);

export const isApp = ({ path }: Changed) => !NOT_THE_APP.test(path);

/** Why the change isn't small, or null. */
export function whyBig(changed: Changed[]): string | null {
  const wide = changed.find(({ path }) => WIDE.test(path));
  if (wide) return `${wide.path} reaches the whole app`;
  const lines = changed.filter(isApp).reduce((sum, one) => sum + one.lines, 0);
  return lines > SMALL ? `${lines} lines of the app changed` : null;
}

/** Why a suite has to run for what changed since it last passed, or null. null as the change: nobody knows, so it runs. */
export function whyRun(suite: Suite, changed: Changed[] | null): string | null {
  if (!changed) return "nothing to compare with";
  const own = changed.find(({ path }) => SUITES[suite].own.test(path));
  return own ? `${own.path} is part of it` : whyBig(changed);
}

const run = (command: string, ...args: string[]) => execFileSync(command, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

/** The newest push to main on which all of these jobs passed. */
function lastPassed(runs: { id: number; head_sha: string }[], jobs: string[], passedOn: (id: number) => Set<string>): string | undefined {
  return runs.find(({ id }) => {
    const passed = passedOn(id);
    return jobs.every((job) => passed.has(job));
  })?.head_sha;
}

/** What changed since, or null when that push isn't part of this one's past. */
function changedSince(sha: string | undefined): Changed[] | null {
  if (!sha) return null;
  try {
    run("git", "merge-base", "--is-ancestor", sha, "HEAD");
  } catch {
    return null;
  }
  return run("git", "diff", "--numstat", "--no-renames", "-z", sha, "HEAD")
    .split("\0")
    .filter(Boolean)
    .map((line) => {
      const [added, removed, path] = line.split("\t");
      // Pictures have a dash for their lines.
      return { path, lines: (Number(added) || 0) + (Number(removed) || 0) };
    });
}

function decide(): { parts: string[]; app: boolean; why: string[] } {
  if (process.env.GITHUB_EVENT_NAME !== "push") return { parts: ALL_PARTS, app: true, why: ["Everything: started by hand"] };
  const repo = `repos/${process.env.GITHUB_REPOSITORY}/actions`;
  const { workflow_runs: runs } = JSON.parse(run("gh", "api", `${repo}/workflows/deploy.yml/runs?branch=main&status=completed&per_page=40`)) as { workflow_runs: { id: number; head_sha: string }[] };
  const known = new Map<number, Set<string>>();
  const passedOn = (id: number) => {
    if (!known.has(id)) {
      const { jobs } = JSON.parse(run("gh", "api", `${repo}/runs/${id}/jobs?per_page=100`)) as { jobs: { name: string; conclusion: string }[] };
      known.set(id, new Set(jobs.filter((job) => job.conclusion === "success").map((job) => job.name)));
    }
    return known.get(id)!;
  };

  const why: string[] = [];
  const parts = (Object.keys(SUITES) as Suite[]).flatMap((suite) => {
    const reason = whyRun(suite, changedSince(lastPassed(runs, SUITES[suite].parts.map((part) => `test / ${part}`), passedOn)));
    why.push(`${suite}: ${reason ?? "skipped, a small change"}`);
    return reason ? SUITES[suite].parts : [];
  });
  const live = changedSince(lastPassed(runs, ["deploy"], passedOn));
  const app = live === null || live.some(isApp);
  why.push(`deploy: ${app ? "yes" : "skipped, the app is the same"}`);
  return { parts, app, why };
}

if (import.meta.main) {
  let decided: ReturnType<typeof decide>;
  try {
    decided = decide();
  } catch (error) {
    // Not knowing is no reason to skip a test.
    decided = { parts: ALL_PARTS, app: true, why: [`Everything: ${(error as Error).message.split("\n")[0]}`] };
  }
  const { parts, app, why } = decided;
  console.log(why.join("\n"));
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `parts=${JSON.stringify(parts)}\napp=${app}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${why.map((line) => `- ${line}`).join("\n")}\n`);
}
