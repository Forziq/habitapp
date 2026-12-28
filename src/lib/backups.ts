// The nightly backup of the database (scripts/backup.sh runs on the server at 03:30), and when to say that one is missing.

const HOUR_MS = 3_600_000;

/** One a night, with room for a slow one. */
const LATE_AFTER_MS = 26 * HOUR_MS;
/** They're looked at once a day, so by then every try of the day after has failed. */
const UNREACHABLE_AFTER_MS = 48 * HOUR_MS;

/** They're looked at from this time on. */
export const BACKUP_CHECK_TIME = "09:00";

/** What the app found the last time it could look. */
export type BackupCheck = { /** When the newest backup was made. null: there is none. */ newestAt: Date | null; checkedAt: Date };

/** There was no backup of the night before when the app looked. */
export function backupIsLate({ newestAt, checkedAt }: BackupCheck): boolean {
  return newestAt === null || checkedAt.getTime() - newestAt.getTime() > LATE_AFTER_MS;
}

/** What to warn about once today's look has begun, at `from`. null: nothing is wrong. */
export function backupProblem(check: BackupCheck, now: Date, from: Date): "late" | "unreachable" | null {
  if (now < from) return null;
  if (now.getTime() - check.checkedAt.getTime() >= UNREACHABLE_AFTER_MS) return "unreachable";
  return check.checkedAt >= from && backupIsLate(check) ? "late" : null;
}
