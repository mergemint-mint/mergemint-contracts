use axum::{
    extract::State,
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::get,
    Json, Router,
};
use serde_json::{json, Value};
use std::sync::Arc;
use std::time::Duration;

/// Maximum time allowed for the readiness RPC probe.
/// Must stay comfortably under the 2 second requirement.
const READINESS_TIMEOUT: Duration = Duration::from_millis(1500);

/// Abstraction over the RPC reachability check so it can be mocked in tests.
#[async_trait::async_trait]
pub trait RpcHealthCheck: Send + Sync {
    /// Returns `Ok(())` when the RPC node is reachable, `Err(msg)` otherwise.
    async fn check(&self) -> Result<(), String>;
}

/// Default implementation that probes the configured RPC URL over HTTP.
pub struct HttpRpcHealthCheck {
    client: reqwest::Client,
    rpc_url: String,
}

impl HttpRpcHealthCheck {
    pub fn new(rpc_url: impl Into<String>) -> Self {
        let client = reqwest::Client::builder()
            .timeout(READINESS_TIMEOUT)
            .build()
            .expect("failed to build reqwest client");
        Self {
            client,
            rpc_url: rpc_url.into(),
        }
    }
}

#[async_trait::async_trait]
impl RpcHealthCheck for HttpRpcHealthCheck {
    async fn check(&self) -> Result<(), String> {
        let body = json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "getHealth",
            "params": []
        });

        let response = self
            .client
            .post(&self.rpc_url)
            .json(&body)
            .send()
            .await
            .map_err(|e| format!("rpc request failed: {e}"))?;

        if response.status().is_success() {
            Ok(())
        } else {
            Err(format!("rpc node returned status {}", response.status()))
        }
    }
}

/// Shared state for the health routes.
#[derive(Clone)]
pub struct HealthState {
    pub rpc_check: Arc<dyn RpcHealthCheck>,
}

impl HealthState {
    pub fn new(rpc_check: Arc<dyn RpcHealthCheck>) -> Self {
        Self { rpc_check }
    }
}

/// `GET /healthz` — liveness probe. Always returns 200 with `{ "status": "ok" }`.
pub async fn healthz() -> impl IntoResponse {
    (StatusCode::OK, Json(json!({ "status": "ok" })))
}

/// `GET /readyz` — readiness probe. Returns 200 when the RPC node is reachable,
/// 503 otherwise. The check is bounded by `READINESS_TIMEOUT` (< 2s).
pub async fn readyz(State(state): State<HealthState>) -> Response {
    let check = state.rpc_check.check();
    match tokio::time::timeout(READINESS_TIMEOUT, check).await {
        Ok(Ok(())) => (
            StatusCode::OK,
            Json(json!({ "status": "ok" })),
        )
            .into_response(),
        Ok(Err(err)) => (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({ "status": "unavailable", "error": err })),
        )
            .into_response(),
        Err(_) => (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({
                "status": "unavailable",
                "error": "rpc health check timed out"
            })),
        )
            .into_response(),
    }
}

/// Builds a router containing the health endpoints.
pub fn router(state: HealthState) -> Router {
    Router::new()
        .route("/healthz", get(healthz))
        .route("/readyz", get(readyz))
        .with_state(state)
}

/// Helper for building a JSON error body (kept for reuse by callers).
#[allow(dead_code)]
pub fn error_body(message: impl Into<String>) -> Value {
    json!({ "status": "unavailable", "error": message.into() })
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::Body;
    use axum::http::Request;
    use tower::ServiceExt;

    struct OkCheck;
    #[async_trait::async_trait]
    impl RpcHealthCheck for OkCheck {
        async fn check(&self) -> Result<(), String> {
            Ok(())
        }
    }

    struct FailCheck;
    #[async_trait::async_trait]
    impl RpcHealthCheck for FailCheck {
        async fn check(&self) -> Result<(), String> {
            Err("connection refused".to_string())
        }
    }

    struct SlowCheck;
    #[async_trait::async_trait]
    impl RpcHealthCheck for SlowCheck {
        async fn check(&self) -> Result<(), String> {
            tokio::time::sleep(Duration::from_secs(5)).await;
            Ok(())
        }
    }

    fn app(check: Arc<dyn RpcHealthCheck>) -> Router {
        router(HealthState::new(check))
    }

    async fn body_json(resp: Response) -> Value {
        let bytes = axum::body::to_bytes(resp.into_body(), usize::MAX)
            .await
            .unwrap();
        serde_json::from_slice(&bytes).unwrap()
    }

    #[tokio::test]
    async fn healthz_always_ok() {
        let resp = app(Arc::new(FailCheck))
            .oneshot(
                Request::builder()
                    .uri("/healthz")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();

        assert_eq!(resp.status(), StatusCode::OK);
        assert_eq!(body_json(resp).await, json!({ "status": "ok" }));
    }

    #[tokio::test]
    async fn readyz_ok_when_rpc_reachable() {
        let resp = app(Arc::new(OkCheck))
            .oneshot(
                Request::builder()
                    .uri("/readyz")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();

        assert_eq!(resp.status(), StatusCode::OK);
        assert_eq!(body_json(resp).await, json!({ "status": "ok" }));
    }

    #[tokio::test]
    async fn readyz_503_when_rpc_unreachable() {
        let resp = app(Arc::new(FailCheck))
            .oneshot(
                Request::builder()
                    .uri("/readyz")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();

        assert_eq!(resp.status(), StatusCode::SERVICE_UNAVAILABLE);
        let body = body_json(resp).await;
        assert_eq!(body["status"], "unavailable");
        assert!(body["error"].as_str().unwrap().contains("connection refused"));
    }

    #[tokio::test]
    async fn readyz_503_when_rpc_check_times_out() {
        let start = std::time::Instant::now();
        let resp = app(Arc::new(SlowCheck))
            .oneshot(
                Request::builder()
                    .uri("/readyz")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();

        assert_eq!(resp.status(), StatusCode::SERVICE_UNAVAILABLE);
        assert!(
            start.elapsed() < Duration::from_secs(2),
            "readiness check must complete in under 2 seconds"
        );
        let body = body_json(resp).await;
        assert_eq!(body["status"], "unavailable");
    }
}