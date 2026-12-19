// SPDX-License-Identifier: MIT
//! Admin entrypoint auth audit (#1443).
//!
//! Audit result: `pause`, `unpause`, `add_reward_token`, `remove_reward_token`
//! all go through `require_admin`, which calls `caller.require_auth()` on the
//! supplied address and then checks it equals the stored admin. `archive_bounty`
//! is intentionally permissionless (grace-period gated). `upgrade_contract` and
//! `migrate_legacy_indexes` do not exist as entrypoints in this contract.
//! These tests assert non-admin callers are rejected.

use crate::contract::MergeMintContract;
use crate::MergeMintContractClient;
use soroban_sdk::{testutils::Address as _, Address, Env};

fn setup() -> (Env, Address, Address, Address) {
    let env = Env::default();
    env.mock_all_auths();
    let id = env.register(MergeMintContract, ());
    let admin = Address::generate(&env);
    MergeMintContractClient::new(&env, &id).init_admin(&admin);
    let other = Address::generate(&env);
    (env, id, admin, other)
}

#[test]
#[should_panic]
fn pause_rejects_non_admin() {
    let (env, id, _a, other) = setup();
    MergeMintContractClient::new(&env, &id).pause(&other);
}

#[test]
#[should_panic]
fn unpause_rejects_non_admin() {
    let (env, id, admin, other) = setup();
    let c = MergeMintContractClient::new(&env, &id);
    c.pause(&admin);
    c.unpause(&other);
}

#[test]
#[should_panic]
fn add_reward_token_rejects_non_admin() {
    let (env, id, _a, other) = setup();
    let token = Address::generate(&env);
    MergeMintContractClient::new(&env, &id).add_reward_token(&other, &token);
}

#[test]
#[should_panic]
fn remove_reward_token_rejects_non_admin() {
    let (env, id, _a, other) = setup();
    let token = Address::generate(&env);
    MergeMintContractClient::new(&env, &id).remove_reward_token(&other, &token);
}
