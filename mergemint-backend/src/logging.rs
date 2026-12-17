use axum::{
    body::Body,
    extract::Request,
    http::{HeaderMap, HeaderName, HeaderValue},
    middleware::Next,
    response::Response,
};
use std::time::Instant;
use tracing::{info, Span};
use tracing_subscriber::{
    fmt::{format::FmtSpan, time::UtcTime},
    layer::SubscriberExt,
    util::SubscriberInitExt,
    EnvFilter,
};
use uuid::Uuid;

/// Header used to propagate the trace ID between clients and the backend.
pub const REQUEST_ID_HEADER: &str = "x-request-id";

/// Environment variable controlling the log level filter.
pub const LOG_LEVEL_ENV: &str = "LOG_LEVEL";

/// Extract the trace ID from the incoming request headers, or generate a new one.
///
/// If the `X-Request-ID` header is present and contains a valid UTF-8 value, it is
/// used as the trace ID. Otherwise a new UUID v4 is generated.
pub fn extract_or_generate_trace_id(headers: &HeaderMap) -> String {
    headers
        .get(REQUEST_ID_HEADER)
        .and_then(|value| value.to_str().ok())
        .map(|value| value.trim())
        .filter(|value| !value.is_empty())
        .map(|value| value.to_string())
        .unwrap_or_else(|| Uuid::new_v4().to_string())
}

/// Initialize the global tracing subscriber with a JSON formatter.
///
/// The log level is read from the `LOG_LEVEL` environment variable, defaulting to
/// `info` when unset or invalid.
pub fn init_logging() {
    let filter = EnvFilter::try_from_default_env()
        .or_else(|_| EnvFilter::try_new(std::env::var(LOG_LEVEL_ENV).unwrap_or_else(|_| "info".to_string())))
        .unwrap_or_else(|_| EnvFilter::new("info"));

    tracing_subscriber::registry()
        .with(filter)
        .with(
            tracing_subscriber::fmt::layer()
                .json()
                .with_timer(UtcTime::rfc_3339())
                .with_span_events(FmtSpan::CLOSE)
                .with_current_span(true)
                .with_span_list(true),
        )
        .init();
}

/// Middleware that generates or propagates a trace ID and logs each request as a
/// structured JSON line containing `trace_id`, `method`, `path`, `status_code` and
/// `duration_ms`.
pub async fn trace_middleware(mut request: Request, next: Next) -> Response {
    let trace_id = extract_or_generate_trace_id(request.headers());
    let method = request.method().clone();
    let path = request.uri().path().to_string();

    // Propagate the trace ID downstream via request extensions and headers.
    request.extensions_mut().insert(TraceId(trace_id.clone()));
    if let Ok(header_value) = HeaderValue::from_str(&trace_id) {
        request
            .headers_mut()
            .insert(HeaderName::from_static(REQUEST_ID_HEADER), header_value);
    }

    let span = tracing::info_span!(
        "request",
        trace_id = %trace_id,
        method = %method,
        path = %path,
    );

    let start = Instant::now();
    let mut response = next.run(request).await;
    let duration_ms = start.elapsed().as_secs_f64() * 1000.0;
    let status_code = response.status().as_u16();

    // Echo the trace ID back to the client.
    if let Ok(header_value) = HeaderValue::from_str(&trace_id) {
        response
            .headers_mut()
            .insert(HeaderName::from_static(REQUEST_ID_HEADER), header_value);
    }

    let _guard = span.enter();
    info!(
        trace_id = %trace_id,
        method = %method,
        path = %path,
        status_code = status_code,
        duration_ms = duration_ms,
        "request completed"
    );

    response
}

/// Newtype wrapper for the trace ID stored in request extensions.
#[derive(Debug, Clone)]
pub struct TraceId(pub String);

impl TraceId {
    /// Return the trace ID as a string slice.
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// Convenience helper to build a response body from a string (used in tests).
#[allow(dead_code)]
pub fn empty_body() -> Body {
    Body::empty()
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{routing::get, Router};
    use std::sync::{Arc, Mutex};
    use tracing_subscriber::fmt::MakeWriter;

    /// A `MakeWriter` that captures all written bytes into a shared buffer.
    #[derive(Clone, Default)]
    struct CaptureWriter {
        buffer: Arc<Mutex<Vec<u8>>>,
    }

    impl CaptureWriter {
        fn contents(&self) -> String {
            let guard = self.buffer.lock().unwrap();
            String::from_utf8_lossy(&guard).to_string()
        }
    }

    struct CaptureGuard {
        buffer: Arc<Mutex<Vec<u8>>>,
    }

    impl std::io::Write for CaptureGuard {
        fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
            self.buffer.lock().unwrap().extend_from_slice(buf);
            Ok(buf.len())
        }

        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }

    impl<'a> MakeWriter<'a> for CaptureWriter {
        type Writer = CaptureGuard;

        fn make_writer(&'a self) -> Self::Writer {
            CaptureGuard {
                buffer: self.buffer.clone(),
            }
        }
    }

    async fn handler() -> &'static str {
        "ok"
    }

    #[tokio::test]
    async fn request_produces_json_log_line_with_required_fields() {
        let writer = CaptureWriter::default();
        let subscriber = tracing_subscriber::registry()
            .with(EnvFilter::new("info"))
            .with(
                tracing_subscriber::fmt::layer()
                    .json()
                    .with_writer(writer.clone()),
            );

        let _guard = tracing::subscriber::set_default(subscriber);

        let app = Router::new()
            .route("/test", get(handler))
            .layer(axum::middleware::from_fn(trace_middleware));

        let request = Request::builder()
            .method("GET")
            .uri("/test")
            .header(REQUEST_ID_HEADER, "test-trace-id-123")
            .body(Body::empty())
            .unwrap();

        let response = app.oneshot(request).await.unwrap();
        assert_eq!(response.status(), 200);

        let logs = writer.contents();
        let line = logs
            .lines()
            .find(|line| line.contains("request completed"))
            .expect("expected a 'request completed' log line");

        let parsed: serde_json::Value =
            serde_json::from_str(line).expect("log line should be valid JSON");

        assert_eq!(parsed["trace_id"], "test-trace-id-123");
        assert_eq!(parsed["method"], "GET");
        assert_eq!(parsed["path"], "/test");
        assert_eq!(parsed["status_code"], 200);
        assert!(parsed["duration_ms"].is_number());
    }

    #[tokio::test]
    async fn generates_trace_id_when_header_missing() {
        let writer = CaptureWriter::default();
        let subscriber = tracing_subscriber::registry()
            .with(EnvFilter::new("info"))
            .with(
                tracing_subscriber::fmt::layer()
                    .json()
                    .with_writer(writer.clone()),
            );

        let _guard = tracing::subscriber::set_default(subscriber);

        let app = Router::new()
            .route("/test", get(handler))
            .layer(axum::middleware::from_fn(trace_middleware));

        let request = Request::builder()
            .method("GET")
            .uri("/test")
            .body(Body::empty())
            .unwrap();

        let response = app.oneshot(request).await.unwrap();
        assert_eq!(response.status(), 200);

        let logs = writer.contents();
        let line = logs
            .lines()
            .find(|line| line.contains("request completed"))
            .expect("expected a 'request completed' log line");

        let parsed: serde_json::Value =
            serde_json::from_str(line).expect("log line should be valid JSON");

        let trace_id = parsed["trace_id"].as_str().expect("trace_id should be a string");
        assert!(!trace_id.is_empty());
        assert!(Uuid::parse_str(trace_id).is_ok());
    }

    #[test]
    fn extract_or_generate_uses_header_when_present() {
        let mut headers = HeaderMap::new();
        headers.insert(REQUEST_ID_HEADER, HeaderValue::from_static("abc-123"));
        assert_eq!(extract_or_generate_trace_id(&headers), "abc-123");
    }

    #[test]
    fn extract_or_generate_generates_when_missing() {
        let headers = HeaderMap::new();
        let trace_id = extract_or_generate_trace_id(&headers);
        assert!(Uuid::parse_str(&trace_id).is_ok());
    }
}