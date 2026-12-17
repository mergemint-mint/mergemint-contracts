# ADR-0002: Typed `#[contractevent]` Macros for Contract Events

**Status:** Accepted

## Context

`src/events.rs` originally emitted events through the `env.events().publish(topics, data)` API, building each topic with `Symbol::new(env, "...")` and passing the data as an untyped tuple. Soroban SDK 29 deprecates `publish` in favour of typed `#[contractevent]` structs. The old style has three problems:

- Event shape (topic names and data fields) lives only in call sites, so it can drift without any compiler or ABI signal.
- Events are not described in the contract spec, so tooling cannot generate typed bindings for indexers and the SDK.
- The crate relied on a blanket `#![allow(dead_code, deprecated, unused_imports)]` in `src/lib.rs`, which hid real warnings.

Indexers, the backend and the SDK consume these events (see [event-schema.md](event-schema.md)), so the wire format must not change.

## Decision

Migrate `src/events.rs` to typed `#[contractevent]` structs, one per event, and keep topics and data wire-compatible with the previous `publish` calls (for example `bounty_created` keeps `(topic, creator)` as topics and `(bounty_id, reward)` as data). Each `emit_*` helper remains as a thin wrapper so call sites in `src/contract/` are unchanged. Remove the blanket `allow` attribute from `src/lib.rs` and fix the resulting dead-code warnings.

This was delivered in issue #1222 and recorded in the `CHANGELOG.md` entry "`src/events.rs` migrated from the deprecated `env.events().publish(...)` API to Soroban SDK 29's typed `#[contractevent]` macros".

> **Note to maintainers:** at the commit this ADR was written against, `src/events.rs` on `main` still showed `publish` calls, while the changelog lists the migration. Please confirm the migration has landed on `main` and adjust this ADR's status if it has not.

## Consequences

Positive:

- Event shapes are declared once as types, checked by the compiler and exported in the contract spec.
- Deprecation warnings go away and the lint suppression is removed, so new dead code is caught.
- Easier to generate typed event decoders for the SDK and backend.

Negative and risks:

- Topic and data layout is now tied to macro behaviour. A struct change (field order, renamed event, topic marker) is a breaking change for indexers and must pass the `interface-check` gate and be treated as breaking per [versioning.md](versioning.md).
- Requires SDK 29 or later; downgrades are not possible without reverting.
- Existing snapshot tests may need regeneration if the macro encodes topics differently from the old code, so wire-compatibility must be verified against [event-schema.md](event-schema.md).

## Alternatives considered

1. **Keep `env.events().publish`.** No migration cost, but depends on a deprecated API that may be removed and keeps events out of the spec.
2. **Keep `publish` and silence the deprecation with `#[allow(deprecated)]`.** Defers the work and keeps the problems listed above.
3. **Redesign event topics and payloads while migrating.** Cleaner schema, but a breaking change for every consumer. Rejected to keep this change behaviour-preserving; any redesign should be a separate versioned change.
