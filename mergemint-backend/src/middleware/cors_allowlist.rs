// SPDX-License-Identifier: MIT
//! Origin-allowlist CORS middleware (#1442).
//!
//! Origins come from `ALLOWED_ORIGINS` (comma separated). When unset, only
//! `http://localhost:3000` is allowed. Preflight (`OPTIONS` with
//! `Access-Control-Request-Method`) from an unlisted origin gets 403; other
//! requests from unlisted origins get no CORS headers.

use axum::{
    body::Body,
    extract::Request,
    http::{header, HeaderValue, Method, StatusCode},
    middleware::Next,
    response::Response,
};

pub const ALLOWED_ORIGINS_ENV: &str = "ALLOWED_ORIGINS";
const DEFAULT_ORIGIN: &str = "http://localhost:3000";

pub fn parse_origins(raw: &str) -> Vec<String> {
    raw.split(',')
        .map(|s| s.trim().trim_end_matches('/').to_string())
        .filter(|s| !s.is_empty() && s != "*")
        .collect()
}

pub fn allowed_origins() -> Vec<String> {
    match std::env::var(ALLOWED_ORIGINS_ENV) {
        Ok(v) => parse_origins(&v),
        Err(_) => vec![DEFAULT_ORIGIN.to_string()],
    }
}

pub async fn cors_allowlist(req: Request, next: Next) -> Response {
    cors_with(allowed_origins(), req, next).await
}

pub async fn cors_with(allowed: Vec<String>, req: Request, next: Next) -> Response {
    let origin = req
        .headers()
        .get(header::ORIGIN)
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);
    let Some(origin) = origin else {
        return next.run(req).await;
    };
    let ok = allowed.iter().any(|o| *o == origin);
    let is_preflight = req.method() == Method::OPTIONS
        && req.headers().contains_key(header::ACCESS_CONTROL_REQUEST_METHOD);

    if !ok {
        if is_preflight {
            return Response::builder()
                .status(StatusCode::FORBIDDEN)
                .body(Body::empty())
                .unwrap();
        }
        return next.run(req).await;
    }

    let mut res = if is_preflight {
        Response::builder()
            .status(StatusCode::NO_CONTENT)
            .body(Body::empty())
            .unwrap()
    } else {
        next.run(req).await
    };
    let h = res.headers_mut();
    if let Ok(v) = HeaderValue::from_str(&origin) {
        h.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, v);
    }
    h.insert(header::VARY, HeaderValue::from_static("Origin"));
    if is_preflight {
        h.insert(
            header::ACCESS_CONTROL_ALLOW_METHODS,
            HeaderValue::from_static("GET, POST, PUT, DELETE, OPTIONS"),
        );
        h.insert(
            header::ACCESS_CONTROL_ALLOW_HEADERS,
            HeaderValue::from_static("authorization, content-type"),
        );
        h.insert(header::ACCESS_CONTROL_MAX_AGE, HeaderValue::from_static("600"));
    }
    res
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{middleware, routing::get, Router};
    use tower::ServiceExt;

    fn app() -> Router {
        Router::new()
            .route("/x", get(|| async { "ok" }))
            .layer(middleware::from_fn(|req, next| {
                cors_with(parse_origins("https://app.example.com, http://localhost:3000"), req, next)
            }))
    }

    fn preflight(origin: &str) -> Request {
        Request::builder()
            .method("OPTIONS")
            .uri("/x")
            .header("origin", origin)
            .header("access-control-request-method", "GET")
            .body(Body::empty())
            .unwrap()
    }

    #[tokio::test]
    async fn allowed_origin_preflight_ok() {
        let r = app().oneshot(preflight("https://app.example.com")).await.unwrap();
        assert_eq!(r.status(), StatusCode::NO_CONTENT);
        assert_eq!(
            r.headers()[header::ACCESS_CONTROL_ALLOW_ORIGIN],
            "https://app.example.com"
        );
    }

    #[tokio::test]
    async fn unlisted_origin_preflight_forbidden() {
        let r = app().oneshot(preflight("https://evil.example")).await.unwrap();
        assert_eq!(r.status(), StatusCode::FORBIDDEN);
    }

    #[tokio::test]
    async fn unlisted_origin_gets_no_cors_headers() {
        let req = Request::builder()
            .uri("/x")
            .header("origin", "https://evil.example")
            .body(Body::empty())
            .unwrap();
        let r = app().oneshot(req).await.unwrap();
        assert!(r.headers().get(header::ACCESS_CONTROL_ALLOW_ORIGIN).is_none());
    }
}
