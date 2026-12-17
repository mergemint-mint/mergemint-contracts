# MergeMint

> **Note to maintainers (#1439):** Content-Security-Policy headers are already implemented upstream (`frontend/src/security/csp.ts`, wired in `frontend/vite.config.ts`, documented in `docs/security.md`).

MergeMint is a Soroban smart-contract toolkit for the Stellar network, with a Next.js frontend for minting and managing NFTs.

## Repository layout

- `frontend/` — the canonical Next.js frontend package (per `docs/adr-0001-frontend-canonical-directory.md`). All wallet, UI, and app code lives here.
- `contracts/` — Soroban smart contracts.
- `docs/` — architecture decision records and project documentation.

> **Note:** `mergemint-frontend/` is deprecated. It has been consolidated into `frontend/` per ADR-0001. Do not add new code or scripts targeting `mergemint-frontend/`; use `frontend/` instead.

## Quickstart

### Prerequisites

- Node.js 20+
- npm 10+
- Rust and the Soroban CLI (for contract work)
- Docker and Docker Compose (for the full-stack local environment)

### Full-stack local development (Docker Compose)

The fastest way to run the whole stack locally is Docker Compose. From the repository root:

```bash
docker compose up --build
```

or, to wait until all services report healthy before returning:

```bash
docker compose up --wait
```

This starts:

- **`stellar-node`** — a local Stellar/Soroban node (quickstart image) exposing Soroban RPC at http://localhost:8000/rpc
- **`postgres`** — the local Postgres database used by the backend
- **`backend`** — the Rust backend, running under `cargo-watch` so it rebuilds and restarts automatically when Rust source files change
- **`frontend`** — the frontend dev server (Vite) with hot module reload, so UI changes appear in the browser without a manual refresh

Exposed URLs:

| Service | URL |
| --- | --- |
| Backend | http://localhost:8080 |
| Frontend | http://localhost:5173 |
| Soroban RPC | http://localhost:8000/rpc |

Hot-reload behavior:

- **Frontend** — edits under `frontend/` are picked up by Vite's HMR; no container restart is needed.
- **Backend** — edits to Rust files under `contracts/` / backend sources trigger a `cargo-watch` rebuild and restart of the backend process.

To stop the stack, press `Ctrl+C` or run:

```bash
docker compose down
```

### Frontend (without Docker)

```bash
cd frontend
npm install
npm run dev
```

The dev server runs at http://localhost:3000.

From the repository root you can also run:

```bash
npm run dev:frontend
```

which delegates to the canonical `frontend/` package.

### Contracts

```bash
cd contracts
cargo build --target wasm32-unknown-unknown --release
```

## Testing

```bash
cd frontend
npm test
npm run build
```

## Frontend preview deployments (Vercel)

Pull requests that touch `frontend/` automatically get a Vercel preview deployment, and the preview URL is posted as a comment on the PR (see `.github/workflows/frontend-preview.yml`). Preview deployments are scoped to changes under `frontend/` only.

The workflow requires the following repository secrets to be configured (Settings → Secrets and variables → Actions):

| Secret | Description |
| --- | --- |
| `VERCEL_TOKEN` | Vercel personal/team access token used to deploy |
| `VERCEL_ORG_ID` | Vercel organization (team) ID that owns the project |
| `VERCEL_PROJECT_ID` | Vercel project ID for the `frontend/` project |

## Documentation

See `docs/` for ADRs and guides. The canonical frontend directory decision is documented in `docs/adr-0001-frontend-canonical-directory.md`.