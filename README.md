[Version française](README.fr.md)

# MyAstroSky

[![CI](https://github.com/gweybrec/my-astro-sky/actions/workflows/ci.yml/badge.svg)](https://github.com/gweybrec/my-astro-sky/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Web application for overlaying astrophotos onto an interactive sky map with automatic plate solving.

📖 **[Full documentation](https://gweybrec.github.io/my-astro-sky/)** — installing the app, plate solvers, features, and (for contributors) architecture & deployment.

📱 **Phone app (Android):** the sky map, targets, plans and photos on your phone, with data moved to and from the desktop by backup. See [Phone App](docs/user/mobile-app.md).

---

## Prerequisites

- Node.js 24.18+ and npm 10+
- **Plate solver (optional)**: the installed app comes with its own solver, Seiza; a copy run from this repository has no star file for it, so it needs one of the others. ASTAP and online solving (nova.astrometry.net) work on Linux, macOS, and Windows. `solve-field` is Linux-only — on Windows it is automatically hidden in the UI.

## Installation

```bash
git clone https://github.com/gweybrec/my-astro-sky.git
cd my-astro-sky
npm install
```

## Star catalog

The repository ships with `public/data/stars.14.json` (~118k stars, mag ≤ 14). The server uses it automatically — no download or configuration needed.

## Run

```bash
# Development (Vite on :5173 + Express on :3002, hot reload)
npm run dev

# Production build
npm run build
npx tsx server/index.ts   # serves on :3002
```

## Docker

```bash
docker compose up --build
# Open http://localhost:3001
```

## Tests

```bash
npm test
```

---

See the [documentation site](https://gweybrec.github.io/my-astro-sky/) for plate solver installation (ASTAP, solve-field), feature documentation, and deployment details — or browse [`docs/`](docs/) directly on GitHub.
