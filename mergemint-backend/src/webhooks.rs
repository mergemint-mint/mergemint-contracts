use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    response::IntoResponse,
    Json,
};
use chrono::{DateTime, Utc};
use hmac::{Hmac, Mac};
use serde::{Deserialize, Serialize};
use sha2::Sha256;
use sqlx::Row;
use std::sync::Arc;
use std::time::Duration;
use utoipa::IntoParams;
use uuid::Uuid;

use crate::db::{
    add_webhook_subscription, delete_webhook_subscription, get_bounty, get_webhook_subscription,
    list_webhook_subscriptions, SharedDb, WebhookSubscription,
};
use crate::events::decode_bounty_event;
use crate::routes::tx::AppState;

pub mod ssrf;

pub use ssrf::{SsrfPolicy, WebhookTargetGuard};

type HmacSha256 = Hmac<Sha256>;

/// HTTP client for webhook deliveries. Every request goes through the SSRF
/// guard: IP-literal targets are checked before sending, and hostnames are
/// checked by the guarded DNS resolver on every connection (#1116).
#[derive(Debug, Clone)]
pub struct WebhookClient {
    http: reqwest::Client,
    guard: WebhookTargetGuard,
}

impl WebhookClient {
    /// Build a client whose deliveries are checked by `guard`.
    pub fn new(guard: WebhookTargetGuard, timeout: Duration) -> reqwest::Result<Self> {
        Ok(Self {
            http: guard.build_client(timeout)?,
            guard,
        })
    }
}

/// Delivery payload delivered to webhook subscriber endpoints.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct WebhookPayload {
    pub id: String,
    pub event: String,
    pub timestamp: DateTime<Utc>,
    pub bounty_id: String,
    pub data: serde_json::Value,
}

/// Request body for registering a new webhook subscription.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateSubscriptionRequest {
    pub url: String,
    pub secret: String,
    #[serde(default)]
    pub event_types: Vec<String>,
}

/// Configuration options for exponential backoff webhook delivery retries.
#[derive(Debug, Clone)]
pub struct RetryConfig {
    pub max_attempts: usize,
    pub initial_delay: Duration,
    pub backoff_factor: f64,
    pub max_delay: Duration,
}

impl Default for RetryConfig {
    fn default() -> Self {
        Self {
            max_attempts: 5,
            initial_delay: Duration::from_millis(200),
            backoff_factor: 2.0,
            max_delay: Duration::from_secs(30),
        }
    }
}

impl RetryConfig {
    pub fn from_env() -> Self {
        let default = Self::default();
        Self {
            max_attempts: std::env::var("WEBHOOK_MAX_ATTEMPTS")
                .ok()
                .and_then(|value| value.parse().ok())
                .filter(|value| *value > 0)
                .unwrap_or(default.max_attempts),
            initial_delay: Duration::from_millis(
                std::env::var("WEBHOOK_INITIAL_DELAY_MS")
                    .ok()
                    .and_then(|value| value.parse().ok())
                    .unwrap_or(default.initial_delay.as_millis() as u64),
            ),
            backoff_factor: std::env::var("WEBHOOK_BACKOFF_FACTOR")
                .ok()
                .and_then(|value| value.parse::<f64>().ok())
                .filter(|value| value.is_finite() && *value >= 1.0)
                .unwrap_or(default.backoff_factor),
            max_delay: Duration::from_millis(
                std::env::var("WEBHOOK_MAX_DELAY_MS")
                    .ok()
                    .and_then(|value| value.parse().ok())
                    .unwrap_or(default.max_delay.as_millis() as u64),
            ),
        }
    }
}

/// Errors that can occur during webhook delivery and retry attempts.
#[derive(Debug)]
pub enum WebhookDeliveryError {
    SerializationError(String),
    ClientError(StatusCode, String),
    MaxRetriesExceeded(usize, String, Option<StatusCode>),
    /// The target URL is invalid or points at a blocked address. Not retried.
    RejectedTarget(String),
}

impl std::fmt::Display for WebhookDeliveryError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::SerializationError(msg) => write!(f, "Payload serialization error: {msg}"),
            Self::ClientError(status, msg) => {
                write!(f, "Non-retryable client error {status}: {msg}")
            }
            Self::MaxRetriesExceeded(attempts, msg, _) => {
                write!(f, "Delivery failed after {attempts} attempts: {msg}")
            }
            Self::RejectedTarget(msg) => write!(f, "Webhook target rejected: {msg}"),
        }
    }
}

impl std::error::Error for WebhookDeliveryError {}

/// Compute the HMAC-SHA256 hex digest for a secret and raw payload bytes.
pub fn compute_hmac_sha256(secret: &str, payload: &[u8]) -> String {
    HmacSha256::new_from_slice(secret.as_bytes())
        .map(|mut mac| {
            mac.update(payload);
            hex::encode(mac.finalize().into_bytes())
        })
        .unwrap_or_default()
}

/// Sign a webhook payload body with HMAC-SHA256, returning the hex-encoded
/// signature (without the `sha256=` prefix).
pub fn sign_payload(secret: &str, body: &[u8]) -> String {
    compute_hmac_sha256(secret, body)
}

/// Verify that an incoming HMAC-SHA256 signature matches the payload and secret using constant-time comparison.
#[allow(dead_code)]
pub fn verify_hmac_sha256(secret: &str, payload: &[u8], signature_hex: &str) -> bool {
    let Ok(expected_bytes) = hex::decode(signature_hex) else {
        return false;
    };
    let Ok(mut mac) = HmacSha256::new_from_slice(secret.as_bytes()) else {
        return false;
    };
    mac.update(payload);
    mac.verify_slice(&expected_bytes).is_ok()
}

/// Determine whether a subscription is eligible to receive notifications for a specific event type.
pub fn subscription_matches_event(subscription: &WebhookSubscription, event_name: &str) -> bool {
    if !subscription.active {
        return false;
    }
    if subscription.event_types.is_empty() {
        return true;
    }
    subscription
        .event_types
        .iter()
        .any(|pattern| pattern == "*" || pattern == event_name)
}

/// Calculate the delay duration for a specific retry attempt under exponential backoff.
pub fn calculate_backoff_delay(attempt: usize, config: &RetryConfig) -> Duration {
    if attempt <= 1 {
        return Duration::ZERO;
    }
    let exponent = (attempt - 1) as i32;
    let multiplier = config.backoff_factor.powi(exponent);
    let calculated_millis = config.initial_delay.as_millis() as f64 * multiplier;
    let max_millis = config.max_delay.as_millis() as f64;
    Duration::from_millis(calculated_millis.min(max_millis) as u64)
}

/// Maximum number of bytes retained from a webhook error response body.
///
/// Error bodies are diagnostic only. Capping the read at 8 KiB prevents a
/// malicious or misconfigured receiver from exhausting worker memory by
/// streaming an arbitrarily large 4xx/5xx response (#1265).
pub const MAX_WEBHOOK_ERROR_BODY_BYTES: usize = 8 * 1024;

/// Read at most [`MAX_WEBHOOK_ERROR_BODY_BYTES`] bytes from `response` via
/// [`reqwest::Response::chunk`], decoding with a lossy UTF-8 conversion so
/// arbitrary (or truncated multi-byte) bytes can never fail the delivery path.
///
/// The body is consumed incrementally and never fully buffered, so memory use
/// stays bounded even when the peer streams gigabytes. A read error or the end
/// of the stream simply returns whatever was captured so far.
async fn read_bounded_error_body(mut response: reqwest::Response) -> String {
    let mut body = Vec::with_capacity(MAX_WEBHOOK_ERROR_BODY_BYTES);

    while body.len() < MAX_WEBHOOK_ERROR_BODY_BYTES {
        match response.chunk().await {
            Ok(Some(chunk)) => {
                let remaining = MAX_WEBHOOK_ERROR_BODY_BYTES - body.len();
                body.extend_from_slice(&chunk[..chunk.len().min(remaining)]);
            }
            Ok(None) | Err(_) => break,
        }
    }

    String::from_utf8_lossy(&body).into_owned()
}

/// Deliver a webhook payload to a single subscription with exponential backoff retries.
#[tracing::instrument(
    skip(client, subscription, payload, retry_config),
    fields(subscription_id = %subscription.id, event = %payload.event)
)]
pub async fn deliver_webhook_payload(
    client: &WebhookClient,
    subscription: &WebhookSubscription,
    payload: &WebhookPayload,
    retry_config: &RetryConfig,
) -> Result<(), WebhookDeliveryError> {
    let payload_bytes = serde_json::to_vec(payload)
        .map_err(|e| WebhookDeliveryError::SerializationError(e.to_string()))?;
    let signature_hex = sign_payload(&subscription.secret, &payload_bytes);
    let signature_header = format!("sha256={signature_hex}");

    // IP literals never reach the guarded resolver, so check them here.
    // Hostnames are checked when the connection is opened.
    client
        .guard
        .check_literal(&subscription.url)
        .map_err(|err| WebhookDeliveryError::RejectedTarget(err.to_string()))?;

    let mut last_error_message = String::new();
    let mut last_status = None;

    for attempt in 1..=retry_config.max_attempts {
        if attempt > 1 {
            let delay = calculate_backoff_delay(attempt, retry_config);
            tokio::time::sleep(delay).await;
        }

        let request = client
            .http
            .post(&subscription.url)
            .header("Content-Type", "application/json")
            .header("X-MergeMint-Signature", &signature_header)
            .header("X-Hub-Signature-256", &signature_header)
            .header("X-MergeMint-Event", &payload.event)
            .header("X-MergeMint-Delivery", &payload.id)
            .body(payload_bytes.clone());

        match request.send().await {
            Ok(response) => {
                let status = response.status();
                last_status = Some(
                    StatusCode::from_u16(status.as_u16())
                        .unwrap_or(StatusCode::INTERNAL_SERVER_ERROR),
                );
                if status.is_success() {
                    return Ok(());
                }

                if status.is_client_error() && status != reqwest::StatusCode::TOO_MANY_REQUESTS {
                    let body_text = read_bounded_error_body(response).await;
                    return Err(WebhookDeliveryError::ClientError(
                        StatusCode::from_u16(status.as_u16()).unwrap_or(StatusCode::BAD_REQUEST),
                        body_text,
                    ));
                }

                last_error_message = format!("HTTP status {status}");
            }
            Err(err) => {
                // The guarded resolver refused the address. Retrying would
                // get the same answer, so stop here.
                if let Some(target_err) = ssrf::target_error_in_chain(&err) {
                    tracing::warn!(
                        subscription_id = %subscription.id,
                        error = %target_err,
                        "webhook delivery blocked by SSRF guard"
                    );
                    return Err(WebhookDeliveryError::RejectedTarget(target_err.to_string()));
                }
                last_error_message = err.to_string();
            }
        }
    }

    Err(WebhookDeliveryError::MaxRetriesExceeded(
        retry_config.max_attempts,
        last_error_message,
        last_status,
    ))
}

/// Find all matching subscriptions in the database and dispatch a webhook event to each.
pub async fn dispatch_event(
    db: &SharedDb,
    client: &WebhookClient,
    payload: &WebhookPayload,
    retry_config: &RetryConfig,
) -> Vec<Result<(), WebhookDeliveryError>> {
    let subscriptions = list_webhook_subscriptions(db);
    let mut results = Vec::new();

    for subscription in subscriptions {
        if subscription_matches_event(&subscription, &payload.event) {
            let result =
                deliver_webhook_payload(client, &subscription, payload, retry_config).await;
            if let Err(error) = &result {
                tracing::error!(
                    subscription_id = %subscription.id,
                    url = %subscription.url,
                    event = %payload.event,
                    bounty_id = %payload.bounty_id,
                    %error,
                    "webhook delivery failed permanently; flagged for operator review"
                );
            }
            results.push(result);
        }
    }

    results
}

/// A unit of work for the in-process webhook delivery queue.
#[derive(Debug, Clone)]
pub struct DeliveryJob {
    pub subscription: WebhookSubscription,
    pub payload: WebhookPayload,
}

/// Handle used to enqueue webhook deliveries onto the background worker.
#[derive(Debug, Clone)]
pub struct DeliveryQueue {
    tx: tokio::sync::mpsc::Sender<DeliveryJob>,
}

impl DeliveryQueue {
    /// Enqueue a delivery job. Returns `false` if the worker has shut down.
    pub fn enqueue(&self, job: DeliveryJob) -> bool {
        self.tx.try_send(job).is_ok()
    }
}

/// Spawn a background worker that drains the delivery queue, retrying failed
/// deliveries with exponential backoff and logging final failures.
pub fn spawn_delivery_queue(
    client: WebhookClient,
    retry_config: RetryConfig,
    capacity: usize,
) -> (DeliveryQueue, tokio::task::JoinHandle<()>) {
    let (tx, mut rx) = tokio::sync::mpsc::channel::<DeliveryJob>(capacity.max(1));
    let handle = tokio::spawn(async move {
        while let Some(job) = rx.recv().await {
            let result = deliver_webhook_payload(
                &client,
                &job.subscription,
                &job.payload,
                &retry_config,
            )
            .await;
            if let Err(error) = result {
                tracing::error!(
                    subscription_id = %job.subscription.id,
                    url = %job.subscription.url,
                    event = %job.payload.event,
                    bounty_id = %job.payload.bounty_id,
                    %error,
                    "webhook delivery failed after retries; flagged for operator review"
                );
            }
        }
    });
    (DeliveryQueue { tx }, handle)
}

/// Build a structured webhook payload for a bounty change event.
pub fn build_bounty_event_payload(
    db: &SharedDb,
    event_type: &str,
    bounty_id: &str,
) -> WebhookPayload {
    let bounty_data = get_bounty(db, bounty_id)
        .map(|b| serde_json::to_value(&b).unwrap_or(serde_json::json!({ "id": bounty_id })))
        .unwrap_or(serde_json::json!({ "id": bounty_id }));

    WebhookPayload {
        id: format!("evt_{}", Uuid::new_v4().simple()),
        event: event_type.to_string(),
        timestamp: Utc::now(),
        bounty_id: bounty_id.to_string(),
        data: bounty_data,
    }
}

/// Spawn the asynchronous background task that listens for broadcast bounty events and dispatches webhooks.
pub fn start_webhook_dispatcher(
    state: Arc<AppState>,
    client: WebhookClient,
    retry_config: RetryConfig,
) -> tokio::task::JoinHandle<()> {
    if let Some(pool) = state.postgres.clone() {
        let delivery_client = client.clone();
        let delivery_config = retry_config.clone();
        tokio::spawn(async move {
            loop {
                match process_next_delivery(&pool, &delivery_client, &delivery_config).await {
                    Ok(true) => {}
                    Ok(false) => tokio::time::sleep(Duration::from_millis(250)).await,
                    Err(error) => {
                        tracing::error!(%error, "webhook delivery queue processing failed");
                        tokio::time::sleep(Duration::from_secs(1)).await;
                    }
                }
            }
        });
    }

    tokio::spawn(async move {
        let mut rx = state.bounty_broadcast.subscribe();

        loop {
            match rx.recv().await {
                Ok(raw_message) => {
                    let event = decode_bounty_event(&raw_message);
                    let payload =
                        build_bounty_event_payload(&state.db, &event.name, &event.bounty_id);
                    if let Some(pool) = &state.postgres {
                        let subscriptions = list_webhook_subscriptions(&state.db);
                        for subscription in subscriptions {
                            if subscription_matches_event(&subscription, &payload.event) {
                                if let Err(error) = sqlx::query(
                                    "INSERT INTO webhook_deliveries (subscription_id, subscription_url, subscription_secret, payload) VALUES ($1, $2, $3, $4)",
                                )
                                .bind(&subscription.id)
                                .bind(&subscription.url)
                                .bind(&subscription.secret)
                                .bind(serde_json::to_value(&payload).unwrap_or_default())
                                .execute(pool)
                                .await
                                {
                                    tracing::error!(%error, "failed to enqueue webhook delivery");
                                }
                            }
                        }
                    } else {
                        for result in
                            dispatch_event(&state.db, &client, &payload, &retry_config).await
                        {
                            if let Err(error) = result {
                                tracing::error!(
                                    event = %event.name,
                                    bounty_id = %event.bounty_id,
                                    %error,
                                    "webhook delivery failed"
                                );
                            }
                        }
                    }
                }
                Err(tokio::sync::broadcast::error::RecvError::Lagged(missed)) => {
                    tracing::warn!("Webhook dispatcher lagged behind by {missed} events");
                }
                Err(tokio::sync::broadcast::error::RecvError::Closed) => {
                    tracing::info!("Bounty broadcast channel closed; exiting webhook dispatcher");
                    break;
                }
            }
        }
    })
}

async fn process_next_delivery(
    pool: &sqlx::PgPool,
    client: &WebhookClient,
    retry_config: &RetryConfig,
) -> anyhow::Result<bool> {
    let row = sqlx::query(
        "WITH next_delivery AS (SELECT id FROM webhook_deliveries WHERE (status = 'pending' AND next_attempt_at <= NOW()) OR (status = 'delivering' AND updated_at < NOW() - INTERVAL '1 minute') ORDER BY next_attempt_at, id FOR UPDATE SKIP LOCKED LIMIT 1) UPDATE webhook_deliveries AS delivery SET status = 'delivering', updated_at = NOW() FROM next_delivery WHERE delivery.id = next_delivery.id RETURNING delivery.id, delivery.subscription_id, delivery.subscription_url, delivery.subscription_secret, delivery.payload, delivery.attempts",
    )
    .fetch_optional(pool)
    .await?;
    let Some(row) = row else {
        return Ok(false);
    };

    let id: i64 = row.try_get("id")?;
    let subscription = WebhookSubscription {
        id: row.try_get("subscription_id")?,
        url: row.try_get("subscription_url")?,
        secret: row.try_get("subscription_secret")?,
        event_types: Vec::new(),
        active: true,
        created_at: Utc::now(),
    };
    let payload: WebhookPayload = serde_json::from_value(row.try_get("payload")?)?;
    let attempts: i32 = row.try_get("attempts")?;
    let mut single_attempt = retry_config.clone();
    single_attempt.max_attempts = 1;

    let result = deliver_webhook_payload(client, &subscription, &payload, &single_attempt).await;
    let attempt = attempts.saturating_add(1);
    let (status_code, error_detail, permanent) = match &result {
        Ok(()) => (Some(200), None, false),
        Err(WebhookDeliveryError::ClientError(status, detail)) => {
            (Some(status.as_u16() as i32), Some(detail.clone()), true)
        }
        Err(WebhookDeliveryError::MaxRetriesExceeded(_, detail, status)) => (
            status.map(|status| status.as_u16() as i32),
            Some(detail.clone()),
            false,
        ),
        Err(error) => (None, Some(error.to_string()), true),
    };
    sqlx::query(
        "INSERT INTO webhook_delivery_attempts (delivery_id, attempt_number, status_code, error) VALUES ($1, $2, $3, $4)",
    )
    .bind(id)
    .bind(attempt)
    .bind(status_code)
    .bind(error_detail.as_deref())
    .execute(pool)
    .await?;

    match result {
        Ok(()) => {
            sqlx::query(
                "UPDATE webhook_deliveries SET status = 'delivered', attempts = $2, updated_at = NOW(), delivered_at = NOW(), last_status = 200, last_error = NULL WHERE id = $1",
            )
            .bind(id)
            .bind(attempt)
            .execute(pool)
            .await?;
        }
        Err(error) => {
            let exhausted = attempt as usize >= retry_config.max_attempts.max(1);
            if permanent || exhausted {
                sqlx::query(
                    "UPDATE webhook_deliveries SET status = 'dead_letter', attempts = $2, last_status = $3, last_error = $4, updated_at = NOW() WHERE id = $1",
                )
                .bind(id)
                .bind(attempt)
                .bind(status_code)
                .bind(error_detail.as_deref())
                .execute(pool)
                .await?;
            } else {
                let delay = calculate_backoff_delay(attempt as usize + 1, retry_config);
                sqlx::query(
                    "UPDATE webhook_deliveries SET status = 'pending', attempts = $2, last_status = $3, last_error = $4, next_attempt_at = NOW() + ($5 * INTERVAL '1 millisecond'), updated_at = NOW() WHERE id = $1",
                )
                .bind(id)
                .bind(attempt)
                .bind(status_code)
                .bind(error_detail.as_deref())
                .bind(delay.as_millis() as i64)
                .execute(pool)
                .await?;
            }
            tracing::warn!(delivery_id = id, attempt, %error, "webhook delivery attempt failed");
        }
    }

    Ok(true)
}

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct FailedWebhookQuery {
    pub cursor: Option<i64>,
    pub limit: Option<i64>,
}

#[derive(Debug, Serialize, utoipa::ToSchema)]
pub struct FailedWebhookDelivery {
    pub id: i64,
    pub subscription_id: String,
    #[schema(value_type = Object)]
    pub payload: serde_json::Value,
    pub attempts: i32,
    pub last_status: Option<i32>,
    pub last_error: Option<String>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Serialize, utoipa::ToSchema)]
pub struct FailedWebhookPage {
    pub deliveries: Vec<FailedWebhookDelivery>,
    pub next_cursor: Option<i64>,
}

/// List dead-lettered webhook deliveries with cursor pagination.
#[utoipa::path(
    get,
    path = "/admin/webhooks/failed",
    params(FailedWebhookQuery),
    responses(
        (status = 200, description = "Paginated failed webhook deliveries", body = FailedWebhookPage),
        (status = 503, description = "Persistent delivery storage is unavailable", body = crate::routes::tx::AppError),
    ),
    tag = "admin"
)]
pub async fn list_failed_webhooks_route(
    State(state): State<Arc<AppState>>,
    Query(params): Query<FailedWebhookQuery>,
) -> Result<Json<FailedWebhookPage>, (StatusCode, Json<crate::routes::tx::AppError>)> {
    let pool = state.postgres.as_ref().ok_or_else(|| {
        (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(crate::routes::tx::AppError {
                code: StatusCode::SERVICE_UNAVAILABLE.as_u16(),
                message: "persistent delivery storage is unavailable".to_string(),
            }),
        )
    })?;
    if params.cursor.is_some_and(|cursor| cursor <= 0) {
        return Err(crate::routes::tx::AppError::bad_request(
            "cursor must be a positive delivery id",
        ));
    }
    let limit = params.limit.unwrap_or(50).clamp(1, 100);
    let rows = sqlx::query(
        "SELECT id, subscription_id, payload, attempts, last_status, last_error, created_at FROM webhook_deliveries WHERE status = 'dead_letter' AND ($1::BIGINT IS NULL OR id < $1) ORDER BY id DESC LIMIT $2",
    )
    .bind(params.cursor)
    .bind(limit + 1)
    .fetch_all(pool)
    .await
    .map_err(|error| {
        tracing::error!(%error, "failed to query dead-lettered webhook deliveries");
        crate::routes::tx::AppError::internal("failed to query webhook deliveries")
    })?;

    let mut deliveries = rows
        .into_iter()
        .map(|row| {
            Ok(FailedWebhookDelivery {
                id: row.try_get("id").map_err(|error| {
                    tracing::error!(%error, "invalid webhook delivery row");
                    crate::routes::tx::AppError::internal("failed to read webhook delivery")
                })?,
                subscription_id: row.try_get("subscription_id").map_err(|error| {
                    tracing::error!(%error, "invalid webhook delivery row");
                    crate::routes::tx::AppError::internal("failed to read webhook delivery")
                })?,
                payload: row.try_get("payload").map_err(|error| {
                    tracing::error!(%error, "invalid webhook delivery row");
                    crate::routes::tx::AppError::internal("failed to read webhook delivery")
                })?,
                attempts: row.try_get("attempts").map_err(|error| {
                    tracing::error!(%error, "invalid webhook delivery row");
                    crate::routes::tx::AppError::internal("failed to read webhook delivery")
                })?,
                last_status: row.try_get("last_status").map_err(|error| {
                    tracing::error!(%error, "invalid webhook delivery row");
                    crate::routes::tx::AppError::internal("failed to read webhook delivery")
                })?,
                last_error: row.try_get("last_error").map_err(|error| {
                    tracing::error!(%error, "invalid webhook delivery row");
                    crate::routes::tx::AppError::internal("failed to read webhook delivery")
                })?,
                created_at: row.try_get("created_at").map_err(|error| {
                    tracing::error!(%error, "invalid webhook delivery row");
                    crate::routes::tx::AppError::internal("failed to read webhook delivery")
                })?,
            })
        })
        .collect::<Result<Vec<_>, (StatusCode, Json<crate::routes::tx::AppError>)>>()?;
    let has_more = deliveries.len() as i64 > limit;
    if has_more {
        deliveries.truncate(limit as usize);
    }
    let next_cursor = has_more
        .then(|| deliveries.last().map(|delivery| delivery.id))
        .flatten();
    Ok(Json(FailedWebhookPage {
        deliveries,
        next_cursor,
    }))
}

/// Requeue a dead-lettered delivery and record the administrative action.
#[utoipa::path(
    post,
    path = "/admin/webhooks/{id}/replay",
    params(("id" = i64, Path, description = "Dead-letter delivery identifier")),
    responses(
        (status = 202, description = "Delivery queued for replay"),
        (status = 404, description = "Dead-letter delivery not found", body = crate::routes::tx::AppError),
        (status = 503, description = "Persistent delivery storage is unavailable", body = crate::routes::tx::AppError),
    ),
    tag = "admin"
)]
pub async fn replay_webhook_route(
    State(state): State<Arc<AppState>>,
    Path(id): Path<i64>,
) -> Result<impl IntoResponse, (StatusCode, Json<crate::routes::tx::AppError>)> {
    let pool = state.postgres.as_ref().ok_or_else(|| {
        (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(crate::routes::tx::AppError {
                code: StatusCode::SERVICE_UNAVAILABLE.as_u16(),
                message: "persistent delivery storage is unavailable".to_string(),
            }),
        )
    })?;
    let mut transaction = pool.begin().await.map_err(|error| {
        tracing::error!(%error, delivery_id = id, "failed to begin webhook replay transaction");
        crate::routes::tx::AppError::internal("failed to replay webhook delivery")
    })?;
    let replayed = sqlx::query(
        "UPDATE webhook_deliveries SET status = 'pending', attempts = 0, last_status = NULL, last_error = NULL, next_attempt_at = NOW(), updated_at = NOW(), delivered_at = NULL WHERE id = $1 AND status = 'dead_letter' RETURNING id",
    )
    .bind(id)
    .fetch_optional(&mut *transaction)
    .await
    .map_err(|error| {
        tracing::error!(%error, delivery_id = id, "failed to replay webhook delivery");
        crate::routes::tx::AppError::internal("failed to replay webhook delivery")
    })?;
    if replayed.is_none() {
        return Err(crate::routes::tx::AppError::not_found(
            "dead-letter delivery not found",
        ));
    }

    let timestamp = Utc::now().timestamp().max(0) as u64;
    sqlx::query(
        "INSERT INTO audit_logs (actor, action, target, timestamp) VALUES ($1, $2, $3, $4)",
    )
    .bind("admin")
    .bind("webhook_delivery_replay")
    .bind(id.to_string())
    .bind(timestamp as i64)
    .execute(&mut *transaction)
    .await
    .map_err(|error| {
        tracing::error!(%error, delivery_id = id, "failed to record webhook replay audit entry");
        crate::routes::tx::AppError::internal("failed to record replay audit entry")
    })?;
    transaction.commit().await.map_err(|error| {
        tracing::error!(%error, delivery_id = id, "failed to commit webhook replay transaction");
        crate::routes::tx::AppError::internal("failed to replay webhook delivery")
    })?;
    crate::db::write_audit_log(
        &state.db,
        crate::db::AuditLog::new(
            "admin".to_string(),
            "webhook_delivery_replay".to_string(),
            id.to_string(),
            timestamp,
        ),
    );

    Ok((
        StatusCode::ACCEPTED,
        Json(serde_json::json!({ "id": id, "queued": true })),
    ))
}

/// Validate that a webhook URL is HTTPS and has a syntactically valid host.
fn validate_https_webhook_url(raw: &str) -> Result<(), String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Invalid webhook URL: URL cannot be empty".to_string());
    }
    if trimmed.starts_with("http://") {
        return Err("Invalid webhook URL: HTTPS is required (HTTP is not allowed)".to_string());
    }
    if !trimmed.starts_with("https://") {
        return Err("Invalid webhook URL: must start with https://".to_string());
    }
    let parsed = reqwest::Url::parse(trimmed)
        .map_err(|_| "Invalid webhook URL: malformed URL".to_string())?;
    if parsed.scheme() != "https" {
        return Err("Invalid webhook URL: HTTPS is required".to_string());
    }
    let Some(host) = parsed.host_str() else {
        return Err("Invalid webhook URL: missing host".to_string());
    };
    if host.is_empty() || host.starts_with('.') || host.ends_with('.') || host.contains("..") {
        return Err("Invalid webhook URL: invalid host".to_string());
    }
    if host.parse::<std::net::IpAddr>().is_err() {
        let valid_label = |label: &str| {
            !label.is_empty()
                && label.len() <= 63
                && label
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '-')
                && !label.starts_with('-')
                && !label.ends_with('-')
        };
        if !host.split('.').all(valid_label) {
            return Err("Invalid webhook URL: invalid host".to_string());
        }
    }
    Ok(())
}

/// Create a new webhook subscription.
pub async fn create_subscription_route(
    State(state): State<Arc<AppState>>,
    Json(payload): Json<CreateSubscriptionRequest>,
) -> Result<(StatusCode, Json<WebhookSubscription>), (StatusCode, Json<serde_json::Value>)> {
    let trimmed_url = payload.url.trim();
    if let Err(message) = validate_https_webhook_url(trimmed_url) {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": message })),
        ));
    }

    // SSRF guard (#1116): refuse targets that resolve to private, loopback,
    // link-local or metadata addresses. Delivery checks again.
    if let Err(err) = state.webhook_guard.validate_url(trimmed_url).await {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": err.to_string() })),
        ));
    }

    let trimmed_secret = payload.secret.trim();
    if trimmed_secret.is_empty() {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({
                "error": "Secret cannot be empty"
            })),
        ));
    }

    let subscription_id = format!("sub_{}", Uuid::new_v4().simple());
    let event_types = if payload.event_types.is_empty() {
        vec!["*".to_string()]
    } else {
        payload.event_types
    };

    if let Some(pool) = &state.postgres {
        sqlx::query(
            "INSERT INTO webhook_subscriptions (id, url, secret, event_types) VALUES ($1, $2, $3, $4)",
        )
        .bind(&subscription_id)
        .bind(trimmed_url)
        .bind(trimmed_secret)
        .bind(&event_types)
        .execute(pool)
        .await
        .map_err(|error| {
            tracing::error!(%error, "failed to persist webhook subscription");
            (
                StatusCode::SERVICE_UNAVAILABLE,
                Json(serde_json::json!({
                    "error": "webhook subscription storage unavailable"
                })),
            )
        })?;
    }

    let subscription = add_webhook_subscription(
        &state.db,
        subscription_id,
        trimmed_url.to_string(),
        trimmed_secret.to_string(),
        event_types,
    );

    Ok((StatusCode::CREATED, Json(subscription)))
}

/// Retrieve all registered webhook subscriptions.
#[utoipa::path(
    get,
    path = "/webhooks/subscriptions",
    responses(
        (status = 200, description = "Registered webhook subscriptions", body = [WebhookSubscription]),
    ),
    tag = "webhooks"
)]
pub async fn list_subscriptions_route(
    State(state): State<Arc<AppState>>,
) -> Json<Vec<WebhookSubscription>> {
    Json(list_webhook_subscriptions(&state.db))
}

/// Admin-only listing of registered webhooks (`GET /webhooks`).
#[utoipa::path(
    get,
    path = "/webhooks",
    responses(
        (status = 200, description = "Registered webhooks", body = [WebhookSubscription]),
        (status = 403, description = "Admin role required", body = crate::routes::tx::AppError),
    ),
    tag = "webhooks"
)]
pub async fn list_webhooks_route(
    State(state): State<Arc<AppState>>,
    headers: axum::http::HeaderMap,
) -> Result<Json<Vec<WebhookSubscription>>, (StatusCode, Json<crate::routes::tx::AppError>)> {
    let is_admin = headers
        .get("x-admin-token")
        .and_then(|value| value.to_str().ok())
        .map(|token| {
            std::env::var("ADMIN_TOKEN")
                .ok()
                .filter(|expected| !expected.is_empty())
                .is_some_and(|expected| expected == token)
        })
        .unwrap_or(false);
    if !is_admin {
        return Err((
            StatusCode::FORBIDDEN,
            Json(crate::routes::tx::AppError {
                code: StatusCode::FORBIDDEN.as_u16(),
                message: "admin role required to list webhooks".to_string(),
            }),
        ));
    }
    Ok(Json(list_webhook_subscriptions(&state.db)))
}

/// Retrieve a single webhook subscription by identifier.
#[utoipa::path(
    get,
    path = "/webhooks/subscriptions/{id}",
    params(("id" = String, Path, description = "Webhook subscription identifier")),
    responses(
        (status = 200, description = "Webhook subscription", body = WebhookSubscription),
        (status = 404, description = "Subscription not found", body = crate::routes::tx::AppError),
    ),
    tag = "webhooks"
)]
pub async fn get_subscription_route(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<WebhookSubscription>, (StatusCode, Json<crate::routes::tx::AppError>)> {
    match get_webhook_subscription(&state.db, &id) {
        Some(sub) => Ok(Json(sub)),
        None => Err(crate::routes::tx::AppError::not_found(format!(
            "webhook subscription '{id}' not found"
        ))),
    }
}

/// Delete a webhook subscription by identifier.
pub async fn delete_subscription_route(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    if let Some(pool) = &state.postgres {
        sqlx::query("DELETE FROM webhook_subscriptions WHERE id = $1")
            .bind(&id)
            .execute(pool)
            .await
            .map_err(|error| {
                tracing::error!(%error, subscription_id = %id, "failed to delete webhook subscription");
                (
                    StatusCode::SERVICE_UNAVAILABLE,
                    Json(serde_json::json!({
                        "error": "webhook subscription storage unavailable"
                    })),
                )
            })?;
    }
    if delete_webhook_subscription(&state.db, &id) {
        Ok((
            StatusCode::OK,
            Json(serde_json::json!({
                "deleted": true,
                "id": id
            })),
        ))
    } else {
        Err((
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({
                "error": format!("Webhook subscription '{id}' not found")
            })),
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::ssrf::test_support::MockResolver;
    use super::*;
    use crate::db::new_shared_db;
    use crate::routes::tx::new_shared_rate_limiter;
    use axum::routing::{get, post};
    use axum::Router;
    use std::net::SocketAddr;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use tokio::net::TcpListener;

    /// Client for tests whose receiver listens on loopback, so private
    /// targets must be allowed.
    fn local_test_client() -> WebhookClient {
        WebhookClient::new(
            WebhookTargetGuard::new(SsrfPolicy::allow_private()),
            Duration::from_secs(10),
        )
        .unwrap()
    }

    /// Start a receiver on 127.0.0.1 that counts hits. Returns its port.
    async fn spawn_counting_receiver(hits: Arc<AtomicUsize>) -> u16 {
        let app = Router::new().route(
            "/hook",
            post(move || {
                let hits = hits.clone();
                async move {
                    hits.fetch_add(1, Ordering::SeqCst);
                    StatusCode::OK
                }
            }),
        );
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        tokio::spawn(async move {
            axum::serve(listener, app).await.unwrap();
        });
        port
    }

    fn test_subscription(url: String) -> WebhookSubscription {
        WebhookSubscription {
            id: "sub-ssrf".to_string(),
            url,
            secret: "key".to_string(),
            event_types: vec!["*".to_string()],
            active: true,
            created_at: Utc::now(),
        }
    }

    fn test_payload() -> WebhookPayload {
        WebhookPayload {
            id: "evt-ssrf".to_string(),
            event: "bounty_updated".to_string(),
            timestamp: Utc::now(),
            bounty_id: "bounty-1".to_string(),
            data: serde_json::json!({}),
        }
    }

    fn fast_retry() -> RetryConfig {
        RetryConfig {
            max_attempts: 3,
            initial_delay: Duration::from_millis(5),
            backoff_factor: 1.0,
            max_delay: Duration::from_millis(10),
        }
    }

    /// Start a local mock receiver that always answers `status` with `body`.
    async fn spawn_body_receiver(status: StatusCode, body: Vec<u8>) -> SocketAddr {
        let app = Router::new().route(
            "/hook",
            post(move || {
                let body = body.clone();
                async move { (status, axum::body::Body::from(body)) }
            }),
        );
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            axum::serve(listener, app).await.unwrap();
        });
        addr
    }

    #[tokio::test]
    async fn oversized_4xx_body_is_truncated_to_configured_cap() {
        // A 1 MiB error body must not be buffered in full (regression for #1265).
        let attempts = Arc::new(AtomicUsize::new(0));
        let counting = Arc::clone(&attempts);
        let app = Router::new().route(
            "/hook",
            post(move || {
                counting.fetch_add(1, Ordering::SeqCst);
                async move {
                    (
                        StatusCode::BAD_REQUEST,
                        axum::body::Body::from("x".repeat(1024 * 1024)),
                    )
                }
            }),
        );
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            axum::serve(listener, app).await.unwrap();
        });

        let result = deliver_webhook_payload(
            &local_test_client(),
            &test_subscription(format!("http://{addr}/hook")),
            &test_payload(),
            &fast_retry(),
        )
        .await;

        match result {
            Err(WebhookDeliveryError::ClientError(status, text)) => {
                assert_eq!(status, StatusCode::BAD_REQUEST);
                assert_eq!(
                    text.len(),
                    MAX_WEBHOOK_ERROR_BODY_BYTES,
                    "error body must be capped at {MAX_WEBHOOK_ERROR_BODY_BYTES} bytes"
                );
                assert!(
                    text.bytes().all(|byte| byte == b'x'),
                    "captured body should only contain the repeated payload byte"
                );
            }
            other => panic!("expected a bounded ClientError, got {other:?}"),
        }
        assert_eq!(
            attempts.load(Ordering::SeqCst),
            1,
            "a 400 response must not be retried"
        );
    }

    #[tokio::test]
    async fn error_body_with_invalid_utf8_is_read_lossily() {
        // Invalid UTF-8 (and a byte sequence split at the cap) must never
        // turn a diagnostic read into a failed delivery path.
        let addr = spawn_body_receiver(
            StatusCode::BAD_REQUEST,
            vec![0xff; MAX_WEBHOOK_ERROR_BODY_BYTES * 2],
        )
        .await;

        let result = deliver_webhook_payload(
            &local_test_client(),
            &test_subscription(format!("http://{addr}/hook")),
            &test_payload(),
            &fast_retry(),
        )
        .await;

        match result {
            Err(WebhookDeliveryError::ClientError(status, text)) => {
                assert_eq!(status, StatusCode::BAD_REQUEST);
                assert!(
                    text.contains('\u{fffd}'),
                    "invalid UTF-8 must be replaced with U+FFFD"
                );
                assert!(
                    text.chars().count() <= MAX_WEBHOOK_ERROR_BODY_BYTES,
                    "lossy decode must not grow the body beyond the byte cap in characters"
                );
            }
            other => panic!("expected a ClientError with a lossy body, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn delivery_to_blocked_ip_literal_is_rejected_without_sending() {
        let hits = Arc::new(AtomicUsize::new(0));
        let port = spawn_counting_receiver(hits.clone()).await;
        let client = WebhookClient::new(
            WebhookTargetGuard::with_resolver(SsrfPolicy::strict(), MockResolver::new()),
            Duration::from_secs(5),
        )
        .unwrap();

        for url in [
            format!("http://127.0.0.1:{port}/hook"),
            format!("http://[::ffff:127.0.0.1]:{port}/hook"),
            format!("http://2130706433:{port}/hook"),
        ] {
            let result = deliver_webhook_payload(
                &client,
                &test_subscription(url.clone()),
                &test_payload(),
                &fast_retry(),
            )
            .await;
            assert!(
                matches!(result, Err(WebhookDeliveryError::RejectedTarget(_))),
                "{url}: expected RejectedTarget, got {result:?}"
            );
        }
        assert_eq!(
            hits.load(Ordering::SeqCst),
            0,
            "no request may reach the receiver"
        );
    }

    #[tokio::test]
    async fn dns_rebinding_to_loopback_is_blocked_at_delivery() {
        let hits = Arc::new(AtomicUsize::new(0));
        let port = spawn_counting_receiver(hits.clone()).await;

        // First lookup (registration) gets a public address. Every later
        // lookup (delivery) gets loopback, where the receiver listens.
        let resolver = MockResolver::new()
            .answer("rebind.example", &["93.184.215.14"])
            .answer("rebind.example", &["127.0.0.1"]);
        let guard = WebhookTargetGuard::with_resolver(SsrfPolicy::strict(), resolver.clone());
        let url = format!("http://rebind.example:{port}/hook");

        guard
            .validate_url(&url)
            .await
            .expect("registration sees the public address and accepts the URL");

        let client = WebhookClient::new(guard, Duration::from_secs(5)).unwrap();
        let result = deliver_webhook_payload(
            &client,
            &test_subscription(url),
            &test_payload(),
            &fast_retry(),
        )
        .await;

        assert!(
            matches!(result, Err(WebhookDeliveryError::RejectedTarget(ref msg)) if msg.contains("127.0.0.1")),
            "expected RejectedTarget naming the rebound address, got {result:?}"
        );
        assert_eq!(
            hits.load(Ordering::SeqCst),
            0,
            "rebound address must never be contacted"
        );
        assert_eq!(
            resolver.lookup_count("rebind.example"),
            2,
            "delivery must resolve again (once) instead of reusing the registration answer or retrying"
        );
    }

    #[tokio::test]
    async fn delivery_connects_to_the_address_the_guard_resolved() {
        // With the dev override on, a hostname mapped to loopback by the
        // guard's resolver is delivered to. This shows the HTTP client uses
        // the guarded resolver: "hook.test" does not exist in real DNS.
        let hits = Arc::new(AtomicUsize::new(0));
        let port = spawn_counting_receiver(hits.clone()).await;
        let resolver = MockResolver::new().answer("hook.test", &["127.0.0.1"]);
        let client = WebhookClient::new(
            WebhookTargetGuard::with_resolver(SsrfPolicy::allow_private(), resolver),
            Duration::from_secs(5),
        )
        .unwrap();

        let result = deliver_webhook_payload(
            &client,
            &test_subscription(format!("http://hook.test:{port}/hook")),
            &test_payload(),
            &fast_retry(),
        )
        .await;
        assert!(result.is_ok(), "got {result:?}");
        assert_eq!(hits.load(Ordering::SeqCst), 1);
    }

    #[tokio::test]
    async fn redirects_are_not_followed() {
        // A public-looking receiver that redirects to an internal address
        // must not cause a second request.
        let hits = Arc::new(AtomicUsize::new(0));
        let internal_port = spawn_counting_receiver(hits.clone()).await;
        let location = format!("http://127.0.0.1:{internal_port}/hook");
        let redirector = Router::new().route(
            "/hook",
            post(move || {
                let location = location.clone();
                async move {
                    (
                        StatusCode::TEMPORARY_REDIRECT,
                        [(axum::http::header::LOCATION, location)],
                    )
                }
            }),
        );
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let redirect_port = listener.local_addr().unwrap().port();
        tokio::spawn(async move {
            axum::serve(listener, redirector).await.unwrap();
        });

        let result = deliver_webhook_payload(
            &local_test_client(),
            &test_subscription(format!("http://127.0.0.1:{redirect_port}/hook")),
            &test_payload(),
            &RetryConfig {
                max_attempts: 1,
                ..fast_retry()
            },
        )
        .await;
        assert!(result.is_err(), "a 3xx is not a successful delivery");
        assert_eq!(
            hits.load(Ordering::SeqCst),
            0,
            "redirect target must not be contacted"
        );
    }

    #[test]
    fn test_hmac_sha256_generation_and_verification() {
        let secret = "top-secret-signing-key";
        let body = br#"{"event":"bounty_claimed","bounty_id":"0xabc123"}"#;

        let signature = compute_hmac_sha256(secret, body);
        assert!(!signature.is_empty());
        assert!(verify_hmac_sha256(secret, body, &signature));

        let wrong_secret = "different-key";
        assert!(!verify_hmac_sha256(wrong_secret, body, &signature));

        let tampered_body = br#"{"event":"bounty_claimed","bounty_id":"0xabc999"}"#;
        assert!(!verify_hmac_sha256(secret, tampered_body, &signature));

        assert!(!verify_hmac_sha256(secret, body, "invalidhex!"));
    }

    #[test]
    fn test_event_matching_wildcard_and_specific() {
        let sub_wildcard = WebhookSubscription {
            id: "sub-1".to_string(),
            url: "https://example.com".to_string(),
            secret: "s".to_string(),
            event_types: vec!["*".to_string()],
            active: true,
            created_at: Utc::now(),
        };
        assert!(subscription_matches_event(&sub_wildcard, "bounty_created"));
        assert!(subscription_matches_event(&sub_wildcard, "bounty_claimed"));

        let sub_specific = WebhookSubscription {
            id: "sub-2".to_string(),
            url: "https://example.com".to_string(),
            secret: "s".to_string(),
            event_types: vec!["bounty_claimed".to_string(), "bounty_completed".to_string()],
            active: true,
            created_at: Utc::now(),
        };
        assert!(subscription_matches_event(&sub_specific, "bounty_claimed"));
        assert!(subscription_matches_event(
            &sub_specific,
            "bounty_completed"
        ));
        assert!(!subscription_matches_event(&sub_specific, "bounty_created"));

        let sub_inactive = WebhookSubscription {
            id: "sub-3".to_string(),
            url: "https://example.com".to_string(),
            secret: "s".to_string(),
            event_types: vec!["*".to_string()],
            active: false,
            created_at: Utc::now(),
        };
        assert!(!subscription_matches_event(&sub_inactive, "bounty_claimed"));
    }

    #[test]
    fn test_backoff_delay_calculation() {
        let config = RetryConfig {
            max_attempts: 4,
            initial_delay: Duration::from_millis(100),
            backoff_factor: 2.0,
            max_delay: Duration::from_millis(1000),
        };

        assert_eq!(calculate_backoff_delay(1, &config), Duration::ZERO);
        assert_eq!(
            calculate_backoff_delay(2, &config),
            Duration::from_millis(200)
        );
        assert_eq!(
            calculate_backoff_delay(3, &config),
            Duration::from_millis(400)
        );
        assert_eq!(
            calculate_backoff_delay(4, &config),
            Duration::from_millis(800)
        );
    }

    #[tokio::test]
    async fn test_successful_webhook_delivery_with_signature_check() {
        let secret = "delivery-test-secret";
        let captured_signature = Arc::new(tokio::sync::Mutex::new(String::new()));
        let captured_body = Arc::new(tokio::sync::Mutex::new(Vec::new()));

        let sig_clone = Arc::clone(&captured_signature);
        let body_clone = Arc::clone(&captured_body);

        let receiver_app = Router::new().route(
            "/webhook",
            post(
                move |headers: axum::http::HeaderMap, body: axum::body::Bytes| {
                    let sig = sig_clone.clone();
                    let b = body_clone.clone();
                    async move {
                        if let Some(val) = headers.get("X-MergeMint-Signature") {
                            let mut lock = sig.lock().await;
                            *lock = val.to_str().unwrap_or_default().to_string();
                        }
                        let mut b_lock = b.lock().await;
                        *b_lock = body.to_vec();
                        StatusCode::OK
                    }
                },
            ),
        );

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            axum::serve(listener, receiver_app).await.unwrap();
        });

        let target_url = format!("http://{addr}/webhook");
        let subscription = WebhookSubscription {
            id: "sub-test".to_string(),
            url: target_url,
            secret: secret.to_string(),
            event_types: vec!["*".to_string()],
            active: true,
            created_at: Utc::now(),
        };

        let payload = WebhookPayload {
            id: "evt-123".to_string(),
            event: "bounty_claimed".to_string(),
            timestamp: Utc::now(),
            bounty_id: "bounty-999".to_string(),
            data: serde_json::json!({ "status": "claimed" }),
        };

        let client = local_test_client();
        let config = RetryConfig::default();

        let result = deliver_webhook_payload(&client, &subscription, &payload, &config).await;
        assert!(result.is_ok());

        let sig_header = captured_signature.lock().await.clone();
        assert!(sig_header.starts_with("sha256="));
        let sig_hex = sig_header.strip_prefix("sha256=").unwrap();

        let raw_body = captured_body.lock().await.clone();
        assert!(verify_hmac_sha256(secret, &raw_body, sig_hex));
    }

    #[tokio::test]
    async fn test_webhook_retry_success_after_transient_failures() {
        let attempts_count = Arc::new(AtomicUsize::new(0));
        let count_clone = Arc::clone(&attempts_count);

        let receiver_app = Router::new().route(
            "/flaky",
            post(move || {
                let count = count_clone.clone();
                async move {
                    let current = count.fetch_add(1, Ordering::SeqCst);
                    if current < 2 {
                        StatusCode::INTERNAL_SERVER_ERROR
                    } else {
                        StatusCode::OK
                    }
                }
            }),
        );

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            axum::serve(listener, receiver_app).await.unwrap();
        });

        let subscription = WebhookSubscription {
            id: "flaky-sub".to_string(),
            url: format!("http://{addr}/flaky"),
            secret: "key".to_string(),
            event_types: vec!["*".to_string()],
            active: true,
            created_at: Utc::now(),
        };

        let payload = WebhookPayload {
            id: "evt-flaky".to_string(),
            event: "bounty_updated".to_string(),
            timestamp: Utc::now(),
            bounty_id: "bounty-flaky".to_string(),
            data: serde_json::json!({}),
        };

        let config = RetryConfig {
            max_attempts: 3,
            initial_delay: Duration::from_millis(10),
            backoff_factor: 1.5,
            max_delay: Duration::from_millis(100),
        };

        let client = local_test_client();
        let result = deliver_webhook_payload(&client, &subscription, &payload, &config).await;
        assert!(result.is_ok());
        assert_eq!(attempts_count.load(Ordering::SeqCst), 3);
    }

    #[tokio::test]
    async fn test_webhook_retry_exceeded_on_persistent_500() {
        let attempts_count = Arc::new(AtomicUsize::new(0));
        let count_clone = Arc::clone(&attempts_count);

        let receiver_app = Router::new().route(
            "/broken",
            post(move || {
                let count = count_clone.clone();
                async move {
                    count.fetch_add(1, Ordering::SeqCst);
                    StatusCode::INTERNAL_SERVER_ERROR
                }
            }),
        );

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            axum::serve(listener, receiver_app).await.unwrap();
        });

        let subscription = WebhookSubscription {
            id: "broken-sub".to_string(),
            url: format!("http://{addr}/broken"),
            secret: "key".to_string(),
            event_types: vec!["*".to_string()],
            active: true,
            created_at: Utc::now(),
        };

        let payload = WebhookPayload {
            id: "evt-broken".to_string(),
            event: "bounty_updated".to_string(),
            timestamp: Utc::now(),
            bounty_id: "bounty-1".to_string(),
            data: serde_json::json!({}),
        };

        let config = RetryConfig {
            max_attempts: 3,
            initial_delay: Duration::from_millis(10),
            backoff_factor: 1.5,
            max_delay: Duration::from_millis(100),
        };

        let client = local_test_client();
        let result = deliver_webhook_payload(&client, &subscription, &payload, &config).await;
        assert!(matches!(
            result,
            Err(WebhookDeliveryError::MaxRetriesExceeded(3, _, _))
        ));
        assert_eq!(attempts_count.load(Ordering::SeqCst), 3);
    }

    #[tokio::test]
    async fn test_webhook_no_retry_on_bad_request_client_error() {
        let attempts_count = Arc::new(AtomicUsize::new(0));
        let count_clone = Arc::clone(&attempts_count);

        let receiver_app = Router::new().route(
            "/client-err",
            post(move || {
                let count = count_clone.clone();
                async move {
                    count.fetch_add(1, Ordering::SeqCst);
                    StatusCode::BAD_REQUEST
                }
            }),
        );

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            axum::serve(listener, receiver_app).await.unwrap();
        });

        let subscription = WebhookSubscription {
            id: "err-sub".to_string(),
            url: format!("http://{addr}/client-err"),
            secret: "key".to_string(),
            event_types: vec!["*".to_string()],
            active: true,
            created_at: Utc::now(),
        };

        let payload = WebhookPayload {
            id: "evt-client".to_string(),
            event: "bounty_updated".to_string(),
            timestamp: Utc::now(),
            bounty_id: "bounty-1".to_string(),
            data: serde_json::json!({}),
        };

        let config = RetryConfig {
            max_attempts: 3,
            initial_delay: Duration::from_millis(10),
            backoff_factor: 1.5,
            max_delay: Duration::from_millis(100),
        };

        let client = local_test_client();
        let result = deliver_webhook_payload(&client, &subscription, &payload, &config).await;
        assert!(matches!(
            result,
            Err(WebhookDeliveryError::ClientError(
                StatusCode::BAD_REQUEST,
                _
            ))
        ));
        assert_eq!(attempts_count.load(Ordering::SeqCst), 1);
    }

    #[tokio::test]
    async fn test_subscription_routes_lifecycle() {
        let state = Arc::new(AppState {
            db: new_shared_db(),
            postgres: None,
            idempotency: crate::db::new_shared_idempotency_store(),
            rate_limiter: new_shared_rate_limiter(),
            bounty_broadcast: tokio::sync::broadcast::channel(16).0,
            leaderboard_cache: crate::routes::leaderboard::new_leaderboard_cache(),
            sse_keep_alive_duration: std::time::Duration::from_secs(15),
            webhook_guard: WebhookTargetGuard::with_resolver(
                SsrfPolicy::strict(),
                MockResolver::new()
                    .answer("example.com", &["93.184.215.14"])
                    .answer("internal.example", &["10.0.0.8"])
                    .answer("localhost", &["127.0.0.1", "::1"]),
            ),
            sse_limiter: Default::default(),
        });

        let router = Router::new()
            .route(
                "/webhooks/subscriptions",
                post(create_subscription_route).get(list_subscriptions_route),
            )
            .route(
                "/webhooks/subscriptions/:id",
                get(get_subscription_route).delete(delete_subscription_route),
            )
            .with_state(state.clone());

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            axum::serve(listener, router).await.unwrap();
        });

        let client = reqwest::Client::new();
        let base_url = format!("http://{addr}/webhooks/subscriptions");

        let invalid_resp = client
            .post(&base_url)
            .header("Content-Type", "application/json")
            .body(
                serde_json::to_vec(&serde_json::json!({ "url": "invalid-url", "secret": "s" }))
                    .unwrap(),
            )
            .send()
            .await
            .unwrap();
        assert_eq!(invalid_resp.status(), StatusCode::BAD_REQUEST);

        // Plain HTTP URLs must be rejected; only HTTPS is accepted.
        let http_resp = client
            .post(&base_url)
            .header("Content-Type", "application/json")
            .body(
                serde_json::to_vec(
                    &serde_json::json!({ "url": "http://example.com/hook", "secret": "s" }),
                )
                .unwrap(),
            )
            .send()
            .await
            .unwrap();
        assert_eq!(http_resp.status(), StatusCode::BAD_REQUEST);

        // Malformed hosts must be rejected.
        for bad_host in [
            "https:///hook",
            "https://-bad.example.com/hook",
            "https://bad..example.com/hook",
        ] {
            let resp = client
                .post(&base_url)
                .header("Content-Type", "application/json")
                .body(
                    serde_json::to_vec(&serde_json::json!({ "url": bad_host, "secret": "s" }))
                        .unwrap(),
                )
                .send()
                .await
                .unwrap();
            assert_eq!(
                resp.status(),
                StatusCode::BAD_REQUEST,
                "{bad_host} must be rejected"
            );
        }

        let empty_secret_resp = client
            .post(&base_url)
            .header("Content-Type", "application/json")
            .body(
                serde_json::to_vec(
                    &serde_json::json!({ "url": "https://example.com", "secret": "" }),
                )
                .unwrap(),
            )
            .send()
            .await
            .unwrap();
        assert_eq!(empty_secret_resp.status(), StatusCode::BAD_REQUEST);

        // SSRF guard: internal targets are refused at registration (#1116).
        for blocked in [
            "https://127.0.0.1:9000/hook",
            "https://localhost/hook",
            "https://169.254.169.254/latest/meta-data/",
            "https://[::1]/hook",
            "https://internal.example/hook",
        ] {
            let resp = client
                .post(&base_url)
                .header("Content-Type", "application/json")
                .body(
                    serde_json::to_vec(&serde_json::json!({ "url": blocked, "secret": "s" }))
                        .unwrap(),
                )
                .send()
                .await
                .unwrap();
            assert_eq!(
                resp.status(),
                StatusCode::BAD_REQUEST,
                "{blocked} must be refused"
            );
        }
        assert!(list_webhook_subscriptions(&state.db).is_empty());

        let create_resp = client
            .post(&base_url)
            .header("Content-Type", "application/json")
            .body(
                serde_json::to_vec(&serde_json::json!({
                    "url": "https://example.com/receiver",
                    "secret": "my-secret-key",
                    "event_types": ["bounty_claimed"]
                }))
                .unwrap(),
            )
            .send()
            .await
            .unwrap();
        assert_eq!(create_resp.status(), StatusCode::CREATED);
        let created_sub: WebhookSubscription =
            serde_json::from_slice(&create_resp.bytes().await.unwrap()).unwrap();
        assert_eq!(created_sub.url, "https://example.com/receiver");
        assert_eq!(created_sub.event_types, vec!["bounty_claimed"]);

        let list_resp = client.get(&base_url).send().await.unwrap();
        assert_eq!(list_resp.status(), StatusCode::OK);
        let subs: Vec<WebhookSubscription> =
            serde_json::from_slice(&list_resp.bytes().await.unwrap()).unwrap();
        assert_eq!(subs.len(), 1);
        assert_eq!(subs[0].id, created_sub.id);

        let get_resp = client
            .get(format!("{base_url}/{}", created_sub.id))
            .send()
            .await
            .unwrap();
        assert_eq!(get_resp.status(), StatusCode::OK);
        let fetched_sub: WebhookSubscription =
            serde_json::from_slice(&get_resp.bytes().await.unwrap()).unwrap();
        assert_eq!(fetched_sub.id, created_sub.id);

        let delete_resp = client
            .delete(format!("{base_url}/{}", created_sub.id))
            .send()
            .await
            .unwrap();
        assert_eq!(delete_resp.status(), StatusCode::OK);

        let get_after_del = client
            .get(format!("{base_url}/{}", created_sub.id))
            .send()
            .await
            .unwrap();
        assert_eq!(get_after_del.status(), StatusCode::NOT_FOUND);
    }

    #[tokio::test]
    async fn test_dispatcher_broadcast_end_to_end() {
        let secret = "broadcast-secret";
        let captured_payload = Arc::new(tokio::sync::Mutex::new(None));
        let captured_sig = Arc::new(tokio::sync::Mutex::new(String::new()));
        let captured_raw = Arc::new(tokio::sync::Mutex::new(Vec::new()));

        let payload_clone = Arc::clone(&captured_payload);
        let sig_clone = Arc::clone(&captured_sig);
        let raw_clone = Arc::clone(&captured_raw);

        let receiver_app = Router::new().route(
            "/notify",
            post(
                move |headers: axum::http::HeaderMap, body: axum::body::Bytes| {
                    let p = payload_clone.clone();
                    let s = sig_clone.clone();
                    let r = raw_clone.clone();
                    async move {
                        if let Some(val) = headers.get("X-MergeMint-Signature") {
                            let mut lock = s.lock().await;
                            *lock = val.to_str().unwrap_or_default().to_string();
                        }
                        let mut r_lock = r.lock().await;
                        *r_lock = body.to_vec();
                        if let Ok(parsed) = serde_json::from_slice::<WebhookPayload>(&body) {
                            let mut p_lock = p.lock().await;
                            *p_lock = Some(parsed);
                        }
                        StatusCode::OK
                    }
                },
            ),
        );

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            axum::serve(listener, receiver_app).await.unwrap();
        });

        let (bounty_broadcast, _) = tokio::sync::broadcast::channel(16);
        let db = new_shared_db();
        let state = Arc::new(AppState {
            db: db.clone(),
            postgres: None,
            idempotency: crate::db::new_shared_idempotency_store(),
            rate_limiter: new_shared_rate_limiter(),
            bounty_broadcast: bounty_broadcast.clone(),
            leaderboard_cache: crate::routes::leaderboard::new_leaderboard_cache(),
            sse_keep_alive_duration: std::time::Duration::from_secs(15),
            webhook_guard: Default::default(),
            sse_limiter: Default::default(),
        });

        add_webhook_subscription(
            &db,
            "sub-broadcast".to_string(),
            format!("http://{addr}/notify"),
            secret.to_string(),
            vec!["*".to_string()],
        );

        let client = local_test_client();
        let dispatcher_handle = start_webhook_dispatcher(
            state.clone(),
            client,
            RetryConfig {
                max_attempts: 2,
                initial_delay: Duration::from_millis(10),
                backoff_factor: 1.0,
                max_delay: Duration::from_millis(50),
            },
        );

        tokio::time::sleep(Duration::from_millis(50)).await;

        let _ = bounty_broadcast.send("bounty_completed:bounty-xyz-123".to_string());

        tokio::time::sleep(Duration::from_millis(150)).await;

        dispatcher_handle.abort();

        let maybe_payload = captured_payload.lock().await.clone();
        assert!(maybe_payload.is_some());
        let payload = maybe_payload.unwrap();
        assert_eq!(payload.event, "bounty_completed");
        assert_eq!(payload.bounty_id, "bounty-xyz-123");

        let sig_header = captured_sig.lock().await.clone();
        assert!(sig_header.starts_with("sha256="));
        let sig_hex = sig_header.strip_prefix("sha256=").unwrap();

        let raw_bytes = captured_raw.lock().await.clone();
        assert!(verify_hmac_sha256(secret, &raw_bytes, sig_hex));
    }

    #[test]
    fn test_sign_payload_matches_compute_hmac() {
        let body = br#"{"event":"bounty_created"}"#;
        let sig = sign_payload("secret", body);
        assert_eq!(sig, compute_hmac_sha256("secret", body));
        assert!(verify_hmac_sha256("secret", body, &sig));
    }

    #[test]
    fn test_https_url_validation() {
        assert!(validate_https_webhook_url("https://example.com/hook").is_ok());
        assert!(validate_https_webhook_url("https://sub.example.com:8443/hook").is_ok());
        assert!(validate_https_webhook_url("http://example.com/hook").is_err());
        assert!(validate_https_webhook_url("https:///hook").is_err());
        assert!(validate_https_webhook_url("https://-bad.example.com/hook").is_err());
        assert!(validate_https_webhook_url("https://bad..example.com/hook").is_err());
        assert!(validate_https_webhook_url("").is_err());
    }

    #[tokio::test]
    async fn test_delivery_queue_retries_and_signs() {
        let attempts = Arc::new(AtomicUsize::new(0));
        let captured_sig = Arc::new(tokio::sync::Mutex::new(String::new()));
        let captured_body = Arc::new(tokio::sync::Mutex::new(Vec::new()));
        let count_clone = Arc::clone(&attempts);
        let sig_clone = Arc::clone(&captured_sig);
        let body_clone = Arc::clone(&captured_body);

        let receiver_app = Router::new().route(
            "/queue",
            post(
                move |headers: axum::http::HeaderMap, body: axum::body::Bytes| {
                    let count = count_clone.clone();
                    let sig = sig_clone.clone();
                    let b = body_clone.clone();
                    async move {
                        let current = count.fetch_add(1, Ordering::SeqCst);
                        if current < 2 {
                            return StatusCode::INTERNAL_SERVER_ERROR;
                        }
                        if let Some(val) = headers.get("X-MergeMint-Signature") {
                            *sig.lock().await = val.to_str().unwrap_or_default().to_string();
                        }
                        *b.lock().await = body.to_vec();
                        StatusCode::OK
                    }
                },
            ),
        );
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            axum::serve(listener, receiver_app).await.unwrap();
        });

        let (queue, worker) = spawn_delivery_queue(
            local_test_client(),
            RetryConfig {
                max_attempts: 5,
                initial_delay: Duration::from_millis(5),
                backoff_factor: 1.0,
                max_delay: Duration::from_millis(10),
            },
            8,
        );

        let secret = "queue-secret";
        let payload = test_payload();
        assert!(queue.enqueue(DeliveryJob {
            subscription: test_subscription(format!("http://{addr}/queue")),
            payload: payload.clone(),
        }));

        tokio::time::sleep(Duration::from_millis(200)).await;
        worker.abort();

        assert_eq!(attempts.load(Ordering::SeqCst), 3);
        let sig_header = captured_sig.lock().await.clone();
        let sig_hex = sig_header.strip_prefix("sha256=").unwrap();
        let raw = captured_body.lock().await.clone();
        assert!(verify_hmac_sha256(secret, &raw, sig_hex));
    }

    #[tokio::test]
    async fn test_list_webhooks_requires_admin() {
        let state = Arc::new(AppState {
            db: new_shared_db(),
            postgres: None,
            idempotency: crate::db::new_shared_idempotency_store(),
            rate_limiter: new_shared_rate_limiter(),
            bounty_broadcast: tokio::sync::broadcast::channel(16).0,
            leaderboard_cache: crate::routes::leaderboard::new_leaderboard_cache(),
            sse_keep_alive_duration: std::time::Duration::from_secs(15),
            webhook_guard: Default::default(),
            sse_limiter: Default::default(),
        });
        add_webhook_subscription(
            &state.db,
            "sub-admin".to_string(),
            "https://example.com/hook".to_string(),
            "secret".to_string(),
            vec!["*".to_string()],
        );
        let router = Router::new()
            .route("/webhooks", get(list_webhooks_route))
            .with_state(state);
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            axum::serve(listener, router).await.unwrap();
        });

        let client = reqwest::Client::new();
        let resp = client
            .get(format!("http://{addr}/webhooks"))
            .send()
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::FORBIDDEN);

        std::env::set_var("ADMIN_TOKEN", "test-admin-token");
        let resp = client
            .get(format!("http://{addr}/webhooks"))
            .header("x-admin-token", "test-admin-token")
            .send()
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        let subs: Vec<WebhookSubscription> =
            serde_json::from_slice(&resp.bytes().await.unwrap()).unwrap();
        assert_eq!(subs.len(), 1);
    }
}
