#!/usr/bin/env bash
# Nightly online backup of the Habit SQLite database to Azure Blob Storage.
# Runs on the VM as the deploy user; uses the VM managed identity for auth.
set -euo pipefail

APP_DIR=${APP_DIR:-/opt/habit}
BACKUP_ACCOUNT=$(grep '^BACKUP_ACCOUNT=' "$APP_DIR/.env" | cut -d= -f2- || true)
if [ -z "$BACKUP_ACCOUNT" ]; then
  echo "BACKUP_ACCOUNT is not set in $APP_DIR/.env" >&2
  exit 1
fi

DATE=$(TZ=Europe/Dublin date +%F)
NAME="app-$DATE.db.gz"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

python3 - "$APP_DIR/data/app.db" "$TMP/app.db" <<'PY'
import sqlite3, sys

src = sqlite3.connect(sys.argv[1])
dst = sqlite3.connect(sys.argv[2])
src.backup(dst)
result = dst.execute("PRAGMA integrity_check").fetchone()[0]
dst.close()
src.close()
if result != "ok":
    sys.exit(f"integrity_check failed: {result}")
PY

gzip -9 "$TMP/app.db"

TOKEN=$(curl -fsS -H Metadata:true "http://169.254.169.254/metadata/identity/oauth2/token?api-version=2018-02-01&resource=https://storage.azure.com/" \
  | python3 -c 'import json,sys; print(json.load(sys.stdin)["access_token"])')

curl -fsS -X PUT \
  -H "Authorization: Bearer $TOKEN" \
  -H "x-ms-version: 2023-11-03" \
  -H "x-ms-blob-type: BlockBlob" \
  -H "Content-Type: application/gzip" \
  --data-binary @"$TMP/app.db.gz" \
  "https://$BACKUP_ACCOUNT.blob.core.windows.net/backups/$NAME"

echo "Backed up $NAME ($(stat -c %s "$TMP/app.db.gz") bytes)"
