#!/usr/bin/env bash
# Restore the Habit database from an Azure Blob Storage backup.
#
# Usage:
#   restore.sh --list                    List available backups.
#   restore.sh DATE --to DIR             Test mode: download, verify and write DIR/app.db.
#                                        Never touches the live app or data.
#   restore.sh DATE [--yes]              Replace the live database with the backup.
#
# DATE is YYYY-MM-DD. APP_DIR defaults to /opt/habit.
set -euo pipefail

APP_DIR=${APP_DIR:-/opt/habit}
COMPOSE=(docker compose -f "$APP_DIR/docker-compose.yml")

die() { echo "Error: $*" >&2; exit 1; }

MODE=""
DATE=""
TARGET_DIR=""
ASSUME_YES=0

while [ $# -gt 0 ]; do
  case "$1" in
    --list) MODE=list ;;
    --yes) ASSUME_YES=1 ;;
    --to)
      shift
      [ $# -gt 0 ] || die "--to needs a directory"
      TARGET_DIR=$1
      ;;
    -*) die "Unknown option: $1" ;;
    *)
      [ -z "$DATE" ] || die "Only one DATE may be given"
      DATE=$1
      ;;
  esac
  shift
done

if [ "$MODE" != list ]; then
  [ -n "$DATE" ] || die "Usage: restore.sh --list | DATE --to DIR | DATE [--yes]"
  [[ "$DATE" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] || die "DATE must look like YYYY-MM-DD"
fi

[ -f "$APP_DIR/.env" ] || die "$APP_DIR/.env not found"
ACCOUNT=$(grep '^BACKUP_ACCOUNT=' "$APP_DIR/.env" | cut -d= -f2- || true)
[ -n "$ACCOUNT" ] || die "BACKUP_ACCOUNT is not set in $APP_DIR/.env"

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

TOKEN=$(curl -fsS -H Metadata:true \
  "http://169.254.169.254/metadata/identity/oauth2/token?api-version=2018-02-01&resource=https://storage.azure.com/" \
  | python3 -c 'import json,sys; print(json.load(sys.stdin)["access_token"])') \
  || die "Could not get a storage token from the managed identity"

BASE="https://$ACCOUNT.blob.core.windows.net/backups"

blob_get() {
  curl -sS -H "Authorization: Bearer $TOKEN" -H "x-ms-version: 2023-11-03" "$@"
}

if [ "$MODE" = list ]; then
  blob_get -f "$BASE?restype=container&comp=list" -o "$WORK/list.xml" \
    || die "Could not list backups"
  python3 -I - "$WORK/list.xml" <<'PY'
import sys
import xml.etree.ElementTree as ET
names = sorted(n.text for n in ET.parse(sys.argv[1]).getroot().iter("Name"))
print("\n".join(names))
PY
  exit 0
fi

# Download and verify.
BLOB="app-$DATE.db.gz"
CODE=$(blob_get -o "$WORK/backup.db.gz" -w '%{http_code}' "$BASE/$BLOB") \
  || die "Download failed"
[ "$CODE" != 404 ] || die "No backup for $DATE"
[ "$CODE" = 200 ] || die "Download failed (HTTP $CODE)"

gunzip -c "$WORK/backup.db.gz" > "$WORK/app.db" || die "Backup is not a valid gzip file"

python3 -I - "$WORK/app.db" <<'PY' || die "Backup failed verification"
import sqlite3, sys
con = sqlite3.connect(f"file:{sys.argv[1]}?mode=ro", uri=True)
result = con.execute("PRAGMA integrity_check").fetchone()[0]
print(f"integrity_check: {result}")
if result != "ok":
    sys.exit(1)
tables = {row[0] for row in con.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
for table in ("habits", "habit_logs", "tasks", "lists", "task_series", "class_series", "external_calendars", "class_links", "api_tokens", "activity_log"):
    if table in tables:
        count = con.execute(f'SELECT COUNT(*) FROM "{table}"').fetchone()[0]
        print(f"{table}: {count}")
    elif table in ("habits", "habit_logs", "tasks", "lists"):
        print(f"{table}: missing")
        sys.exit(1)
if "__drizzle_migrations" in tables:
    print("migrations applied:", con.execute("SELECT COUNT(*) FROM __drizzle_migrations").fetchone()[0])
PY

if [ -n "$TARGET_DIR" ]; then
  mkdir -p "$TARGET_DIR"
  cp "$WORK/app.db" "$TARGET_DIR/app.db"
  echo "Test restore written to $TARGET_DIR/app.db (live data untouched)."
  exit 0
fi

# Real restore.
if [ "$ASSUME_YES" -ne 1 ]; then
  read -r -p "Replace the live database with the backup from $DATE? [y/N] " ANSWER </dev/tty
  case "$ANSWER" in
    y|Y|yes|YES) ;;
    *) echo "Cancelled."; exit 1 ;;
  esac
fi

DATA_DIR="$APP_DIR/data"
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
OLD_DIR="$DATA_DIR/before-restore-$STAMP"

"${COMPOSE[@]}" stop app

mkdir -p "$OLD_DIR"
for f in app.db app.db-wal app.db-shm; do
  if [ -e "$DATA_DIR/$f" ]; then
    mv "$DATA_DIR/$f" "$OLD_DIR/$f"
  fi
done

install -m 644 "$WORK/app.db" "$DATA_DIR/app.db"
chown --reference="$DATA_DIR" "$DATA_DIR/app.db"

"${COMPOSE[@]}" start app

echo "Waiting for the app to become healthy..."
for _ in $(seq 1 30); do
  if "${COMPOSE[@]}" exec -T app node -e "fetch('http://localhost:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >/dev/null 2>&1; then
    echo "Restore complete: the app is healthy with the backup from $DATE."
    echo "Previous files are kept in $OLD_DIR"
    exit 0
  fi
  sleep 2
done

echo "The app did not become healthy within 60 seconds." >&2
echo "To put the old files back:" >&2
echo "  ${COMPOSE[*]} stop app" >&2
echo "  rm -f $DATA_DIR/app.db $DATA_DIR/app.db-wal $DATA_DIR/app.db-shm" >&2
echo "  mv $OLD_DIR/app.db* $DATA_DIR/" >&2
echo "  ${COMPOSE[*]} start app" >&2
exit 1
