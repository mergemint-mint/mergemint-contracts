# Shared bounty type — first pass decision

The SDK's `Bounty` in `sdk/src/types.ts` is the canonical on-chain representation.
The frontend API DTO in `frontend/src/types.ts` remains distinct: it has a string
reward, display metadata and lowercase statuses, while contract values use bigint
rewards and on-chain fields. Use explicit conversion at that boundary.

Remaining: replace the duplicated contract-shaped interface in
`frontend/src/lib/types.ts` with `Bounty` imported from the SDK plus its frontend
ID, update consumers and package resolution, and add a type-level CI check.
Do not alias the API DTO directly to the contract type: their serialization and
field semantics differ.
