# MergeMint Backend API Changelog

All notable changes to the `/api/tx/*` routes and the broader backend API are
documented here. Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

---

## [0.3.0](https://github.com/mergemint-mint/mergemint-contracts/compare/backend-v0.2.0...backend-v0.3.0) (2026-12-19)


### Added

* build stats page with bounty volume and contributor metrics ([735ce15](https://github.com/mergemint-mint/mergemint-contracts/commit/735ce15a93cb6b1e73e8c52440bb1672b9016979))


### Fixed

* start: enable backend compression dependency features ([#1453](https://github.com/mergemint-mint/mergemint-contracts/issues/1453)) ([7bf8063](https://github.com/mergemint-mint/mergemint-contracts/commit/7bf8063b7391a9c4c6b8d755b325c785f13decf4))

## [0.2.0](https://github.com/mergemint-mint/mergemint-contracts/compare/backend-v0.1.0...backend-v0.2.0) (2026-12-17)


### Added

* add glossary, mdBook docs, CSP, and security headers ([4b11961](https://github.com/mergemint-mint/mergemint-contracts/commit/4b11961a971dac7dfbb403509f39feb169cbe2e7))
* **backend:** add indexer reliability features ([f3f158b](https://github.com/mergemint-mint/mergemint-contracts/commit/f3f158b23ba68690c93ad8852040ca4ce513bd12))
* **backend:** add security headers middleware ([698ce41](https://github.com/mergemint-mint/mergemint-contracts/commit/698ce41e146d20b6e6bf930f129880d37cd4889c)), closes [#1115](https://github.com/mergemint-mint/mergemint-contracts/issues/1115)
* **backend:** resolve transaction and webhook issues ([3f84bbc](https://github.com/mergemint-mint/mergemint-contracts/commit/3f84bbcdff5273f2a2aaf9b0daa3c1176774288c))


### Fixed

* [#1274](https://github.com/mergemint-mint/mergemint-contracts/issues/1274) Reconcile `description` length validation parity between `mer ([e1e743d](https://github.com/mergemint-mint/mergemint-contracts/commit/e1e743d4929eb1e524cb741b900370730f08dea9))
* [#1275](https://github.com/mergemint-mint/mergemint-contracts/issues/1275) Harden full-text search, sort parameters, and cursor decoding ([396c60f](https://github.com/mergemint-mint/mergemint-contracts/commit/396c60f7cfff4dcf8140764225b589d98b6cb2f9))
* [#1276](https://github.com/mergemint-mint/mergemint-contracts/issues/1276) Add Prometheus metrics for indexer decode failures, webhook d ([31a9ee9](https://github.com/mergemint-mint/mergemint-contracts/commit/31a9ee9192967d0755575a17b135d7103b1fb7db))
* [#1277](https://github.com/mergemint-mint/mergemint-contracts/issues/1277) Enforce OpenAPI snapshot drift check and contract-to-backend ([4d5e882](https://github.com/mergemint-mint/mergemint-contracts/commit/4d5e882c0c5fd013d583717a84b4dd400be75eda))
* **backend:** bound webhook error response body reads ([57c457b](https://github.com/mergemint-mint/mergemint-contracts/commit/57c457b2c56dccec450f42a5c047689a70c11a9d)), closes [#1265](https://github.com/mergemint-mint/mergemint-contracts/issues/1265)
* **backend:** bound webhook error response body reads ([#1265](https://github.com/mergemint-mint/mergemint-contracts/issues/1265)) ([f008cac](https://github.com/mergemint-mint/mergemint-contracts/commit/f008cacbe50f1505bf5dc3ff2b17bd334f0d6924))
* **backend:** recover stale webhook delivery leases ([944b2d2](https://github.com/mergemint-mint/mergemint-contracts/commit/944b2d2aa50e2874721cb35fab227344f8f8b862))
* **backend:** restore truncated db.rs and missing sha2 import ([748680e](https://github.com/mergemint-mint/mergemint-contracts/commit/748680e7c42774264fe7dc9d721dc89c4fdd4014))
* **backend:** stop deadline reminder error spam on idle SSE channel ([b151a1b](https://github.com/mergemint-mint/mergemint-contracts/commit/b151a1b5b2a4656bfe656d763a2e6856f9c831d8))
* **backend:** stop deadline reminder error spam on idle SSE channel ([dcda91d](https://github.com/mergemint-mint/mergemint-contracts/commit/dcda91dd8fb892c082940a1e6b10f159268d9b57))
* **ci:** add make/libsodium build deps to backend Docker image ([e395452](https://github.com/mergemint-mint/mergemint-contracts/commit/e395452bfa8f8c517e67844fccbe3d6a8517fd06))
* **ci:** clear backend cargo-deny advisories and licenses ([c5e9eb3](https://github.com/mergemint-mint/mergemint-contracts/commit/c5e9eb3d1686e384938e67b88c46fc824741dc9b))
* **ci:** install libssl-dev in backend Docker build ([1f5f10f](https://github.com/mergemint-mint/mergemint-contracts/commit/1f5f10f7bc49c69bb7f51b716089b0d4495505e2))
* **ci:** relax second rate-limiter stress assertion under coverage ([5a0642f](https://github.com/mergemint-mint/mergemint-contracts/commit/5a0642f87092bebfc65c593e2daa781579fc0a02))
* **ci:** repair failing workflow checks ([93c7d2d](https://github.com/mergemint-mint/mergemint-contracts/commit/93c7d2d442ebb907796181d3743f753b9e695c6f))
* **ci:** resolve license, sdk test, size-limit and docker build failures ([7eb25bd](https://github.com/mergemint-mint/mergemint-contracts/commit/7eb25bdcfa772401196e7cb0d658b5ed679b245f))
* **ci:** update openapi snapshot for MIT license metadata ([7298fbb](https://github.com/mergemint-mint/mergemint-contracts/commit/7298fbb945a52bf5fe6f91e0c0d8fd96ca05757f))
* **deadline-reminders:** stop error spam on idle SSE channel ([9db2a11](https://github.com/mergemint-mint/mergemint-contracts/commit/9db2a11abe92ae6a29c1cd9daca015247cb2a6d5))
* **idempotency:** add RAII guard and TTL eviction for idempotency keys ([#1262](https://github.com/mergemint-mint/mergemint-contracts/issues/1262)) ([ddef25a](https://github.com/mergemint-mint/mergemint-contracts/commit/ddef25ad1d3d133c85a35c3be6d84b52236e6793))
* **idempotency:** add RAII guard and TTL eviction for idempotency keys ([#1262](https://github.com/mergemint-mint/mergemint-contracts/issues/1262)) ([c885796](https://github.com/mergemint-mint/mergemint-contracts/commit/c885796ca3bd85be1ec805045477752e2e116fc5))
* **idempotency:** shared Postgres idempotency store ([#1263](https://github.com/mergemint-mint/mergemint-contracts/issues/1263)) ([9823819](https://github.com/mergemint-mint/mergemint-contracts/commit/9823819f38b393c941014d7badf529c2fc30cc6c))
* **indexer:** implement genuine Soroban XDR tuple decoding ([#1259](https://github.com/mergemint-mint/mergemint-contracts/issues/1259)) ([c0eebab](https://github.com/mergemint-mint/mergemint-contracts/commit/c0eebaba2b118632fd0e5e8b568fcd534874f54a))
* **indexer:** implement genuine Soroban XDR tuple decoding ([#1259](https://github.com/mergemint-mint/mergemint-contracts/issues/1259)) ([1b68e2a](https://github.com/mergemint-mint/mergemint-contracts/commit/1b68e2a1cd033afa0a8b2d9d689bac3d37ac1efa))
* **indexer:** index all missing Soroban contract events ([#1258](https://github.com/mergemint-mint/mergemint-contracts/issues/1258)) ([06d2fd7](https://github.com/mergemint-mint/mergemint-contracts/commit/06d2fd798990b45da0b14ec505df2c29f0f386cb))
* **indexer:** index all missing Soroban contract events ([#1258](https://github.com/mergemint-mint/mergemint-contracts/issues/1258)) ([ca47699](https://github.com/mergemint-mint/mergemint-contracts/commit/ca476994d6d40f90d8acecf0513fa8736eabb744))
* **migrations:** resolve duplicate SQL migration version prefixes ([#1260](https://github.com/mergemint-mint/mergemint-contracts/issues/1260)) ([b12020b](https://github.com/mergemint-mint/mergemint-contracts/commit/b12020beb56e8b3099e75cd18eb425a46d895328))
* **migrations:** resolve duplicate SQL migration version prefixes ([#1260](https://github.com/mergemint-mint/mergemint-contracts/issues/1260)) ([c832900](https://github.com/mergemint-mint/mergemint-contracts/commit/c83290025897862b32918a6a46d01cce8d1744b4))
* **rate-limit:** add bounded capacity and TTL eviction to prevent OOM DoS ([#1261](https://github.com/mergemint-mint/mergemint-contracts/issues/1261)) ([19a71f1](https://github.com/mergemint-mint/mergemint-contracts/commit/19a71f198cc35e177117522705b1ac2b750f46b6))
* **rate-limit:** add bounded capacity and TTL eviction to prevent OOM DoS ([#1261](https://github.com/mergemint-mint/mergemint-contracts/issues/1261)) ([fac4808](https://github.com/mergemint-mint/mergemint-contracts/commit/fac4808ed42cc5536721e090710d001849363a34))

## [Unreleased]

### Added
- Security headers on every response: `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: no-referrer` and `X-Frame-Options: DENY`.
  `Strict-Transport-Security` is sent only when `HSTS_ENABLED=true`
  (`HSTS_MAX_AGE_SECS`, `HSTS_INCLUDE_SUBDOMAINS`). (#1115)
- `GET /api/v1/bounties/assignee/{address}` — paginated list of bounties where
  `address` is recorded as an assignee in the `assignees` join table. Symmetric
  counterpart to the existing `bounties_by_creator` query. (#481)
- `GET /api/v1/bounties/stream` — Server-Sent Events channel that broadcasts a
  bounty ID whenever `refresh_bounty` completes in the indexer. Clients receive
  `bounty_updated` events without polling. (#482)

### Security
- Webhook target URLs that resolve to private, loopback, link-local or cloud
  metadata addresses are refused at registration (`400`) and again at every
  delivery, through a DNS resolver that checks each address before
  connecting. This blocks DNS rebinding. Webhook requests no longer follow
  redirects or use proxies. `WEBHOOK_ALLOW_PRIVATE_TARGETS=true` allows
  private targets for local development. (#1116)
- `GET /bounties/stream` caps concurrent connections per client IP
  (`SSE_MAX_CONNECTIONS_PER_IP`, default 32) and in total
  (`SSE_MAX_CONNECTIONS`, default 1024), and returns `429` with `Retry-After`
  over a cap. `SSE_TRUST_X_FORWARDED_FOR=true` keys the per-IP cap on
  `X-Forwarded-For` behind a trusted proxy. New metrics:
  `mergemint_sse_active_connections` (gauge) and
  `mergemint_sse_rejected_connections_total{reason}` (counter). (#1118)

### Changed
- All stable endpoints now live under the `/api/v1/` prefix. Unprefixed
  `/api/*` paths remain as deprecated aliases and will be removed in a future
  minor release. (#483)

---

## [0.1.0] — 2026-07-01 (initial backfill)

### `/api/tx/*` route inventory

The following nine transaction-building routes were present at the initial
commit of `mergemint-backend`. All routes accept `Content-Type: application/json`
and return `application/json`.

#### `POST /api/tx/create-bounty`

Builds and returns a signed XDR envelope for creating a new on-chain bounty.

**Request**
```json
{
  "creator":     "<Stellar address>",
  "title":       "string (max 64 chars)",
  "description": "string (max 512 chars)",
  "reward":      "string (stroops)",
  "token":       "<Stellar asset code or contract ID>"
}
```

**Response** `200 OK`
```json
{ "xdr": "<base64-encoded TransactionEnvelope>" }
```

**Errors**
- `400` — missing or invalid field
- `422` — reward below on-chain minimum

---

#### `POST /api/tx/claim-bounty`

Builds the claim transaction for an open bounty.

**Request**
```json
{
  "bountyId": "<uuid>",
  "claimer":  "<Stellar address>"
}
```

**Response** `200 OK`
```json
{ "xdr": "<base64-encoded TransactionEnvelope>" }
```

**Errors**
- `404` — bounty not found
- `409` — bounty is not in `open` state

---

#### `POST /api/tx/submit-work`

Marks work as submitted for a claimed bounty.

**Request**
```json
{
  "bountyId":    "<uuid>",
  "contributor": "<Stellar address>",
  "workUrl":     "string (HTTPS URL)"
}
```

**Response** `200 OK`
```json
{ "xdr": "<base64-encoded TransactionEnvelope>" }
```

---

#### `POST /api/tx/approve-work`

Creator approves submitted work, triggering reward release.

**Request**
```json
{
  "bountyId": "<uuid>",
  "creator":  "<Stellar address>"
}
```

**Response** `200 OK`
```json
{ "xdr": "<base64-encoded TransactionEnvelope>" }
```

---

#### `POST /api/tx/reject-work`

Creator rejects submitted work, returning the bounty to `open`.

**Request**
```json
{
  "bountyId": "<uuid>",
  "creator":  "<Stellar address>",
  "reason":   "string (optional)"
}
```

**Response** `200 OK`
```json
{ "xdr": "<base64-encoded TransactionEnvelope>" }
```

---

#### `POST /api/tx/raise-dispute`

Either party raises a dispute on a bounty in `claimed` or `work_submitted` state.

**Request**
```json
{
  "bountyId":  "<uuid>",
  "initiator": "<Stellar address>",
  "reason":    "string"
}
```

**Response** `200 OK`
```json
{ "xdr": "<base64-encoded TransactionEnvelope>" }
```

---

#### `POST /api/tx/resolve-dispute`

Platform arbitrator resolves a disputed bounty.

**Request**
```json
{
  "bountyId":   "<uuid>",
  "arbitrator": "<Stellar address>",
  "resolution": "creator | contributor | split",
  "splitBps":   "number (0–10000, only when resolution=split)"
}
```

**Response** `200 OK`
```json
{ "xdr": "<base64-encoded TransactionEnvelope>" }
```

---

#### `POST /api/tx/cancel-bounty`

Creator cancels an open bounty and recovers the escrowed reward.

**Request**
```json
{
  "bountyId": "<uuid>",
  "creator":  "<Stellar address>"
}
```

**Response** `200 OK`
```json
{ "xdr": "<base64-encoded TransactionEnvelope>" }
```

---

#### `POST /api/tx/refresh-bounty`

Syncs the on-chain bounty state into the database. Called by the indexer after
detecting a relevant Soroban event. Also fires the SSE broadcast (see
`/api/v1/bounties/stream`).

**Request**
```json
{
  "bountyId":       "<uuid>",
  "ledger":         "number",
  "contractEvents": ["<base64 XDR event>"]
}
```

**Response** `200 OK`
```json
{ "ok": true, "bountyId": "<uuid>" }
```

---

[Unreleased]: https://github.com/mergemint-mint/mergemint-contracts/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/mergemint-mint/mergemint-contracts/releases/tag/v0.1.0
