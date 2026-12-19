# Versioning Policy

This project follows [Semantic Versioning 2.0.0](https://semver.org/spec/v2.0.0.html).
All notable changes are recorded in [CHANGELOG.md](https://github.com/mergemint-mint/mergemint-contracts/blob/main/CHANGELOG.md).

## Version Format

```
MAJOR.MINOR.PATCH
```

## Bump Rules

### MAJOR — breaking contract interface change

Increment the major version when a change breaks on-chain compatibility or requires
client-side migration. Examples:

- Removing or renaming a public contract function (`create_bounty`, `claim_bounty`, etc.)
- Changing the argument list or return type of any public function
- Changing the storage key layout in a way that invalidates existing ledger entries
- Changing the meaning of an event field (e.g. renaming a topic symbol)
- Dropping support for a previously valid status value or resolution symbol

### MINOR — backwards-compatible feature addition

Increment the minor version when new functionality is added without breaking existing
clients. Examples:

- Adding a new public contract function
- Adding an optional parameter with a default that preserves existing behaviour
- Adding a new event type that existing clients can safely ignore
- Adding a new error variant that existing clients do not need to handle
- Introducing a new storage key that does not affect reads of existing keys

### PATCH — backwards-compatible bug fix or internal improvement

Increment the patch version for fixes and refactors that do not affect the public
interface. Examples:

- Fixing incorrect payout arithmetic without changing function signatures
- Improving error messages (the message string is not part of the public interface)
- Refactoring internal helpers with no observable behaviour change
- Updating documentation or comments only
- Dependency version bumps with no API impact

## Contract Interface Changes

The public interface of this contract is defined by the functions exposed through
`#[contractimpl]` in `src/contract/mutations.rs` and `src/contract/queries.rs`.

Any change to those signatures — argument types, return types, function names — is
a **breaking change** and requires a MAJOR bump. Storage layout changes that prevent
existing data from being read correctly also require a MAJOR bump.

## Contract Version Query

The contract exposes a cheap `version(env) -> String` query in
`src/contract/queries.rs` that returns the deployed contract version as a semver
string. The value is sourced from a single constant (`CONTRACT_VERSION`) so the
contract, the SDK and the docs cannot drift apart.

Clients (frontend, SDK, backend indexer) should call `version()` on startup and
compare the result against the version they were built for, warning the user when
they are pointed at an unexpected contract version instead of surfacing a
confusing runtime error later.

### Bumping the version

Version bumps are automated by release-please (see [Automated releases](#automated-releases)).
When a contract release PR is merged, release-please updates **both**:

1. `CONTRACT_VERSION` in `src/contract/queries.rs` — the value returned by `version()`.
   The line carries a `// x-release-please-version` marker; do not remove it.
2. `version` in the root `Cargo.toml` (and `Cargo.lock`).

The bump size comes from the commit types since the last release, following the bump
rules above. Do not edit these versions by hand.

## Automated releases

Releases are cut by [release-please](https://github.com/googleapis/release-please)
from [Conventional Commits](https://www.conventionalcommits.org/) on `main`. The
workflow is [`.github/workflows/release-please.yml`](https://github.com/mergemint-mint/mergemint-contracts/blob/main/.github/workflows/release-please.yml);
its configuration lives in [`release-please-config.json`](https://github.com/mergemint-mint/mergemint-contracts/blob/main/release-please-config.json)
and the current versions in [`.release-please-manifest.json`](https://github.com/mergemint-mint/mergemint-contracts/blob/main/.release-please-manifest.json).

### Components

Each component has its own version, changelog, tag and release PR:

| Component  | Path                 | Release type | Tag               | Changelog                                                             |
| ---------- | -------------------- | ------------ | ----------------- | --------------------------------------------------------------------- |
| `contract` | `.` (root crate)     | `rust`       | `contract-vX.Y.Z` | [`CHANGELOG.md`](https://github.com/mergemint-mint/mergemint-contracts/blob/main/CHANGELOG.md)                                     |
| `backend`  | `mergemint-backend/` | `rust`       | `backend-vX.Y.Z`  | [`mergemint-backend/CHANGELOG.md`](https://github.com/mergemint-mint/mergemint-contracts/blob/main/mergemint-backend/CHANGELOG.md) |
| `sdk`      | `sdk/`               | `node`       | `sdk-vX.Y.Z`      | `sdk/CHANGELOG.md` (created on the first SDK release)                 |

A commit belongs to a component when it touches files under that component's path.
The `contract` component ignores `sdk/`, `mergemint-backend/`, `backend/`, the
frontends, `docs/` and `.github/`.

### How a release happens

1. Pull requests land on `main` with conventional commit messages (enforced by the
   `commitlint` and `Lint PR Title` workflows).
2. On each push to `main`, release-please opens or updates one release PR per
   component with changes, titled `chore(<component>): release X.Y.Z`. The PR
   bumps the version and adds a changelog entry.
3. A maintainer reviews the PR — the changelog text can be edited in the PR — and
   merges it.
4. release-please tags the merge commit (`<component>-vX.Y.Z`) and creates a GitHub
   release with the same notes.
5. For an `sdk` release, the workflow then calls
   [`sdk-publish.yml`](https://github.com/mergemint-mint/mergemint-contracts/blob/main/.github/workflows/sdk-publish.yml), which checks the tag
   matches `sdk/package.json` and publishes `@mergemint/sdk` to npm. Pushing an
   `sdk-v*` tag by hand still triggers the same publish.

### Commit types and changelog sections

| Commit type                                        | Changelog section  | Version bump      |
| -------------------------------------------------- | ------------------ | ----------------- |
| `feat`                                             | Added              | MINOR             |
| `fix`                                              | Fixed              | PATCH             |
| `perf`, `refactor`                                 | Changed            | PATCH             |
| `revert`                                           | Reverted           | PATCH             |
| `docs`, `style`, `test`, `chore`                   | hidden             | none on their own |
| `!` after the type, or a `BREAKING CHANGE:` footer | listed as breaking | MAJOR             |

While a component is below `1.0.0`, breaking changes bump MINOR instead of MAJOR.

Use the `!` marker or a `BREAKING CHANGE:` footer for every change listed under
[Contract Interface Changes](#contract-interface-changes), for example:

```
feat(contract)!: rename claim_bounty to claim

BREAKING CHANGE: clients must call `claim` instead of `claim_bounty`.
```

To force a specific version, add a `Release-As: X.Y.Z` footer to a commit.

### Dry run

Run the **Release Please** workflow manually (Actions → Release Please → Run
workflow) with `dry-run` checked. It prints the release PRs and changelogs it would
create without opening PRs or tags. Use this on a fork to check changes to the
configuration.

### Tokens and secrets

- `GITHUB_TOKEN` is enough to open release PRs and create tags. CI does not run on
  PRs opened by `GITHUB_TOKEN`; to get CI on release PRs, add a `RELEASE_PLEASE_TOKEN`
  secret (a fine-grained PAT with contents and pull-request write access) and the
  workflow will use it instead.
- `NPM_TOKEN` is required for the SDK publish.

## On-chain Contract Upgrades

This section covers upgrading a deployed MergeMint contract, as opposed to bumping the SDK or release version above. The pause flag, admin roles and the planned WASM upgrade option are described in [pause-upgrade-strategy.md](pause-upgrade-strategy.md); storage layout changes are described in [migration.md](migration.md).

> **Note to maintainers:** at the time of writing, Phase 2 (WASM upgrade) in the strategy doc is not started and no `upgrade` entrypoint exists in `src/contract/`. The steps below describe the intended procedure and use the standard Soroban `stellar contract` tooling; adjust them once the upgrade entrypoint lands.

### Safe upgrade steps

1. **Build and hash the candidate WASM.** Build a reproducible release WASM and record its SHA-256. Confirm the `interface-check` CI gate passed so the public ABI is compatible, and that `version()` will match the new `contract` release (see [Contract Version Query](#contract-version-query)).
2. **Dry-run simulation.** Simulate the upgrade transaction against a fork or testnet copy of the production state (`stellar contract invoke ... --send=no`, or a simulated RPC `simulateTransaction`). Check that the simulation succeeds, the resource and fee estimates are within budget, and `upgrade_compat_tests` pass for the previous storage layout.
3. **Pause.** Have the admin call `pause` so no mutating entrypoint runs while state is changing. `pause`, `unpause`, `transfer_admin` and `accept_admin` remain callable while paused.
4. **Admin approval.** Upload the WASM (`stellar contract upload`) and have the admin account (the same one that bootstraps via `init_admin`) sign the upgrade. If the admin is a multisig, collect all required signatures before submission. Record the WASM hash and transaction hash in the release notes.
5. **Run migrations.** If the release changes storage, call `migrate_legacy_indexes` as admin. It is bounded and idempotent, so repeat the call with the same `max_entries` until it reports nothing left to drain (see [migration.md](migration.md#migrate_legacy_indexes--migrating-legacy-index-blobs)).
6. **Verify post-upgrade.** Check that `version()` returns the new version, `is_paused()` is `true`, existing bounties read back correctly, status and open-bounty index counts match pre-upgrade values, and the escrow token balance still equals the sum of unpaid rewards ([escrow invariant](escrow-implementation-plan.md#token-balance-invariant)).
7. **Unpause.** Call `unpause` and run a smoke test (create, claim and cancel a small bounty on a throwaway account).

### Rollback

If the WASM fails validation at any step, keep the contract paused and do not unpause.

- **Before the upgrade is submitted** (failed simulation or hash mismatch): discard the candidate WASM and abort. No on-chain change has occurred.
- **After the upgrade but before migration**: submit a second upgrade pointing back to the previous WASM hash, which remains installed on the ledger. Re-run the verification checklist.
- **After a partial or failed migration**: because `migrate_legacy_indexes` is idempotent and does not delete legacy keys until fully drained, roll back the WASM first and re-run the migration after the fix.
- Announce the incident per [runbook.md](runbook.md), and only call `unpause` once verification passes on the restored WASM.


## Changelog Discipline

Changelog entries are generated from commit messages, so the commit (or squashed
PR title) is the changelog entry. Write it for the people who read the changelog:
name the function, endpoint or SDK method that changed.

Hand-written notes under `## [Unreleased]` are no longer required. release-please
inserts each new release above the existing `## [Unreleased]` heading; on the first
automated release of each component, move any notes still listed there into the
release PR's changelog entry and delete the `[Unreleased]` section.

## Current Version

The current version of each component is recorded in
[`.release-please-manifest.json`](https://github.com/mergemint-mint/mergemint-contracts/blob/main/.release-please-manifest.json). The value returned
by the on-chain `version()` query must always match the latest `contract` release in
[CHANGELOG.md](https://github.com/mergemint-mint/mergemint-contracts/blob/main/CHANGELOG.md); release-please keeps the two in step.
