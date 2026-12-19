# Migration Guide

This document has two parts:

- **[Part 1 — v2 migration for SDK consumers](#part-1--v2-migration-for-sdk-consumers)**: what changes in your code when you upgrade `@mergemint/sdk` and the contract to v2, with before/after snippets for each breaking change.
- **[Part 2 — Storage migration strategy](#part-2--storage-migration-strategy)**: how contract maintainers evolve `#[contracttype]` storage layouts without breaking existing ledger entries.

---

## Part 1 — v2 migration for SDK consumers

v2 is a **MAJOR** release under [versioning.md](versioning.md). It contains the breaking changes listed below. Deal with each one in order; none of them need storage migration for existing bounties.

| # | Change | Who is affected | Status |
| - | ------ | --------------- | ------ |
| 1 | [Paginated list queries](#1-paginated-list-queries) | Anyone listing bounties | Contract: **shipped**. SDK: v2 |
| 2 | [Batched bounty metadata](#2-batched-bounty-metadata-get_bounty_meta--get_bounty_metas) | Anyone reading titles/descriptions | Contract: **shipped**. SDK: v2 |
| 3 | [Numeric contract error codes](#3-numeric-contract-error-codes) | Anyone matching on error messages | Contract + SDK: v2 |

> **Heads-up for v1 SDK users:** changes 1 and 2 are already live in the contract. v1's `getOpenBounties()` and `getBountyMeta()` call the old entrypoint shapes, so against a current deployment they fail simulation and quietly return `[]` / `null`. If your bounty list looks empty, this is why. Upgrade to v2.

### Quick checklist

- [ ] Bump `@mergemint/sdk` to `^2.0.0`.
- [ ] Replace every `getOpenBounties()` call with the paginated form and loop on `nextCursor`.
- [ ] Replace `getBountyMeta(id)` with `getBountyMetas([ids])`.
- [ ] Replace string matching on `"Simulation failed: …"` messages with `ContractErrorCode` checks.
- [ ] If you call the contract directly (Rust client, `stellar contract invoke`, custom XDR), apply the raw-contract changes shown under each section too.
- [ ] Run your test suite against testnet before switching mainnet traffic.

---

### 1. Paginated list queries

**Why:** returning every open bounty in one call grows without limit and eventually exceeds Soroban's per-invocation CPU/read budget. List queries now return at most 50 IDs per call plus a cursor for the next page.

**Contract entrypoints affected:**

| Entrypoint | v1 | v2 |
| ---------- | -- | -- |
| `get_open_bounties` | `() -> Vec<BountyId>` | `(cursor: Option<u32>, limit: u32) -> (Vec<BountyId>, Option<u32>)` |
| `get_bounties_by_status` | `(status) -> Vec<BountyId>` | `(status, cursor: Option<u32>, limit: u32) -> (Vec<BountyId>, Option<u32>)` |
| `get_bounties_by_creator` | `(creator) -> Vec<BountyId>` | `(creator, cursor: Option<u32>, limit: u32) -> (Vec<BountyId>, Option<u32>)` |
| `get_open_bounties_paged` | — | `(offset: u32, limit: u32) -> Vec<BountyId>` (legacy helper, prefer the cursor form) |

`limit` is capped at 50; `0` or anything above 50 is treated as 50. `cursor: None` starts at the beginning. The returned cursor is `None` once the list is exhausted. `get_open_bounties_count()` and `get_status_count(status)` give totals if you need to render page numbers.

**SDK: before (v1)**

```ts
import { MergeMintSDK, TESTNET, createNetworkConfig } from "@mergemint/sdk";

const sdk = new MergeMintSDK(createNetworkConfig(TESTNET, CONTRACT_ID));

// Returned every open bounty ID in one call.
const ids: string[] = await sdk.getOpenBounties();
render(ids);
```

**SDK: after (v2)**

```ts
import { MergeMintSDK, TESTNET, createNetworkConfig, type Page } from "@mergemint/sdk";

const sdk = new MergeMintSDK(createNetworkConfig(TESTNET, CONTRACT_ID));

// One page (e.g. for an infinite-scroll list):
const first: Page<string> = await sdk.getOpenBounties({ limit: 20 });
render(first.items);
if (first.nextCursor !== null) {
  const second = await sdk.getOpenBounties({ cursor: first.nextCursor, limit: 20 });
  render(second.items);
}

// Every page (e.g. for a background job). Prefer paging in UIs.
const all: string[] = [];
let cursor: number | null = null;
do {
  const page: Page<string> = await sdk.getOpenBounties({ cursor, limit: 50 });
  all.push(...page.items);
  cursor = page.nextCursor;
} while (cursor !== null);

// The same shape applies to the new status/creator queries:
const disputed = await sdk.getBountiesByStatus("disputed", { limit: 20 });
const mine = await sdk.getBountiesByCreator(MY_ADDRESS, { cursor: null, limit: 20 });
```

`Page<T>` is `{ items: T[]; nextCursor: number | null }`. Both option fields are optional: `cursor` defaults to `null` (first page) and `limit` to `50`.

**Raw contract: before / after (`stellar contract invoke`)**

```bash
# before
stellar contract invoke --id $CONTRACT_ID --network testnet --source-account me --send=no \
  -- get_open_bounties

# after: first page, then pass the returned cursor back in
stellar contract invoke --id $CONTRACT_ID --network testnet --source-account me --send=no \
  -- get_open_bounties --limit 20
stellar contract invoke --id $CONTRACT_ID --network testnet --source-account me --send=no \
  -- get_open_bounties --cursor 20 --limit 20
```

**Raw contract: before / after (Rust client)**

```rust
// before
let ids: Vec<BytesN<32>> = client.get_open_bounties();

// after
let mut cursor: Option<u32> = None;
loop {
    let (ids, next) = client.get_open_bounties(&cursor, &50);
    for id in ids.iter() { /* ... */ }
    match next {
        Some(c) => cursor = Some(c),
        None => break,
    }
}
```

> Cursors are offsets into a live index. If bounties open or close between calls, a page can skip or repeat an ID. De-duplicate by ID if exact results matter.

---

### 2. Batched bounty metadata (`get_bounty_meta` → `get_bounty_metas`)

**Why:** list views needed one RPC round-trip per bounty to show titles. The single-ID entrypoint has been replaced by a batched one that returns results in the same order as the input.

**SDK: before (v1)**

```ts
const meta = await sdk.getBountyMeta(bountyId);
if (meta) console.log(meta.title);

// N round-trips for a list
const metas = await Promise.all(ids.map((id) => sdk.getBountyMeta(id)));
```

**SDK: after (v2)**

```ts
const [meta] = await sdk.getBountyMetas([bountyId]);
if (meta) console.log(meta.title);

// One round-trip for a whole page; result[i] corresponds to ids[i]
const page = await sdk.getOpenBounties({ limit: 20 });
const metas: Array<BountyMeta | null> = await sdk.getBountyMetas(page.items);
page.items.forEach((id, i) => render(id, metas[i]?.title ?? "(untitled)"));
```

**Raw contract**

```rust
// before
let meta: Option<BountyMeta> = client.get_bounty_meta(&id);

// after
let metas: Vec<Option<BountyMeta>> = client.get_bounty_metas(&vec![&env, id]);
```

---

### 3. Numeric contract error codes

**Why:** v1 aborts with a `panic!("<message>")`. To the caller that surfaces as an unstructured host error, so integrators had to string-match on English messages that could change in any release. v2 declares `ContractError` with `#[contracterror]` and aborts with `panic_with_error!`. Each failure then carries a **stable numeric code** that you can match on.

**Contract: before / after**

```rust
// before (v1): src/errors.rs
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum ContractError {
    BountyNotFound,
    BountyAlreadyAssigned,
    // ...
}

pub fn fail(e: ContractError) -> ! {
    panic!("{}", message(e))
}

// after (v2)
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum ContractError {
    BountyNotFound = 1,
    BountyAlreadyAssigned = 2,
    // ... see table below; codes are append-only and never reused
}

pub fn fail(env: &Env, e: ContractError) -> ! {
    panic_with_error!(env, e)
}
```

**SDK: before (v1)**

```ts
try {
  const xdr = await sdk.claimBounty(contributor, bountyId, contributor);
  await signAndSubmit(xdr);
} catch (err) {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes("bounty already assigned")) {
    showToast("Someone beat you to it.");
  } else if (msg.includes("contributor reputation is too low")) {
    showToast("You need more reputation to claim this bounty.");
  } else {
    throw err;
  }
}
```

**SDK: after (v2)**

```ts
import { ContractErrorCode, MergeMintContractError } from "@mergemint/sdk";

try {
  const xdr = await sdk.claimBounty(contributor, bountyId, contributor);
  await signAndSubmit(xdr);
} catch (err) {
  if (!(err instanceof MergeMintContractError)) throw err;

  switch (err.contractCode) {
    case ContractErrorCode.BountyAlreadyAssigned:
      showToast("Someone beat you to it.");
      break;
    case ContractErrorCode.ReputationTooLow:
      showToast("You need more reputation to claim this bounty.");
      break;
    default:
      throw err;
  }
}
```

`MergeMintContractError` extends `MergeMintSdkError` with `code === "CONTRACT_ERROR"` and a `contractCode: ContractErrorCode`. Existing `catch (e) { if (e instanceof MergeMintSdkError) … }` blocks keep working; only message matching needs updating. Errors that don't come from the contract (bad config, RPC transport failures, invalid arguments) keep their v1 `MergeMintSdkError` codes.

If you parse simulation errors yourself without the SDK, v2 contract failures appear in the diagnostic as `Error(Contract, #<code>)`:

```ts
// before
const assigned = simError.includes("bounty already assigned");

// after
const m = /Error\(Contract, #(\d+)\)/.exec(simError);
const assigned = m !== null && Number(m[1]) === ContractErrorCode.BountyAlreadyAssigned;
```

**Rust tests: before / after**

```rust
// before
#[test]
#[should_panic(expected = "bounty not found")]
fn claim_missing_bounty() {
    client.claim_bounty(&contributor, &missing_id);
}

// after
#[test]
fn claim_missing_bounty() {
    assert_eq!(
        client.try_claim_bounty(&contributor, &missing_id),
        Err(Ok(ContractError::BountyNotFound))
    );
}
```

**Error code reference**

Codes follow the declaration order of `ContractError` in `src/errors.rs`. They are **append-only**: new errors get the next free number, and removed errors keep their number reserved.

| Code | `ContractError` variant | v1 panic message |
| ---: | ----------------------- | ---------------- |
| 1 | `BountyNotFound` | `"bounty not found"` |
| 2 | `BountyAlreadyAssigned` | `"bounty already assigned"` |
| 3 | `AlreadyClaimed` | `"bounty already claimed by contributor"` |
| 4 | `BountyNotOpen` | `"bounty not open"` |
| 5 | `BountyNotInProgress` | `"bounty is not in progress"` |
| 6 | `BountyHasNoAssignee` | `"bounty has no assignee"` |
| 7 | `RewardMustBePositive` | `"reward_amount must be positive"` |
| 8 | `RewardBelowMinimum` | `"reward_amount is below the minimum allowed"` |
| 9 | `NotBountyCreator` | `"not bounty creator"` |
| 10 | `VerifierCannotBeAssignee` | `"verifier cannot be the assignee"` |
| 11 | `CreatorCannotClaim` | `"creator cannot claim"` |
| 12 | `ContributorHasActiveClaim` | `"contributor already has an active claim"` |
| 13 | `BountyIsDisputed` | `"bounty is disputed"` |
| 14 | `BountyDeadlinePassed` | `"bounty deadline passed"` |
| 15 | `BountyNoDeadline` | `"bounty has no deadline"` |
| 16 | `DeadlineNotPassed` | `"deadline has not passed"` |
| 17 | `ReputationTooLow` | `"contributor reputation is too low"` |
| 18 | `TooManyTags` | `"too many tags"` |
| 19 | `MaxAssigneesMustBePositive` | `"max_assignees must be at least 1"` |
| 20 | `OnlyCreatorOrAssigneeCanDispute` | `"only creator or assignee can raise dispute"` |
| 21 | `VerifierNotAuthorized` | `"verifier is not in the required verifiers list"` |
| 22 | `AlreadyApproved` | `"verifier has already approved this bounty"` |
| 23 | `BountyNotDisputed` | `"bounty is not in disputed status"` |
| 24 | `NotArbitrator` | `"caller is not authorized to resolve this dispute"` |
| 25 | `ApprovalThresholdExceedsVerifiers` | `"approval_threshold cannot exceed the number of required_verifiers"` |
| 26 | `InvalidRewardToken` | `"invalid reward_token address"` |
| 27 | `InvalidStatus` | `"invalid bounty status"` |
| 28 | `InvalidTag` | `"invalid bounty tag"` |
| 29 | `InvalidResolution` | `"resolution must be 'complete' or 'cancel'"` |
| 30 | `MilestoneAlreadyCompleted` | `"milestone is already completed"` |
| 31 | `NotAllMilestonesCompleted` | `"not all milestones are completed"` |
| 32 | `InvalidMilestoneIndex` | `"invalid milestone index"` |
| 33 | `MilestoneRewardsMismatch` | `"milestone rewards do not sum to reward_amount"` |
| 34 | `RewardAmountOverflow` | `"reward amount arithmetic overflow"` |
| 35 | `MetadataEmpty` | `"metadata must not be empty"` |

---

### Testing your migration

1. Point a branch of your integration at a testnet deployment of the v2 contract.
2. Run your happy paths (list → view → claim → complete) and at least one expected failure per error you handle (e.g. claim an already-claimed bounty) to confirm your `ContractErrorCode` branches fire.
3. For list views, create more than 50 bounties on testnet (or pass a small `limit`) to make sure your code follows `nextCursor` past the first page.

---

## Part 2 — Storage migration strategy

Soroban persistent storage serialises `#[contracttype]` structs to XDR at compile time. Any change to a struct's field layout — adding, removing, or reordering fields — will cause existing ledger entries to fail deserialisation. `get_bounty` and `get_contributor` will panic rather than return stale data.

This document describes the available migration strategies and the recommended approach for MergeMint.

---

### Why schema changes break storage

The `#[contracttype]` macro generates XDR encoding derived from the field declaration order. Existing ledger entries encoded against `BountyV1` cannot be decoded with `BountyV2` if their XDR layouts differ. There is no automatic schema evolution in Soroban.

---

### Option 1 — Versioned structs (recommended)

Introduce a new struct for each breaking schema version and store an enum that wraps all versions under a single `DataKey`.

```rust
#[contracttype]
pub struct BountyV1 {
    pub creator: Address,
    pub reward_amount: i128,
    // ... original fields
}

#[contracttype]
pub struct BountyV2 {
    pub creator: Address,
    pub reward_amount: i128,
    pub tags: Vec<Symbol>,   // new field
    // ... other fields
}

#[contracttype]
pub enum BountyVersioned {
    V1(BountyV1),
    V2(BountyV2),
}
```

**On read** — deserialise the enum, match on the variant, and upgrade in place before returning:

```rust
pub fn get_bounty(env: &Env, id: BytesN<32>) -> Bounty {
    let versioned: BountyVersioned = env.storage().persistent()
        .get(&DataKey::Bounty(id.clone()))
        .unwrap_or_else(|| panic!("bounty not found"));

    match versioned {
        BountyVersioned::V1(v1) => migrate_v1_to_v2(v1),
        BountyVersioned::V2(v2) => v2,
    }
}
```

**Trade-offs:**
- No downtime required; migration is lazy and happens on first access.
- Ledger entries are never invalidated — old entries coexist with new ones.
- Read functions grow more complex with each version added.
- Old variants must be retained in the enum forever (or until a full migration is complete).

---

### Option 2 — Lazy migration on read (write-back pattern)

Similar to versioned structs but the migration is persisted back to storage on every read of an old entry, so old variants are gradually eliminated without a dedicated migration transaction.

```rust
pub fn get_bounty(env: &Env, id: BytesN<32>) -> BountyV2 {
    let versioned: BountyVersioned = env.storage().persistent()
        .get(&DataKey::Bounty(id.clone()))
        .expect("bounty not found");

    let current = match versioned {
        BountyVersioned::V1(v1) => {
            let upgraded = migrate_v1_to_v2(v1);
            // Write the upgraded entry back so future reads are free.
            env.storage().persistent()
                .set(&DataKey::Bounty(id), &BountyVersioned::V2(upgraded.clone()));
            upgraded
        }
        BountyVersioned::V2(v2) => v2,
    };
    current
}
```

**Trade-offs:**
- Eliminates old variants over time without a one-shot migration transaction.
- Every read of a stale entry pays a write fee.
- The contract must remain authorised to write during normal user operations.

---

### Option 3 — One-time admin migration function

Add an admin-only function that iterates over all bounties and rewrites them under the new schema in a single transaction.

```rust
pub fn migrate_bounties(env: &Env, admin: Address, ids: Vec<BytesN<32>>) {
    admin.require_auth();
    for id in ids.iter() {
        let old: BountyV1 = env.storage().persistent()
            .get(&DataKey::Bounty(id.clone()))
            .expect("bounty not found");
        let new = migrate_v1_to_v2(old);
        env.storage().persistent()
            .set(&DataKey::Bounty(id), &BountyVersioned::V2(new));
    }
}
```

**Trade-offs:**
- Clean cut-over; no version branching in read paths after migration completes.
- Migration must be executed before the new contract version goes live.
- Soroban instruction limits constrain how many entries can be migrated per invocation; large data sets require batched calls.
- Risk of partial migration if the transaction fails mid-way.

#### `migrate_legacy_indexes` — migrating legacy index blobs

The paginated list queries (see [Part 1](#1-paginated-list-queries)) store their indexes in sharded pages (`StatusIndexPage` / `OpenBountiesPage`). Deployments that predate pagination still hold the old monolithic blobs under `DataKey::StatusIndex(Symbol)` and `DataKey::OpenBounties`. Those legacy keys are **not** read by the current code, so a deployment upgraded in place will appear to have empty status/open indexes until they are drained.

`migrate_legacy_indexes` is the admin-only entrypoint that performs this drain:

```rust
pub fn migrate_legacy_indexes(
    env: &Env,
    admin: Address,
    status: Option<Symbol>,
    max_entries: u32,
) -> u32
```

- `admin` must authorise the call (`require_admin`); any other caller aborts with `NotAdmin`.
- `status: Some(s)` migrates only the legacy `DataKey::StatusIndex(s)` blob; `None` migrates the legacy `DataKey::OpenBounties` blob.
- `max_entries` bounds how many IDs are moved in this invocation. It is clamped to an internal maximum so a single call always fits within one transaction's CPU and ledger-write budget. Pass a smaller value if you are close to the limit.
- The return value is the number of IDs migrated by this call.

**Chunking.** The legacy blob is read once, up to `max_entries` IDs are appended to the corresponding page shards, and the remaining IDs are written back to the legacy key. Repeat the call until it returns `0`; each call is a separate transaction, so the total migration cost is spread across as many invocations as needed. Because the legacy key is rewritten with the un-migrated remainder, progress is durable: a failed transaction leaves the legacy key untouched and the next call resumes from the same point.

**Idempotency and deduplication.** IDs already present in the destination shards are skipped, so re-running the entrypoint (or replaying a transaction) never produces duplicate index entries. Once the legacy blob is fully drained, the entrypoint deletes the legacy key (`DataKey::StatusIndex(s)` or `DataKey::OpenBounties`) and subsequent calls are no-ops that return `0`.

**Calling it**

```bash
# Drain the open-bounties index, 50 IDs per transaction.
stellar contract invoke --id $CONTRACT_ID --network testnet --source-account admin -- \
  migrate_legacy_indexes --admin $ADMIN --max_entries 50

# Drain a single status index (e.g. "open").
stellar contract invoke --id $CONTRACT_ID --network testnet --source-account admin -- \
  migrate_legacy_indexes --admin $ADMIN --status open --max_entries 50
```

```rust
// Loop until the legacy key is drained (returns 0).
loop {
    let moved = client.migrate_legacy_indexes(&admin, &None, &50);
    if moved == 0 {
        break;
    }
}
```

> Run the migration **before** routing user traffic to the upgraded contract, or accept that list views will be incomplete until it finishes. The migration is safe to run while the contract serves reads and writes: new bounties are written directly to the paged shards and are never added to the legacy keys.

---

### Option 4 — Contract replacement

Deploy a new contract instance, copy state via an export/import mechanism, and redirect integrators to the new address.

**Trade-offs:**
- Guarantees a clean schema with no legacy code paths.
- All integrators must update to the new contract address.
- Requires coordinated deployment across the MergeMint API, TypeScript SDK, and any third-party tools.
- Most disruptive option; suitable only for major breaking changes that cannot be handled incrementally.

---

### Recommended approach for MergeMint

**Use versioned structs (Option 1) with lazy write-back (Option 2) for incremental changes.**

- Wrap `Bounty` and `Contributor` in `BountyVersioned` / `ContributorVersioned` enums.
- Perform in-place migration on read; write the upgraded struct back to storage immediately so future reads are free.
- Reserve the admin migration function (Option 3) for cases where a large number of entries must be upgraded before a deadline (e.g., TTL pressure).
- Reserve contract replacement (Option 4) for major architectural changes only.

**Legacy index blobs.** The `StatusIndex` / `OpenBounties` → `StatusIndexPage` / `OpenBountiesPage` change is a `DataKey` rename plus a layout change, so it uses the admin migration path (Option 3). Run [`migrate_legacy_indexes`](#migrate_legacy_indexes--migrating-legacy-index-blobs) in bounded chunks until it returns `0`; the legacy keys are deleted once drained.

### Versioning policy

| Change type | Strategy |
|---|---|
| Add optional field (`Option<T>`) | Versioned struct + lazy write-back |
| Add required field | Versioned struct + lazy write-back |
| Remove field | Versioned struct (keep old field in `V_n`, drop in `V_n+1`) |
| Reorder fields | Versioned struct |
| Change field type | Versioned struct |
| Rename `DataKey` variant | Admin migration or contract replacement |
| Replace monolithic index blob with paged shards | Admin migration (`migrate_legacy_indexes`) |

### When to use `Option<T>` instead of a new struct version

If a new field is genuinely optional and `None` is a valid sentinel for "not set on old entries," adding `Option<T>` to the current struct avoids a version bump. Soroban XDR encodes `Option<T>` as a union with a presence flag, so `None` at the end of a struct is backward-compatible **only if** existing entries are regenerated with the `None` variant before the new code is deployed. In practice this means running an admin migration first; otherwise old entries still fail to deserialise.

---

### TTL considerations

Soroban persistent storage entries have a TTL. Migrated entries written back during a lazy read inherit the new TTL from the write call. Ensure that `extend_ttl` calls in `get_bounty` / `get_contributor` are applied to the migrated entry, not the stale one.

---

### Related documents

- [Architecture overview](architecture.md)
- [Event schema](event-schema.md)
- [CHANGELOG](https://github.com/mergemint-mint/mergemint-contracts/blob/main/CHANGELOG.md)

---

## Part 3 — SQL migration renumbering (#1260)

### Background

The `mergemint-backend/migrations/` directory previously contained three pairs
of files with colliding numeric version prefixes:

| Old prefix | File A | File B |
|---|---|---|
| `0002_` | `0002_create_audit_logs_table.sql` | `0002_create_webhook_subscriptions.sql` |
| `0004_` | `0004_add_bounty_full_text_search.sql` | `0004_email_notifications_and_deadline_reminders.sql` |
| `0005_` | `0005_create_reputation_history.sql` | `0005_create_webhook_deliveries.sql` |

`sqlx::migrate!` resolves migrations by their leading `NNNN_` number. A
collision causes a non-deterministic apply order or a hard failure depending on
which file the filesystem returns first.

### Renumbered files

The duplicates have been renumbered so every prefix is unique and monotonically
increasing:

| Old filename | New filename |
|---|---|
| `0001_add_bounties_indexes.sql` | `0001_add_bounties_indexes.sql` (unchanged) |
| `0002_create_audit_logs_table.sql` | `0002_create_audit_logs_table.sql` (unchanged) |
| `0002_create_webhook_subscriptions.sql` | `0003_create_webhook_subscriptions.sql` |
| `0003_add_audit_log_pagination_index.sql` | `0004_add_audit_log_pagination_index.sql` |
| `0004_add_bounty_full_text_search.sql` | `0005_add_bounty_full_text_search.sql` |
| `0004_email_notifications_and_deadline_reminders.sql` | `0006_email_notifications_and_deadline_reminders.sql` |
| `0005_create_reputation_history.sql` | `0007_create_reputation_history.sql` |
| `0005_create_webhook_deliveries.sql` | `0008_create_webhook_deliveries.sql` |
| `0006_create_indexer_state.sql` | `0009_create_indexer_state.sql` |

### Upgrading an existing database

All migrations use `CREATE TABLE IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS`
/ `ADD COLUMN IF NOT EXISTS` semantics, so re-running them against a database
that already applied the old versions is idempotent — no data is lost and no
errors are raised.

**If your database tracks applied migrations via `sqlx::migrate!`'s
`_sqlx_migrations` table**, the old entries (with the old filenames as
checksums) remain marked as applied. The renumbered files have new checksums.
To handle this:

1. **Option A — Fresh database (recommended for testnet/dev):** drop and
   recreate the database, then run `sqlx migrate run`. All migrations apply
   cleanly in the new order.

2. **Option B — Existing database (production):** manually insert rows into
   `_sqlx_migrations` for the new version numbers, copying the `checksum`
   from the old entry that had the same content. The migration SQL itself is
   unchanged — only the filename and version number differ. Alternatively,
   run `sqlx migrate run` and let the `IF NOT EXISTS` guards prevent
   duplicate object creation; sqlx will record the new versions as applied.

### CI verification

A unit test (`migration_version_prefixes_are_unique` in `db.rs`) reads the
`migrations/` directory at test time and fails if any two `.sql` files share
the same leading numeric prefix. This prevents future collisions from being
introduced.

## Part 4 — `BountySummary.reward_token` (#1220)

**Applies to:** contract versions after v0.1.0 (see `CHANGELOG.md`).

Archived summaries previously reported `env.current_contract_address()` as a placeholder
`reward_token`. They now carry the bounty's real reward token. Off-chain consumers that
cached summaries with the placeholder must discard and re-fetch them.

### Migration step

1. Treat any cached summary whose `reward_token` equals the MergeMint contract ID as stale.
2. Drop it and re-fetch via `get_bounty`.

```typescript
function isStaleSummary(summary: { reward_token: string }, contractId: string): boolean {
  return summary.reward_token === contractId;
}

for (const [id, summary] of cache.entries()) {
  if (isStaleSummary(summary, CONTRACT_ID)) {
    cache.delete(id);
    cache.set(id, await sdk.getBounty(id)); // re-fetch with the real reward token
  }
}
```
