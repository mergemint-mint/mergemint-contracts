#![cfg_attr(
    not(test),
    warn(clippy::unwrap_used, clippy::expect_used, clippy::panic)
)]

pub mod db;
pub mod deadline_reminders;
pub mod events;
pub mod indexer;
pub mod logging;
pub mod middleware;
pub mod notifications;
pub mod openapi;
pub mod rate_limit;
pub mod reward_tokens;
pub mod routes;
pub mod security_headers;
pub mod sse_limit;
pub mod validation;
pub mod webhooks;

pub use routes::tx::AppState;

#[cfg(test)]
pub mod test_helpers;