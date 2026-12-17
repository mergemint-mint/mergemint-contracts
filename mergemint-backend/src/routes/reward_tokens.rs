use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use axum::{
    extract::State,
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::get,
    Json, Router,
};
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::state::AppState;

/// Cache time-to-live for the reward token allowlist (5 minutes).
pub const REWARD_TOKENS_CACHE_TTL: Duration = Duration::from_secs(300);

/// A single reward token entry as exposed by the REST API.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct RewardToken {
    /// Stellar/Soroban contract address of the token.
    pub address: String,
    /// Token ticker symbol.
    pub symbol: String,
    /// Number of decimal places used by the token.
    pub decimals: u32,
}

/// Response wrapper for `GET /api/reward-tokens`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct RewardTokensResponse {
    pub tokens: Vec<RewardToken>,
}

/// Simple in-memory TTL cache for the reward token allowlist.
#[derive(Debug, Default)]
pub struct RewardTokensCache {
    inner: Mutex<Option<(Instant, Vec<RewardToken>)>>,
}

impl RewardTokensCache {
    pub fn new() -> Self {
        Self::default()
    }

    /// Returns the cached tokens if they are still fresh (within the TTL).
    pub fn get(&self) -> Option<Vec<RewardToken>> {
        let guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        match guard.as_ref() {
            Some((fetched_at, tokens)) if fetched_at.elapsed() < REWARD_TOKENS_CACHE_TTL => {
                Some(tokens.clone())
            }
            _ => None,
        }
    }

    /// Stores the given tokens with the current timestamp.
    pub fn set(&self, tokens: Vec<RewardToken>) {
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        *guard = Some((Instant::now(), tokens));
    }

    /// Clears the cache. Primarily useful for tests and manual invalidation.
    pub fn invalidate(&self) {
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        *guard = None;
    }
}

/// Error type returned by the reward tokens handler.
#[derive(Debug)]
pub enum RewardTokensError {
    /// The contract query failed.
    ContractQuery(String),
}

impl IntoResponse for RewardTokensError {
    fn into_response(self) -> Response {
        match self {
            RewardTokensError::ContractQuery(msg) => (
                StatusCode::BAD_GATEWAY,
                Json(serde_json::json!({
                    "error": "failed_to_fetch_reward_tokens",
                    "message": msg,
                })),
            )
                .into_response(),
        }
    }
}

/// Fetches the reward token allowlist from the on-chain contract.
///
/// This delegates to the shared Soroban contract client held in `AppState`,
/// invoking the contract's `get_reward_tokens` query and mapping the raw
/// result into the API response shape.
pub async fn fetch_reward_tokens_from_contract(
    state: &AppState,
) -> Result<Vec<RewardToken>, RewardTokensError> {
    let raw = state
        .contract_client
        .get_reward_tokens()
        .await
        .map_err(|e| RewardTokensError::ContractQuery(e.to_string()))?;

    Ok(raw
        .into_iter()
        .map(|token| RewardToken {
            address: token.address,
            symbol: token.symbol,
            decimals: token.decimals,
        })
        .collect())
}

/// Handler for `GET /api/reward-tokens`.
///
/// Serves the allowlist from the 5-minute cache when available, otherwise
/// queries the contract and populates the cache.
pub async fn get_reward_tokens(
    State(state): State<Arc<AppState>>,
) -> Result<Json<RewardTokensResponse>, RewardTokensError> {
    if let Some(tokens) = state.reward_tokens_cache.get() {
        return Ok(Json(RewardTokensResponse { tokens }));
    }

    let tokens = fetch_reward_tokens_from_contract(&state).await?;
    state.reward_tokens_cache.set(tokens.clone());

    Ok(Json(RewardTokensResponse { tokens }))
}

/// Invalidates the reward tokens cache. Exposed for tests and admin tooling.
pub fn invalidate_reward_tokens_cache(state: &AppState) {
    state.reward_tokens_cache.invalidate();
}

/// Builds the router for the reward tokens endpoints.
pub fn router() -> Router<Arc<AppState>> {
    Router::new().route("/api/reward-tokens", get(get_reward_tokens))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    use axum::body::Body;
    use axum::http::Request;
    use tower::ServiceExt;

    use crate::contract_client::MockContractClient;
    use crate::state::AppState;

    fn sample_tokens() -> Vec<RewardToken> {
        vec![
            RewardToken {
                address: "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM".to_string(),
                symbol: "XLM".to_string(),
                decimals: 7,
            },
            RewardToken {
                address: "CBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBS2KM".to_string(),
                symbol: "USDC".to_string(),
                decimals: 6,
            },
        ]
    }

    fn test_state(call_counter: Arc<AtomicUsize>) -> Arc<AppState> {
        let client = MockContractClient::new(move || {
            call_counter.fetch_add(1, Ordering::SeqCst);
            Ok(sample_tokens())
        });
        Arc::new(AppState::with_contract_client(Box::new(client)))
    }

    #[tokio::test]
    async fn returns_reward_tokens_response_shape() {
        let counter = Arc::new(AtomicUsize::new(0));
        let state = test_state(counter.clone());
        let app = router().with_state(state);

        let response = app
            .oneshot(
                Request::builder()
                    .uri("/api/reward-tokens")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();

        assert_eq!(response.status(), StatusCode::OK);

        let body = axum::body::to_bytes(response.into_body(), usize::MAX)
            .await
            .unwrap();
        let parsed: RewardTokensResponse = serde_json::from_slice(&body).unwrap();

        assert_eq!(parsed.tokens, sample_tokens());
        assert_eq!(parsed.tokens[0].symbol, "XLM");
        assert_eq!(parsed.tokens[0].decimals, 7);
        assert_eq!(counter.load(Ordering::SeqCst), 1);
    }

    #[tokio::test]
    async fn caches_results_within_ttl() {
        let counter = Arc::new(AtomicUsize::new(0));
        let state = test_state(counter.clone());
        let app = router().with_state(state);

        for _ in 0..3 {
            let response = app
                .clone()
                .oneshot(
                    Request::builder()
                        .uri("/api/reward-tokens")
                        .body(Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(response.status(), StatusCode::OK);
        }

        // Contract should only have been queried once thanks to the cache.
        assert_eq!(counter.load(Ordering::SeqCst), 1);
    }

    #[tokio::test]
    async fn cache_invalidation_forces_refetch() {
        let counter = Arc::new(AtomicUsize::new(0));
        let state = test_state(counter.clone());
        let app = router().with_state(state.clone());

        let response = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/api/reward-tokens")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(counter.load(Ordering::SeqCst), 1);

        invalidate_reward_tokens_cache(&state);

        let response = app
            .oneshot(
                Request::builder()
                    .uri("/api/reward-tokens")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(counter.load(Ordering::SeqCst), 2);
    }

    #[test]
    fn cache_respects_ttl() {
        let cache = RewardTokensCache::new();
        assert!(cache.get().is_none());

        cache.set(sample_tokens());
        assert_eq!(cache.get(), Some(sample_tokens()));

        cache.invalidate();
        assert!(cache.get().is_none());
    }
}