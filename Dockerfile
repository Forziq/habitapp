# syntax=docker/dockerfile:1
FROM --platform=linux/amd64 node:26-bookworm-slim AS deps
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
# Install scripts are denied, so the native modules use their shipped prebuilds.
# Verify they load; otherwise compile them from source and verify again.
RUN node -e "require('better-sqlite3')(':memory:'); require('argon2')" \
    || (npm rebuild better-sqlite3 argon2 --foreground-scripts \
    && node -e "require('better-sqlite3')(':memory:'); require('argon2')")

FROM --platform=linux/amd64 node:26-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Error reports: the DSN is built into the app (it is public by design); the token that uploads
# source maps is a build secret, so it stays out of every layer. Both are optional.
ARG NEXT_PUBLIC_SENTRY_DSN
ARG SENTRY_ORG
ARG SENTRY_PROJECT
ARG SENTRY_RELEASE
RUN --mount=type=secret,id=sentry_auth_token,env=SENTRY_AUTH_TOKEN npm run build
RUN mkdir -p dist \
    && for name in migrate set-password; do \
    npx esbuild scripts/$name.ts --bundle --platform=node --format=cjs --target=node26 \
    --external:better-sqlite3 --external:argon2 --outfile=dist/$name.js; \
    done
# The public demo's made-up data. Only scripts/start-demo.sh runs it.
RUN npx esbuild scripts/seed-demo.ts --bundle --platform=node --format=cjs --target=node26 --log-override:empty-import-meta=silent \
    --external:better-sqlite3 --external:argon2 --external:sharp --external:next --outfile=dist/seed-demo.js

FROM --platform=linux/amd64 node:26-bookworm-slim AS runner
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 DATABASE_PATH=/data/app.db TZ=Europe/Dublin
WORKDIR /app
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
COPY --from=build /app/drizzle ./drizzle
COPY --from=build /app/dist/migrate.js /app/dist/set-password.js /app/dist/seed-demo.js /app/scripts/start-demo.sh ./scripts/
COPY --from=build /app/tests/fixtures ./tests/fixtures
COPY --from=build /app/node_modules/better-sqlite3 ./node_modules/better-sqlite3
COPY --from=build /app/node_modules/argon2 ./node_modules/argon2
COPY --from=build /app/node_modules/@phc ./node_modules/@phc
COPY --from=build /app/node_modules/node-gyp-build ./node_modules/node-gyp-build
COPY --from=build /app/node_modules/node-addon-api ./node_modules/node-addon-api
# The app reads these from disk, so leaving one out would fail only in production.
RUN test -s integrations/scriptable/countdown-widget.js && test -s integrations/page-kit/kit.js && test -s integrations/page-kit/kit.css
# The image library must load from the traced files, or uploads would fail only in production.
RUN node -e "require('sharp')" && mkdir -p /data && chown node:node /data
VOLUME /data
USER node
EXPOSE 3000
CMD ["sh", "-c", "node scripts/migrate.js && exec node server.js"]
