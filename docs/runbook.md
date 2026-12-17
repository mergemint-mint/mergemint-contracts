# Deployment Runbook

This runbook describes the hardened deployment flow for the Soroban contract and
its supporting release artifacts. All scripts under `scripts/` run with strict
shell safety (`set -euo pipefail`) and are expected to pass
`shellcheck -S warning`.

## Prerequisites

- Stellar CLI installed and on `PATH` (`stellar --version`).
- `shellcheck` installed for local verification.
- The following environment variables exported before running any deploy step:
  - `STELLAR_NETWORK` — target network (`testnet`, `futurenet`, or `mainnet`).
  - `STELLAR_NETWORK_PASSPHRASE` — must match the selected network; the deploy
    script aborts if the passphrase does not correspond to `STELLAR_NETWORK`.
  - `STELLAR_SOURCE_ACCOUNT` — funded identity used to sign the deploy.
  - `ADMIN_ADDRESS` — admin account initialized atomically after deploy.

## 1. Build the release WASM

```bash
./scripts/build-release-wasm.sh
```

The script builds the optimized contract and writes a `SHA256SUMS` file next to
the artifact. Record the printed WASM hash — it is required for verification in
the next step.

## 2. Verify the WASM checksum

Before deploying, confirm the artifact matches the recorded checksum:

```bash
sha256sum -c target/wasm32-unknown-unknown/release/SHA256SUMS
```

`scripts/deploy.sh` performs this verification automatically and refuses to
continue if the checksum does not match.

## 3. Deploy and initialize the admin

```bash
./scripts/deploy.sh
```

The deploy script:

1. Validates required environment variables and the network passphrase.
2. Verifies the SHA-256 checksum of the release WASM.
3. Runs `stellar contract deploy` and captures the contract ID.
4. Immediately invokes `init_admin` with `ADMIN_ADDRESS` to close the
   uninitialized-admin front-running window.
5. Calls `version()` on the deployed contract and asserts the expected version.
6. Prints the contract ID and WASM hash for the release record.

If any step fails the script exits non-zero and no partial state is left behind.

## 4. Smoke and integration tests

```bash
./scripts/smoke_test.sh
./scripts/integration_test.sh
```

Both harnesses run under `set -euo pipefail` and fail fast on the first error.
Run them against the freshly deployed contract before announcing a release.

## Health check endpoints

The backend exposes two Kubernetes-style probes:

| Endpoint | Method | Success | Failure |
| --- | --- | --- | --- |
| `/healthz` | `GET` | `200` with `{ "status": "ok" }` | never fails |
| `/readyz` | `GET` | `200` when the RPC node is reachable | `503` when the RPC node is unreachable |

- `/healthz` is a liveness probe: it always returns `200` and only confirms the
  process is running. It performs no external calls.
- `/readyz` is a readiness probe: it checks that the configured RPC node is
  reachable. The check is bounded to under 2 seconds, so a slow or hung RPC node
  results in a `503` rather than a stalled probe.

Example orchestration configuration:

```yaml
livenessProbe:
  httpGet:
    path: /healthz
    port: 8080
  initialDelaySeconds: 5
  periodSeconds: 10
readinessProbe:
  httpGet:
    path: /readyz
    port: 8080
  initialDelaySeconds: 5
  periodSeconds: 10
  timeoutSeconds: 2
```

Use `/healthz` for liveness (restart on failure) and `/readyz` for readiness
(remove from load balancing on failure). Keep the readiness probe timeout at or
above 2 seconds so the backend's own RPC timeout can complete and return a
proper `503`.

## Rate limiting

The backend applies IP-based rate limiting middleware to all API endpoints.
Limits are enforced per client IP address and are split by request class:

| Endpoint class | Default limit | Environment variable |
| --- | --- | --- |
| Read endpoints (`GET`, `HEAD`) | 60 requests/minute | `RATE_LIMIT_READ` |
| Write endpoints (`POST`, `PUT`, `PATCH`, `DELETE`) | 10 requests/minute | `RATE_LIMIT_WRITE` |

When a caller exceeds its limit, the backend responds with
`429 Too Many Requests` and includes a `Retry-After` header indicating how many
seconds the client should wait before retrying.

### Configuration

Set the limits before starting the backend:

```bash
export RATE_LIMIT_READ=60     # requests per minute for read endpoints
export RATE_LIMIT_WRITE=10    # requests per minute for write endpoints
```

Both variables accept a positive integer number of requests per minute. If a
variable is unset, the default shown above is used.

### Tuning per environment

- **Production**: keep the defaults, or lower them if you observe abuse. Raise
  them only after confirming the backend can absorb the extra load.
- **Staging**: mirror production values so rate-limit behaviour is exercised
  before release.
- **Local development**: set generous values (for example
  `RATE_LIMIT_READ=1000` and `RATE_LIMIT_WRITE=1000`) to avoid tripping limits
  during manual testing or test suites.
- **Disabling limits**: set both variables to `0` to disable rate limiting
  entirely. This is intended for local development and CI only — never disable
  rate limiting in production.

After changing either variable, restart the backend process for the new limits
to take effect.

## Rollback

If post-deploy validation fails, redeploy the previous known-good WASM using the
same flow. The `init_admin` step is idempotent-safe only for a fresh contract ID;
never reuse a contract ID whose admin was already initialized.
