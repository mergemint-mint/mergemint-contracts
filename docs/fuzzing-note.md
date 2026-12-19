# Contract fuzzing (#1430)

Note to maintainers: proptest fuzzing for `create_bounty` already exists in
`src/fuzz_tests.rs` and `src/bounty_meta_fuzz_tests.rs`, and `proptest` is already
a dependency. The crate is `cdylib`-only, so integration tests under `tests/`
cannot link against it; fuzz modules must be registered in `src/lib.rs`.
This change adds the separate CI fuzz profile (`.github/workflows/contract-fuzz.yml`,
`PROPTEST_CASES=2048`, nightly + PR). Dedicated `claim_bounty` / `complete_bounty`
property tests remain a follow-up once a `mod` registration slot is available.
