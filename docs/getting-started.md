# Getting Started with MergeMint Contracts

This guide walks you from a fresh machine to a running local stack and your first
pull request. Every command is copy-paste ready for macOS, Linux, and Windows
(via WSL). If something goes wrong, check the
[Contributor FAQ](contributor-faq.md) first.

## Prerequisites

| Tool | Version | Why |
|---|---|---|
| Rust | pinned by `rust-toolchain.toml` (installed via [rustup](https://rustup.rs)) | Contracts, SDK, and backend |
| `wasm32v1-none` target | installed via `rustup target add` | Soroban contract compilation |
| Stellar CLI | `23.0.1` | Deploying and invoking contracts |
| Node.js / npm | Node 20 (LTS) / npm 10+ | Frontend |
| Docker + Compose v2 | latest | Optional full-stack local network |

Verify what you have:

```bash
rustc --version
cargo --version
stellar --version
node --version
npm --version
docker compose version
```

## Fork and Clone

Fork the repository on GitHub first, then clone **your fork** and add the
upstream remote.

### macOS and Linux

```bash
git clone https://github.com/<your-username>/mergemint-contracts.git
cd mergemint-contracts
git remote add upstream https://github.com/mergemint-mint/mergemint-contracts.git
```

### Windows (WSL)

Install WSL 2 with Ubuntu from an elevated PowerShell prompt, then run the same
commands inside the WSL shell:

```powershell
wsl --install -d Ubuntu
```

```bash
# inside the Ubuntu WSL shell
sudo apt-get update && sudo apt-get install -y build-essential curl git
git clone https://github.com/<your-username>/mergemint-contracts.git
cd mergemint-contracts
git remote add upstream https://github.com/mergemint-mint/mergemint-contracts.git
```

> Keep the repository inside the WSL filesystem (for example `~/src/`) rather
> than under `/mnt/c/` — builds are dramatically faster there.

## Toolchain Setup

The repository pins its Rust toolchain in `rust-toolchain.toml`; `rustup`
installs and selects it automatically the first time you run `cargo` inside the
repo.

### macOS

```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
source "$HOME/.cargo/env"
rustup target add wasm32v1-none
cargo install --locked stellar-cli --version 23.0.1
# Node 20 via Homebrew (or nvm)
brew install node@20
```

### Linux (Ubuntu 22.04 / Debian)

```bash
sudo apt-get update && sudo apt-get install -y build-essential curl git pkg-config libssl-dev
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
source "$HOME/.cargo/env"
rustup target add wasm32v1-none
cargo install --locked stellar-cli --version 23.0.1
# Node 20 via NodeSource
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs
```

### Windows (WSL)

Run the Linux instructions above inside your Ubuntu WSL shell. Docker Desktop
with the WSL 2 backend is the easiest way to get `docker compose` working there.

Confirm the pinned toolchain and target:

```bash
rustup show
rustup target list --installed | grep wasm32v1-none
```

## Running All Test Suites

Run these from the repository root unless noted otherwise.

### Contracts

> **Note:** Soroban contract tests run against the compiled WASM. Build the
> contract before running tests so the test harness picks up the latest binary.

```bash
cargo build --release --target wasm32v1-none
cargo test
cargo fmt --check
cargo clippy --all-targets -- -D warnings
```

### SDK

```bash
cargo test --manifest-path sdk/Cargo.toml
```

### Frontend

```bash
cd mergemint-frontend
npm ci
npm run lint
npm test -- --run
npm run build
cd ..
```

### Backend

```bash
cargo test --manifest-path mergemint-backend/Cargo.toml
```

### Integration scripts

With the Docker stack running (see [Full Stack (Docker)](#full-stack-docker)):

```bash
docker compose up --build --wait
./scripts/integration-test.sh
```

If a suite fails, see the [Contributor FAQ](contributor-faq.md) for common
causes (missing WASM target, stale toolchain, port conflicts).

## Making a First Change

1. **Create a branch** off an up-to-date `main`:

   ```bash
   git fetch upstream
   git checkout -b fix/short-description upstream/main
   ```

2. **Make your edit** and keep the change focused.

3. **Run the relevant tests** (at minimum `cargo fmt --check`,
   `cargo clippy --all-targets -- -D warnings`, and `cargo test`).

4. **Commit using a conventional commit message**, for example:

   ```bash
   git add .
   git commit -m "docs: rewrite getting-started with complete cross-platform quickstart"
   ```

5. **Push and open a pull request** against `mergemint-mint/mergemint-contracts:main`:

   ```bash
   git push -u origin fix/short-description
   ```

   Then open the PR on GitHub and fill in the template.

---

## Deploying to Testnet

1. **Generate a testnet account:**

   ```bash
   stellar keys generate testnet-account
   ```

2. **Fund it with Friendbot:**

   ```bash
   stellar account fund testnet-account --network testnet
   ```

3. **Build the contract:**

   ```bash
   cargo build --release --target wasm32v1-none
   ```

4. **Deploy:**

   ```bash
   stellar contract deploy \
     --wasm target/wasm32v1-none/release/mergemint_contracts.wasm \
     --network testnet \
     --source-account testnet-account
   ```

   Save the contract ID from the output.

5. **Invoke an example bounty:**

   ```bash
   stellar contract invoke \
     --id <CONTRACT_ID> \
     --network testnet \
     --source-account testnet-account \
     -- create_bounty \
     --creator testnet-account \
     --title "Fix_bug" \
     --description "Fix_auth_issue" \
     --reward_amount 1000000 \
     --reward_token <USDC_ADDRESS> \
     --min_reputation 0
   ```

   Replace `<CONTRACT_ID>` with your deployed contract ID and `<USDC_ADDRESS>`
   with the actual token address.

---

## Sub-projects

This repository contains more than just the Soroban contract. Two additional sub-projects live alongside it, each with their own dependencies and setup instructions:

- **`mergemint-frontend/`** — React/TypeScript frontend. See `mergemint-frontend/package.json` for scripts (`npm install && npm run dev`).
- **`mergemint-backend/`** — Rust/Axum backend service. See `mergemint-backend/Cargo.toml` and its own `README` or `CHANGELOG.md` for setup.

---

## Full Stack (Docker)

`docker-compose.yml` at the repo root runs the whole local stack with one command. The only prerequisite is Docker with Compose v2 (`docker compose version`).

```bash
git clone https://github.com/mergemint-mint/mergemint-contracts.git
cd mergemint-contracts
docker compose up --build --wait
```

`--wait` returns once every service reports healthy (the first run takes a few minutes while the Rust backend compiles and the Stellar network boots). Drop `--wait` to stay attached to the logs instead.

| Service    | What it runs                                                      | URL on your machine                 | Healthcheck                              |
|------------|-------------------------------------------------------------------|-------------------------------------|------------------------------------------|
| `stellar`  | `stellar/quickstart --local`: standalone network with core, Horizon, Soroban RPC and Friendbot | http://localhost:8000 (RPC at `/rpc`, Friendbot at `/friendbot`) | RPC `getHealth` returns `healthy`        |
| `postgres` | Postgres 16                                                       | `localhost:5432` (user/password/db: `mergemint`) | `pg_isready`                   |
| `backend`  | `mergemint-backend` (distroless image, non-root)                  | http://localhost:8080 (`/health`)   | `mergemint-backend healthcheck` → `/health` |
| `frontend` | Vite dev server for `frontend/`                                   | http://localhost:5173               | HTTP GET `/`                             |

Services start in dependency order: `backend` waits for `postgres` and `stellar` to be healthy, and `frontend` waits for `backend`.

Useful commands:

```bash
docker compose ps                  # status and health of each service
docker compose logs -f backend     # follow one service's logs
docker compose down                # stop the stack
docker compose down -v             # stop and wipe the Postgres volume
```

### Deploying the contract to the local network

The local network uses the passphrase `Standalone Network ; February 2017`. Register it with the Stellar CLI, fund an account through the local Friendbot, then deploy:

```bash
stellar network add local \
  --rpc-url http://localhost:8000/rpc \
  --network-passphrase "Standalone Network ; February 2017"
stellar keys generate local-account --network local --fund
cargo build --release --target wasm32v1-none
stellar contract deploy \
  --wasm target/wasm32v1-none/release/mergemint_contracts.wasm \
  --network local \
  --source-account local-account
```

### Overrides

Every host port and credential can be overridden through environment variables or a `.env` file next to `docker-compose.yml`, for example if a port is already in use:

| Variable | Default | Purpose |
|---|---|---|
| `STELLAR_PORT` / `POSTGRES_PORT` / `BACKEND_PORT` / `FRONTEND_PORT` | `8000` / `5432` / `8080` / `5173` | Host ports |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | `mergemint` | Database credentials (also used to build the backend's `DATABASE_URL`) |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:5173` | Origins allowed to call the backend |
| `ALLOWLISTED_REWARD_TOKENS` | _(empty)_ | Reward tokens accepted by the backend |
| `VITE_API_BASE_URL` | `http://localhost:8080` | Backend URL used by the browser |
| `STELLAR_QUICKSTART_TAG` | `latest` | `stellar/quickstart` image tag |

If you change `BACKEND_PORT` or `FRONTEND_PORT`, update `VITE_API_BASE_URL` or `CORS_ALLOWED_ORIGINS` to match.

A `Makefile` is also provided with convenience targets — run `make help` (or just `make`) to see available commands.

---

## Troubleshooting

If you encounter issues with account funding, network passphrases, contract TTL expiry, or parameter syntax, see the [Stellar CLI Troubleshooting Guide](troubleshooting.md). For contributor workflow questions (toolchain, tests, CI, PRs), see the [Contributor FAQ](contributor-faq.md).

To check that all documentation links are valid:

```bash
make docs-check
# or, without make:
lychee --offline docs/
```

