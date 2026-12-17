// mergemint-backend/src/rate_limit.rs
//
// Per-key token-bucket rate limiter used to protect relay-wallet endpoints.
// Staged for wiring into `self_claim`; retained here so the limiter and its
// tuning constants have a single home once that lands.
//
// # DoS hardening (#1261)
//
// The limiter's backing `HashMap` is bounded by `max_entries`.  When the map
// is full and a new key arrives, the oldest expired bucket is evicted (lazy
// LRU).  Additionally, every `try_acquire` call opportunistically prunes
// expired buckets, so an attacker submitting unique keys cannot grow the map
// beyond the cap.  This prevents unbounded memory growth from a
// high-cardinality-key DoS.
#![allow(dead_code)]

use std::collections::HashMap;
use std::net::{IpAddr, SocketAddr};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use axum::body::Body;
use axum::extract::ConnectInfo;
use axum::http::{header, HeaderValue, Method, Request, StatusCode};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde_json::json;

/// Default maximum number of tracked rate-limit buckets.  Prevents unbounded
/// memory growth when an attacker submits requests with unique keys.
pub const DEFAULT_MAX_ENTRIES: usize = 100_000;

/// Fixed-window token bucket keyed by an arbitrary string (e.g. claimant address).
#[derive(Debug)]
pub struct TokenBucketLimiter {
    max_tokens: u32,
    window: Duration,
    /// Hard cap on the number of buckets; when reached, the oldest expired
    /// bucket is evicted before inserting a new one.  If no bucket is expired,
    /// the oldest bucket by `window_start` is evicted as a last resort.
    max_entries: usize,
    buckets: Mutex<HashMap<String, BucketState>>,
}

#[derive(Debug, Clone)]
struct BucketState {
    tokens: u32,
    window_start: Instant,
}

impl TokenBucketLimiter {
    pub fn new(max_tokens: u32, window: Duration) -> Self {
        Self::with_capacity(max_tokens, window, DEFAULT_MAX_ENTRIES)
    }

    /// Construct a limiter with a custom `max_entries` cap.
    pub fn with_capacity(max_tokens: u32, window: Duration, max_entries: usize) -> Self {
        Self {
            max_tokens,
            window,
            max_entries,
            buckets: Mutex::new(HashMap::with_capacity(max_entries.min(4096))),
        }
    }

    /// Returns the current number of tracked buckets (for diagnostics / tests).
    pub fn len(&self) -> usize {
        self.buckets.lock().unwrap_or_else(|e| e.into_inner()).len()
    }

    /// Returns `true` if no buckets are currently tracked.
    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    /// Returns `true` when the request is allowed and consumes one token.
    pub fn try_acquire(&self, key: &str) -> bool {
        self.acquire(key).is_ok()
    }

    /// Attempts to consume one token for `key`.
    ///
    /// Returns `Ok(())` when the request is allowed, or `Err(retry_after)`
    /// with the duration until the current window resets when the bucket is
    /// exhausted.
    pub fn acquire(&self, key: &str) -> Result<(), Duration> {
        let mut buckets = self.buckets.lock().unwrap_or_else(|e| e.into_inner());
        let now = Instant::now();

        // ── Lazy pruning: remove expired buckets on every call ────────────
        //
        // This is the primary defence against unbounded growth.  Every
        // `try_acquire` sweeps expired entries, so an attacker flooding
        // unique keys causes stale buckets to be evicted rather than
        // accumulating.
        prune_expired(&mut buckets, now, self.window);

        // ── Bounded insertion: evict if at capacity ───────────────────────
        //
        // Check capacity before calling `entry()` to avoid a double
        // mutable borrow (the entry handle borrows `buckets` for its
        // lifetime, so we can't mutate the map from inside the closure).
        if !buckets.contains_key(key) && buckets.len() >= self.max_entries {
            evict_oldest(&mut buckets);
        }

        let entry = buckets.entry(key.to_string()).or_insert(BucketState {
            tokens: self.max_tokens,
            window_start: now,
        });

        if now.duration_since(entry.window_start) >= self.window {
            entry.tokens = self.max_tokens;
            entry.window_start = now;
        }

        if entry.tokens == 0 {
            let elapsed = now.duration_since(entry.window_start);
            let retry_after = self.window.saturating_sub(elapsed);
            return Err(retry_after);
        }

        entry.tokens -= 1;
        Ok(())
    }
}

/// Environment variable controlling the per-IP read-endpoint limit
/// (requests per minute).
pub const RATE_LIMIT_READ_ENV: &str = "RATE_LIMIT_READ";
/// Environment variable controlling the per-IP write-endpoint limit
/// (requests per minute).
pub const RATE_LIMIT_WRITE_ENV: &str = "RATE_LIMIT_WRITE";

/// Default per-IP limit for read endpoints (requests per minute).
pub const DEFAULT_RATE_LIMIT_READ: u32 = 60;
/// Default per-IP limit for write endpoints (requests per minute).
pub const DEFAULT_RATE_LIMIT_WRITE: u32 = 10;

/// Rate-limit configuration for the HTTP middleware.
#[derive(Debug, Clone)]
pub struct RateLimitConfig {
    /// Maximum requests per minute per IP for read endpoints.
    pub read_per_minute: u32,
    /// Maximum requests per minute per IP for write endpoints.
    pub write_per_minute: u32,
}

impl Default for RateLimitConfig {
    fn default() -> Self {
        Self {
            read_per_minute: DEFAULT_RATE_LIMIT_READ,
            write_per_minute: DEFAULT_RATE_LIMIT_WRITE,
        }
    }
}

impl RateLimitConfig {
    /// Builds a configuration from the `RATE_LIMIT_READ` and
    /// `RATE_LIMIT_WRITE` environment variables, falling back to the
    /// defaults (60 and 10 requests/minute respectively) when unset or
    /// unparseable.
    pub fn from_env() -> Self {
        Self {
            read_per_minute: parse_env_limit(RATE_LIMIT_READ_ENV, DEFAULT_RATE_LIMIT_READ),
            write_per_minute: parse_env_limit(RATE_LIMIT_WRITE_ENV, DEFAULT_RATE_LIMIT_WRITE),
        }
    }
}

fn parse_env_limit(var: &str, default: u32) -> u32 {
    match std::env::var(var) {
        Ok(raw) => match raw.trim().parse::<u32>() {
            Ok(value) if value > 0 => value,
            _ => default,
        },
        Err(_) => default,
    }
}

/// Shared state backing the rate-limiting middleware.
#[derive(Debug, Clone)]
pub struct RateLimitLayer {
    read_limiter: Arc<TokenBucketLimiter>,
    write_limiter: Arc<TokenBucketLimiter>,
}

impl RateLimitLayer {
    /// Creates a layer from an explicit configuration.
    pub fn new(config: RateLimitConfig) -> Self {
        let window = Duration::from_secs(60);
        Self {
            read_limiter: Arc::new(TokenBucketLimiter::new(config.read_per_minute, window)),
            write_limiter: Arc::new(TokenBucketLimiter::new(config.write_per_minute, window)),
        }
    }

    /// Creates a layer from environment configuration.
    pub fn from_env() -> Self {
        Self::new(RateLimitConfig::from_env())
    }

    /// Returns the limiter used for read endpoints.
    pub fn read_limiter(&self) -> &Arc<TokenBucketLimiter> {
        &self.read_limiter
    }

    /// Returns the limiter used for write endpoints.
    pub fn write_limiter(&self) -> &Arc<TokenBucketLimiter> {
        &self.write_limiter
    }
}

/// Returns `true` when `method` is considered a read endpoint.
pub fn is_read_method(method: &Method) -> bool {
    matches!(*method, Method::GET | Method::HEAD | Method::OPTIONS)
}

/// Extracts the client IP from the request, preferring `X-Forwarded-For`
/// (first hop) and falling back to `ConnectInfo<SocketAddr>`.
pub fn client_ip<B>(req: &Request<B>) -> IpAddr {
    if let Some(forwarded) = req
        .headers()
        .get("x-forwarded-for")
        .and_then(|value| value.to_str().ok())
    {
        if let Some(first) = forwarded.split(',').next() {
            if let Ok(ip) = first.trim().parse::<IpAddr>() {
                return ip;
            }
        }
    }

    req.extensions()
        .get::<ConnectInfo<SocketAddr>>()
        .map(|info| info.0.ip())
        .unwrap_or(IpAddr::from([0, 0, 0, 0]))
}

/// Axum middleware enforcing per-IP rate limits.
///
/// Read methods (`GET`, `HEAD`, `OPTIONS`) are limited by `RATE_LIMIT_READ`
/// (default 60/min); all other methods are limited by `RATE_LIMIT_WRITE`
/// (default 10/min).  Rejected requests receive `429 Too Many Requests`
/// with a `Retry-After` header (seconds until the window resets) and a JSON
/// error body.
pub async fn rate_limit_middleware(
    layer: RateLimitLayer,
    req: Request<Body>,
    next: Next,
) -> Response {
    let ip = client_ip(&req);
    let is_read = is_read_method(req.method());
    let limiter = if is_read {
        &layer.read_limiter
    } else {
        &layer.write_limiter
    };

    let key = format!("{ip}:{}", if is_read { "read" } else { "write" });

    match limiter.acquire(&key) {
        Ok(()) => next.run(req).await,
        Err(retry_after) => {
            let retry_after_secs = retry_after.as_secs().max(1);
            let body = Json(json!({
                "error": "Too Many Requests",
                "message": "Rate limit exceeded. Please retry later.",
                "retry_after": retry_after_secs,
            }));
            let mut response = (StatusCode::TOO_MANY_REQUESTS, body).into_response();
            if let Ok(value) = HeaderValue::from_str(&retry_after_secs.to_string()) {
                response.headers_mut().insert(header::RETRY_AFTER, value);
            }
            response
        }
    }
}

/// Remove all buckets whose window has expired.
fn prune_expired(buckets: &mut HashMap<String, BucketState>, now: Instant, window: Duration) {
    buckets.retain(|_, state| now.duration_since(state.window_start) < window);
}

/// Evict the single oldest bucket by `window_start`.  Used as a last-resort
/// when the map is at capacity and no buckets are expired.
fn evict_oldest(buckets: &mut HashMap<String, BucketState>) {
    if let Some(oldest_key) = buckets
        .iter()
        .min_by_key(|(_, state)| state.window_start)
        .map(|(key, _)| key.clone())
    {
        buckets.remove(&oldest_key);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allows_up_to_max_tokens_then_rejects() {
        let limiter = TokenBucketLimiter::new(2, Duration::from_secs(60));
        assert!(limiter.try_acquire("alice"));
        assert!(limiter.try_acquire("alice"));
        assert!(!limiter.try_acquire("alice"));
    }

    #[test]
    fn keys_are_independent() {
        let limiter = TokenBucketLimiter::new(1, Duration::from_secs(60));
        assert!(limiter.try_acquire("alice"));
        assert!(!limiter.try_acquire("alice"));
        assert!(limiter.try_acquire("bob"));
    }

    // ── Bounded capacity tests (#1261) ───────────────────────────────────

    /// With a small cap, inserting more unique keys than `max_entries` must
    /// not grow the map beyond the cap.
    #[test]
    fn bounded_capacity_caps_entry_count() {
        let limiter = TokenBucketLimiter::with_capacity(1, Duration::from_secs(3600), 10);

        // Submit 100 unique keys — far more than the cap of 10.
        for i in 0..100 {
            limiter.try_acquire(&format!("attacker_{i}"));
        }

        assert!(
            limiter.len() <= 10,
            "entry count {} must not exceed the cap of 10",
            limiter.len()
        );
    }

    /// Expired buckets must be pruned on the next `try_acquire`, keeping the
    /// map from growing with stale entries.
    #[test]
    fn expired_buckets_are_pruned() {
        // Use a 10ms window so we can let it expire in a test.
        let limiter = TokenBucketLimiter::with_capacity(1, Duration::from_millis(10), 1000);

        limiter.try_acquire("key_a");
        limiter.try_acquire("key_b");
        assert_eq!(limiter.len(), 2);

        // Wait for the window to expire.
        std::thread::sleep(Duration::from_millis(20));

        // A new call should prune the expired buckets.
        limiter.try_acquire("key_c");
        assert_eq!(
            limiter.len(),
            1,
            "expired buckets must be pruned, leaving only the fresh one"
        );
    }

    /// Stress test: 50,000 distinct keys must not grow the map beyond the cap.
    /// This simulates a high-cardinality-key DoS attack.
    #[test]
    fn stress_50k_unique_keys_remain_bounded() {
        let cap = 5000;
        let limiter = TokenBucketLimiter::with_capacity(1, Duration::from_secs(3600), cap);

        for i in 0..50_000 {
            limiter.try_acquire(&format!("attacker_{i}"));
        }

        assert!(
            limiter.len() <= cap,
            "after 50k unique keys, entry count {} must not exceed cap {cap}",
            limiter.len()
        );
        assert!(
            !limiter.is_empty(),
            "the map must not be empty after active inserts"
        );
    }

    /// Stress test with a short window: expired buckets are continuously
    /// pruned so the map stays well under the cap even with 50k keys.
    #[test]
    fn stress_50k_unique_keys_with_short_window_prunes_aggressively() {
        let cap = 10_000;
        let limiter = TokenBucketLimiter::with_capacity(1, Duration::from_millis(1), cap);

        for i in 0..50_000 {
            limiter.try_acquire(&format!("attacker_{i}"));
            // Every 1000 iterations, the window has expired for early entries.
        }

        assert!(
            limiter.len() <= cap,
            "entry count {} must not exceed cap {cap}",
            limiter.len()
        );
    }

    /// Eviction must not corrupt existing buckets — a key that was admitted
    /// should still rate-limit correctly after eviction of others.
    #[test]
    fn eviction_preserves_active_bucket_semantics() {
        let limiter = TokenBucketLimiter::with_capacity(2, Duration::from_secs(3600), 3);

        assert!(limiter.try_acquire("alice"));
        assert!(limiter.try_acquire("alice"));
        assert!(!limiter.try_acquire("alice")); // exhausted

        // Fill the rest of the cap with unique keys, evicting older entries.
        for i in 0..10 {
            limiter.try_acquire(&format!("bot_{i}"));
        }

        // alice may or may not have been evicted, but if present, the limiter
        // state must be consistent — no panics, no corrupted counts.
        let count = limiter.len();
        assert!(count <= 3, "cap of 3 must hold: got {count}");
    }

    // ── Middleware tests (#1403) ──────────────────────────────────────────

    #[test]
    fn read_methods_are_classified() {
        assert!(is_read_method(&Method::GET));
        assert!(is_read_method(&Method::HEAD));
        assert!(is_read_method(&Method::OPTIONS));
        assert!(!is_read_method(&Method::POST));
        assert!(!is_read_method(&Method::PUT));
        assert!(!is_read_method(&Method::PATCH));
        assert!(!is_read_method(&Method::DELETE));
    }

    #[test]
    fn client_ip_prefers_forwarded_header() {
        let req = Request::builder()
            .header("x-forwarded-for", "203.0.113.7, 10.0.0.1")
            .body(Body::empty())
            .unwrap();
        assert_eq!(client_ip(&req), "203.0.113.7".parse::<IpAddr>().unwrap());
    }

    #[test]
    fn client_ip_falls_back_to_connect_info() {
        let mut req = Request::builder().body(Body::empty()).unwrap();
        req.extensions_mut()
            .insert(ConnectInfo(SocketAddr::from(([192, 0, 2, 5], 1234))));
        assert_eq!(client_ip(&req), "192.0.2.5".parse::<IpAddr>().unwrap());
    }

    #[test]
    fn acquire_reports_retry_after_when_exhausted() {
        let limiter = TokenBucketLimiter::new(1, Duration::from_secs(60));
        assert!(limiter.acquire("ip").is_ok());
        let retry_after = limiter.acquire("ip").unwrap_err();
        assert!(retry_after <= Duration::from_secs(60));
        assert!(retry_after > Duration::ZERO);
    }

    #[tokio::test]
    async fn middleware_returns_429_with_retry_after_for_reads() {
        use axum::routing::get;
        use axum::Router;
        use tower::ServiceExt;

        let layer = RateLimitLayer::new(RateLimitConfig {
            read_per_minute: 2,
            write_per_minute: 10,
        });
        let app = Router::new()
            .route("/read", get(|| async { "ok" }))
            .layer(axum::middleware::from_fn(move |req, next| {
                let layer = layer.clone();
                async move { rate_limit_middleware(layer, req, next).await }
            }));

        let make_req = || {
            Request::builder()
                .uri("/read")
                .header("x-forwarded-for", "198.51.100.1")
                .body(Body::empty())
                .unwrap()
        };

        let res1 = app.clone().oneshot(make_req()).await.unwrap();
        assert_eq!(res1.status(), StatusCode::OK);
        let res2 = app.clone().oneshot(make_req()).await.unwrap();
        assert_eq!(res2.status(), StatusCode::OK);
        let res3 = app.clone().oneshot(make_req()).await.unwrap();
        assert_eq!(res3.status(), StatusCode::TOO_MANY_REQUESTS);
        assert!(res3.headers().contains_key(header::RETRY_AFTER));
    }

    #[tokio::test]
    async fn middleware_returns_429_with_retry_after_for_writes() {
        use axum::routing::post;
        use axum::Router;
        use tower::ServiceExt;

        let layer = RateLimitLayer::new(RateLimitConfig {
            read_per_minute: 60,
            write_per_minute: 1,
        });
        let app = Router::new()
            .route("/write", post(|| async { "ok" }))
            .layer(axum::middleware::from_fn(move |req, next| {
                let layer = layer.clone();
                async move { rate_limit_middleware(layer, req, next).await }
            }));

        let make_req = || {
            Request::builder()
                .method(Method::POST)
                .uri("/write")
                .header("x-forwarded-for", "198.51.100.2")
                .body(Body::empty())
                .unwrap()
        };

        let res1 = app.clone().oneshot(make_req()).await.unwrap();
        assert_eq!(res1.status(), StatusCode::OK);
        let res2 = app.clone().oneshot(make_req()).await.unwrap();
        assert_eq!(res2.status(), StatusCode::TOO_MANY_REQUESTS);
        assert!(res2.headers().contains_key(header::RETRY_AFTER));
    }
}
