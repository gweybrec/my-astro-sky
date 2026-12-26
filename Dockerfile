# --- Build stage ---
# Produces the static frontend in /app/dist (includes public/data/* copied by Vite).
# Type-checking is the CI's job (ci.yml); the image only needs the build artifacts,
# so we run `vite build` directly instead of `npm run build` (which also type-checks
# the server and would require the full server toolchain here).
FROM node:24-slim AS build

WORKDIR /app

COPY package.json package-lock.json* ./
# npm workspaces: packages/*/package.json must be present before `npm ci` so the
# @myastrosky/core link is created (the sources are then used as-is by Vite and tsx).
COPY packages/ packages/
# The phone app's workspace: only its package.json, so that the lockfile matches and `npm ci` works.
COPY apps/mobile/package.json apps/mobile/package.json
# No install scripts: `vite build` needs none, and `npm ci` would otherwise compile
# better-sqlite3 from source (it ignores the package's `gypfile: false`), which needs a
# compiler this image does not have.
RUN npm ci --ignore-scripts

# Everything Vite needs to build the frontend bundle.
COPY index.html vite.config.ts uno.config.ts tsconfig.json ./
# Imported by vite.config.ts.
COPY scripts/vue-piece-keys.mjs scripts/vue-piece-keys.mjs
COPY src/ src/
COPY public/ public/

RUN npx vite build

# --- Production stage ---
FROM node:24-slim AS production

WORKDIR /app

COPY package.json package-lock.json* ./
# npm workspaces: packages/*/package.json must be present before `npm ci` so the
# @myastrosky/core link is created (the sources are then used as-is by Vite and tsx).
COPY packages/ packages/
COPY apps/mobile/package.json apps/mobile/package.json

# Install runtime deps only, skipping install scripts of dependencies: the native modules
# need no build step, better-sqlite3 ships its Linux binaries in its own prebuilds/ folder
# and sharp gets them from its @img/sharp-linux-* packages. The phone app's
# workspace (apps/mobile: Ionic, Capacitor) is left out, and so is packages/render (the
# sky map's canvas drawing, already in the frontend bundle; the server never imports it).
RUN npm ci --omit=dev --ignore-scripts --include-workspace-root \
    --workspace=packages/core --workspace=packages/backend-local \
    --workspace=packages/backend-http --workspace=packages/app-state

# The server runs as TypeScript via tsx (no transpile step). tsx is declared as a
# runtime dependency so it is present after `npm ci --omit=dev`.
COPY server/ server/
COPY resources/ resources/
COPY tsconfig.json tsconfig.server.json ./
COPY --from=build /app/dist dist/

RUN mkdir -p /data uploads

# A release build: the debug and info messages of the server's logger stay off, as in the
# packaged desktop app (errors, warnings and the start-up line still print).
ENV NODE_ENV=production
ENV PORT=3001
ENV DB_PATH=/data/data.db
# Catalog assets live under dist/data (Vite copied public/data there at build time).
# The server resolves catalogs relative to public/data by default, which does not
# exist in this image, so point it at dist/data explicitly.
ENV PUBLIC_DATA_DIR=/app/dist/data
ENV STAR_CATALOG_PATH=/app/dist/data/stars.14.json

EXPOSE 3001

CMD ["npx", "tsx", "server/index.ts"]
