#!/bin/sh
# Starts the public demo (the demo service in deploy/docker-compose.yml): new made-up data, then the server.
# The server stops itself every night at 04:00 and Docker runs this again, so nothing a visitor wrote stays.
set -e
export DATABASE_PATH=/data/demo.db
SESSION_SECRET=$(node -e 'process.stdout.write(require("node:crypto").randomBytes(48).toString("base64"))')
export SESSION_SECRET
# The demo's network has no way out, so these wouldn't answer.
export NEWS_FEED_URL=off BOOKS_URL=off TVMAZE_URL=off WIKIPEDIA_URL=off PERFUMES_URL=off SCENTO_URL=off
rm -rf /data/media
DEMO_TIDY=1 node scripts/seed-demo.js
export DEMO_MODE=1
exec node server.js
