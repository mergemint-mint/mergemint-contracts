// SPDX-License-Identifier: MIT
use crate::contract::MergeMintContract;
use crate::MergeMintContractClient;
use soroban_sdk::{testutils::Address as _, token::StellarAssetClient, Address, Env, String, Symbol, Vec};
//! Boundary tests for string field length limits (#1444).
//! `title` is a `Symbol` (host-capped at 32 chars); `description` is capped by
//! `MAX_DESCRIPTION_LEN`.

fn create(desc_len: usize) {
    let env = Env::default();
    env.mock_all_auths();
    let creator = Address::generate(&env);
    let id = env.register(MergeMintContract, ());
    let client = MergeMintContractClient::new(&env, &id);
    let token = env.register_stellar_asset_contract_v2(creator.clone()).address();
    StellarAssetClient::new(&env, &token).mint(&id, &1000);
    let desc = std::string::String::from_utf8(std::vec![b'a'; desc_len]).unwrap();
    client.create_bounty(
        &creator,
        &Symbol::new(&env, "t"),
        &String::from_str(&env, &desc),
        &1000,
        &token,
        &0,
        &None,
        &Vec::new(&env),
        &1,
        &None,
        &1,
        &Vec::new(&env),
    );
}

#[test]
fn description_at_max_len_is_accepted() {
    create(crate::contract::MAX_DESCRIPTION_LEN as usize);
}

#[test]
#[should_panic(expected = "description exceeds maximum length")]
fn description_over_max_len_is_rejected() {
    create(crate::contract::MAX_DESCRIPTION_LEN as usize + 1);
}
