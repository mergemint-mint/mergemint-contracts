// SPDX-License-Identifier: MIT

//! Symbol validation tests for `resolve_dispute`.

use super::{create_token_and_mint, setup_test};
use crate::contract::MergeMintContract;
use crate::types::BountyId;
use crate::MergeMintContractClient;
use soroban_sdk::{Address, Env, String, Symbol, Vec};

fn disputed_bounty<'a>(
    env: &'a Env,
    creator: &Address,
    contributor: &Address,
) -> (MergeMintContractClient<'a>, BountyId) {
    let contract_id = env.register(MergeMintContract, ());
    let client = MergeMintContractClient::new(env, &contract_id);
    let token_addr = create_token_and_mint(env, creator, creator, 1000);
    let bounty_id = client.create_bounty(
        creator,
        &Symbol::new(env, "symbol_check"),
        &String::from_str(env, "desc"),
        &1000,
        &token_addr,
        &0,
        &None,
        &Vec::new(env),
        &1,
        &None,
        &1,
        &Vec::new(env),
    );
    client.claim_bounty(contributor, &bounty_id);
    client.raise_dispute(creator, &bounty_id);
    (client, bounty_id)
}

#[test]
fn test_resolve_dispute_symbol_complete_succeeds() {
    let (env, creator, contributor, _verifier) = setup_test();
    let (client, id) = disputed_bounty(&env, &creator, &contributor);
    client.resolve_dispute(&creator, &id, &Symbol::new(&env, "complete"));
}

#[test]
fn test_resolve_dispute_symbol_cancel_succeeds() {
    let (env, creator, contributor, _verifier) = setup_test();
    let (client, id) = disputed_bounty(&env, &creator, &contributor);
    client.resolve_dispute(&creator, &id, &Symbol::new(&env, "cancel"));
}

#[test]
#[should_panic(expected = "resolution must be 'complete' or 'cancel'")]
fn test_resolve_dispute_symbol_wrong_case_panics() {
    let (env, creator, contributor, _verifier) = setup_test();
    let (client, id) = disputed_bounty(&env, &creator, &contributor);
    client.resolve_dispute(&creator, &id, &Symbol::new(&env, "Complete"));
}

#[test]
#[should_panic(expected = "resolution must be 'complete' or 'cancel'")]
fn test_resolve_dispute_symbol_empty_panics() {
    let (env, creator, contributor, _verifier) = setup_test();
    let (client, id) = disputed_bounty(&env, &creator, &contributor);
    client.resolve_dispute(&creator, &id, &Symbol::new(&env, ""));
}

#[test]
#[should_panic(expected = "resolution must be 'complete' or 'cancel'")]
fn test_resolve_dispute_symbol_refund_panics() {
    let (env, creator, contributor, _verifier) = setup_test();
    let (client, id) = disputed_bounty(&env, &creator, &contributor);
    client.resolve_dispute(&creator, &id, &Symbol::new(&env, "refund"));
}
