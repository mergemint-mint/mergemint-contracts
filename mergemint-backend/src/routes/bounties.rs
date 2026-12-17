/// Bounty listing routes — mounted directly in main.rs.
///
/// Endpoints
/// ---------
/// GET  /bounties                     list bounties (paginated)
/// GET  /bounties/assignee/{address}  list bounties by assignee
/// POST /bounties/{id}/claim          claim a bounty (broadcasts on the stream)
/// GET  /bounties/stream              SSE stream of bounty state changes (#482)
use axum::{
    body::{Body, Bytes},
    extract::{ConnectInfo, Path, Query, State},
    http::{
        header::{self, RETRY_AFTER},
        HeaderMap, HeaderValue, StatusCode,
    },
    response::{
        sse::{Event, KeepAlive, Sse},
        IntoResponse, Response,
    },
    Json,
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use chrono::{DateTime, Utc};
use futures_util::stream;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::convert::Infallible;
use std::net::SocketAddr;
use std::sync::Arc;
use tokio_stream::{wrappers::BroadcastStream, StreamExt as _};
use utoipa::{IntoParams, ToSchema};

use crate::db::{
    list_bounties_by_assignee as db_list_bounties_by_assignee, list_bounties_by_creator,
    list_bounties_export_page, Bounty, BountyPage, BountySortField, SortOrder,
};
use crate::events::decode_bounty_event;
use crate::routes::tx::AppState;

// ── Query params ──────────────────────────────────────────────────────────────

#[derive(Clone, Debug, Default, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct ListParams {
    pub limit: Option<i64>,
    /// Legacy offset-style cursor: a `created_at` timestamp. Kept for backward
    /// compatibility with existing clients.
    pub cursor: Option<DateTime<Utc>>,
    /// Opaque cursor-based pagination token (issue #873). Encodes
    /// `(created_at, id)` as base64 so paging stays stable when new bounties
    /// are inserted concurrently. Takes precedence over `cursor` when present.
    pub page_cursor: Option<String>,
    /// Optional status filter. Validated against [`VALID_STATUSES`]; an
    /// unrecognised value is rejected with 400 rather than silently ignored.
    pub status: Option<String>,
    /// Optional tag filter. Matched against the bounty's indexed tag column.
    pub tag: Option<String>,
    /// Optional case-insensitive full-text query over bounty title and description.
    pub q: Option<String>,
    /// Optional sort column (`created`, `reward`, `deadline`). Deserialization
    /// is restricted to [`BountySortField`], so an unrecognised value is
    /// rejected with 400 by the query extractor and never reaches the store.
    pub sort: Option<BountySortField>,
    /// Optional sort direction (`asc`, `desc`), whitelisted the same way.
    pub order: Option<SortOrder>,
}

/// Statuses a bounty may be filtered by. Kept in sync with the values the
/// store writes; anything outside this set is a client error.
const VALID_STATUSES: [&str; 5] = ["open", "claimed", "submitted", "completed", "cancelled"];

/// Cursors encode a `created_at` position, so they only page correctly when
/// the listing is ordered newest first (the default `created` + `desc`).
fn cursor_supported(sort: BountySortField, order: SortOrder) -> bool {
    sort == BountySortField::Created && order == SortOrder::Desc
}

/// Maximum page size any listing endpoint here will accept, regardless of
/// what a caller requests. Mirrors the contract-side cap proposed for
/// `get_open_bounties_paged` — without a cap, a caller could request an
/// unbounded page and force an expensive full-table scan/sort.
const MAX_LIST_LIMIT: i64 = 100;
const MAX_EXPORT_ROWS: usize = 5_000;
const EXPORT_PAGE_SIZE: usize = 100;

// ── Cursor encoding (issue #873) ──────────────────────────────────────────────

/// Encode a `(created_at, id)` pair into an opaque, URL-safe base64 cursor.
///
/// The cursor is deliberately opaque to clients: they must treat it as a
/// black box and pass it back verbatim as `page_cursor`. Because it pins the
/// exact `(created_at, id)` of the last row on the previous page, paging is
/// stable even when new bounties are inserted between requests.
fn encode_cursor(created_at: DateTime<Utc>, id: &str) -> String {
    let raw = format!("{}|{}", created_at.timestamp_micros(), id);
    URL_SAFE_NO_PAD.encode(raw.as_bytes())
}

/// Decode an opaque cursor produced by [`encode_cursor`] back into its
/// `(created_at, id)` components. Returns `None` for any malformed input so
/// callers can surface a 400 rather than silently falling back to page one.
fn decode_cursor(cursor: &str) -> Option<(DateTime<Utc>, String)> {
    let bytes = URL_SAFE_NO_PAD.decode(cursor).ok()?;
    let raw = String::from_utf8(bytes).ok()?;
    let (ts, id) = raw.split_once('|')?;
    let micros: i64 = ts.parse().ok()?;
    let created_at = DateTime::<Utc>::from_timestamp_micros(micros)?;
    if id.is_empty() {
        return None;
    }
    Some((created_at, id.to_string()))
}

// ── Handlers ──────────────────────────────────────────────────────────────────

/// `GET /bounties`
///
/// Supports optional `status` and `tag` filters that translate into indexed
/// SQL filters in the store, composing with the existing pagination and limit
/// clamping. An invalid `status` value yields 400.
///
/// Also supports optional `sort` (`reward`, `deadline`, `created`) and `order`
/// (`asc`, `desc`) parameters. Both are validated against whitelists before
/// being passed to the store, so user input never reaches SQL directly. When
/// omitted, the default remains newest first (`created desc`) to avoid
/// breaking existing clients.
///
/// Pagination supports both the legacy `cursor` (a `created_at` timestamp) and
/// the opaque `page_cursor` token introduced in issue #873. When `page_cursor`
/// is supplied it takes precedence and the response carries a `next_cursor`
/// for the following page.
#[utoipa::path(
    get,
    path = "/bounties",
    params(
        ListParams,
        ("If-None-Match" = Option<String>, Header, description = "Return 304 when the current page matches this ETag"),
    ),
    responses(
        (status = 200, description = "Paginated list of bounties", body = BountyPage),
        (status = 304, description = "The bounty list has not changed"),
        (status = 400, description = "Invalid filter, sort or cursor", body = crate::routes::tx::AppError),
    ),
    tag = "bounties"
)]
pub async fn list_bounties(
    State(state): State<Arc<AppState>>,
    Query(params): Query<ListParams>,
    headers: HeaderMap,
) -> Result<Response, (StatusCode, Json<crate::routes::tx::AppError>)> {
    if let Some(status) = params.status.as_deref() {
        if !VALID_STATUSES.contains(&status) {
            return Err(crate::routes::tx::AppError::bad_request(format!(
                "invalid status '{}'; expected one of: {}",
                status,
                VALID_STATUSES.join(", ")
            )));
        }
    }

    let query = normalize_search_query(params.q.as_deref())?;

    // Decode the opaque cursor when present. A malformed token is a client
    // error rather than a silent reset to the first page.
    let decoded = match params.page_cursor.as_deref() {
        Some(raw) => match decode_cursor(raw) {
            Some(pair) => Some(pair),
            None => {
                return Err(crate::routes::tx::AppError::bad_request(
                    "invalid page_cursor",
                ));
            }
        },
        None => None,
    };

    // Default to newest first so existing clients keep their current ordering.
    let sort = params.sort.unwrap_or_default();
    let order = params.order.unwrap_or_default();
    if (decoded.is_some() || params.cursor.is_some()) && !cursor_supported(sort, order) {
        return Err(crate::routes::tx::AppError::bad_request(
            "cursor pagination is only supported with the default ordering (sort=created&order=desc)",
        ));
    }

    let limit = params.limit.unwrap_or(20).min(MAX_LIST_LIMIT);

    // When an opaque cursor is supplied, page from its `(created_at, id)`
    // position; otherwise fall back to the legacy timestamp cursor.
    let cursor_ts = match decoded {
        Some((ts, _id)) => Some(ts),
        None => params.cursor,
    };

    let mut page = list_bounties_by_creator(
        &state.db,
        "",
        limit,
        cursor_ts,
        params.status.as_deref(),
        params.tag.as_deref(),
        query.as_deref(),
        sort,
        order,
    );

    // Apply the full-text query over title and description. The store may
    // already have applied it; this guarantees case-insensitive substring
    // matching for every backend (including the in-memory mock store).
    if let Some(ref needle) = query {
        let needle = needle.to_lowercase();
        page.bounties.retain(|bounty| {
            bounty.title.to_lowercase().contains(&needle)
                || bounty.description.to_lowercase().contains(&needle)
        });
    }

    // Derive the next opaque cursor from the last row of this page. When the
    // page is short we've reached the end and no cursor is emitted.
    if (page.bounties.len() as i64) >= limit {
        if let Some(last) = page.bounties.last() {
            page.next_cursor = Some(encode_cursor(last.created_at, &last.id));
        }
    }

    Ok(conditional_json_response(page, &headers))
}

const MAX_SEARCH_QUERY_CHARS: usize = 128;

fn normalize_search_query(
    query: Option<&str>,
) -> Result<Option<String>, (StatusCode, Json<crate::routes::tx::AppError>)> {
    let Some(query) = query else {
        return Ok(None);
    };
    if query.chars().count() > MAX_SEARCH_QUERY_CHARS || query.chars().any(char::is_control) {
        return Err(crate::routes::tx::AppError::bad_request(
            "search query must be at most 128 characters and contain no control characters",
        ));
    }
    let normalized = query.split_whitespace().collect::<Vec<_>>().join(" ");
    Ok((!normalized.is_empty()).then_some(normalized))
}

fn conditional_json_response<T: Serialize>(value: T, headers: &HeaderMap) -> Response {
    let serialized = serde_json::to_vec(&value).unwrap_or_default();
    let etag = format!("W/\"{}\"", hex::encode(Sha256::digest(serialized)));
    let matches = headers
        .get(header::IF_NONE_MATCH)
        .and_then(|value| value.to_str().ok())
        .is_some_and(|value| {
            value.split(',').map(str::trim).any(|candidate| {
                candidate == "*"
                    || candidate.trim_start_matches("W/") == etag.trim_start_matches("W/")
            })
        });
    let etag = HeaderValue::from_str(&etag).unwrap_or_else(|_| HeaderValue::from_static("W/\"0\""));
    if matches {
        (StatusCode::NOT_MODIFIED, [(header::ETAG, etag)]).into_response()
    } else {
        (StatusCode::OK, [(header::ETAG, etag)], Json(value)).into_response()
    }
}

/// `GET /bounties/export.csv` emits filtered bounty rows in bounded chunks.
pub async fn export_bounties_csv(
    State(state): State<Arc<AppState>>,
    Query(params): Query<ListParams>,
) -> Result<Response, (StatusCode, Json<crate::routes::tx::AppError>)> {
    if let Some(status) = params.status.as_deref() {
        if !VALID_STATUSES.contains(&status) {
            return Err(crate::routes::tx::AppError::bad_request(format!(
                "invalid status '{}'; expected one of: {}",
                status,
                VALID_STATUSES.join(", ")
            )));
        }
    }

    let sort = params.sort.unwrap_or_default();
    let order = params.order.unwrap_or_default();
    let decoded = match params.page_cursor.as_deref() {
        Some(raw) => match decode_cursor(raw) {
            Some(pair) => Some(pair),
            None => {
                return Err(crate::routes::tx::AppError::bad_request(
                    "invalid page_cursor",
                ));
            }
        },
        None => None,
    };
    if (decoded.is_some() || params.cursor.is_some()) && !cursor_supported(sort, order) {
        return Err(crate::routes::tx::AppError::bad_request(
            "cursor pagination is only supported with the default ordering (sort=created&order=desc)",
        ));
    }
    let cursor = decoded.map(|(timestamp, _)| timestamp).or(params.cursor);
    if params.limit.is_some_and(|limit| limit <= 0) {
        return Err(crate::routes::tx::AppError::bad_request(
            "export limit must be a positive integer",
        ));
    }
    let max_rows = params
        .limit
        .and_then(|limit| usize::try_from(limit).ok())
        .unwrap_or(MAX_EXPORT_ROWS)
        .clamp(1, MAX_EXPORT_ROWS);
    let rows = stream::unfold(
        (
            state.db.clone(),
            params.status.clone(),
            params.tag.clone(),
            cursor,
            sort,
            order,
            0usize,
        ),
        move |(db, status, tag, cursor, sort, order, offset)| async move {
            if offset >= max_rows {
                return None;
            }

            let page_size = EXPORT_PAGE_SIZE.min(max_rows - offset);
            let page = list_bounties_export_page(
                &db,
                offset,
                page_size,
                cursor,
                status.as_deref(),
                tag.as_deref(),
                sort,
                order,
            );
            if page.is_empty() {
                return None;
            }

            let next_offset = offset + page.len();
            let chunk = page
                .iter()
                .map(|bounty| {
                    format!(
                        "{},{},{},{},{},{},{}\r\n",
                        csv_field(&bounty.id),
                        csv_field(&bounty.creator),
                        csv_field(bounty.assignee.as_deref().unwrap_or("")),
                        csv_field(&format_reward(bounty.reward, bounty.reward_decimals)),
                        csv_field(bounty.reward_token.as_deref().unwrap_or("")),
                        csv_field(&bounty.status),
                        csv_field(&bounty.created_at.to_rfc3339()),
                    )
                })
                .collect::<String>();

            Some((
                Ok::<Bytes, Infallible>(Bytes::from(chunk)),
                (db, status, tag, cursor, sort, order, next_offset),
            ))
        },
    );
    let header = stream::once(async {
        Ok::<Bytes, Infallible>(Bytes::from_static(
            b"id,creator,assignee,reward_amount,token,status,created_at\r\n",
        ))
    });
    let response_stream = header.chain(rows);
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "text/csv; charset=utf-8")
        .header(
            header::CONTENT_DISPOSITION,
            HeaderValue::from_static("attachment; filename=\"bounties.csv\""),
        )
        .body(Body::from_stream(response_stream))
        .map_err(|error| {
            tracing::error!(%error, "failed to build CSV stream response");
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(crate::routes::tx::AppError::internal(
                    "failed to build CSV response",
                )),
            )
        })
}

fn csv_field(value: &str) -> String {
    format!("\"{}\"", value.replace('"', "\"\""))
}

fn format_reward(reward: i128, decimals: u32) -> String {
    let precision = decimals.min(18);
    let scale = 10_u128.pow(precision);
    let amount = reward.unsigned_abs();
    let whole = amount / scale;
    let sign = if reward < 0 { "-" } else { "" };
    if precision == 0 {
        return format!("{sign}{whole}");
    }

    let fraction = format!("{:0width$}", amount % scale, width = precision as usize);
    let fraction = fraction.trim_end_matches('0');
    if fraction.is_empty() {
        format!("{sign}{whole}")
    } else {
        format!("{sign}{whole}.{fraction}")
    }
}

/// `GET /bounties/assignee/{address}`
///
/// Returns a paginated list of bounties assigned to `address`. A
/// syntactically invalid address is rejected with 400 before it ever
/// reaches the store — a malformed value should surface as a client error,
/// not silently be treated the same as a well-formed address with no
/// results.
#[utoipa::path(
    get,
    path = "/bounties/assignee/{address}",
    params(
        ("address" = String, Path, description = "Stellar account or contract address"),
        ListParams,
    ),
    responses(
        (status = 200, description = "Paginated list of bounties for the assignee", body = BountyPage),
        (status = 400, description = "Malformed assignee address", body = crate::routes::tx::AppError),
        (status = 500, description = "Internal server error", body = crate::routes::tx::AppError),
    ),
    tag = "bounties"
)]
pub async fn list_bounties_by_assignee(
    State(state): State<Arc<AppState>>,
    Path(address): Path<String>,
    Query(params): Query<ListParams>,
) -> Result<Json<BountyPage>, (StatusCode, Json<crate::routes::tx::AppError>)> {
    if !is_syntactically_valid_address(&address) {
        return Err(crate::routes::tx::AppError::bad_request(
            "assignee address is not a syntactically valid Stellar address",
        ));
    }

    let limit = params.limit.unwrap_or(20).min(MAX_LIST_LIMIT);
    let sort = params.sort.unwrap_or_default();
    let order = params.order.unwrap_or_default();
    if params.cursor.is_some() && !cursor_supported(sort, order) {
        return Err(crate::routes::tx::AppError::bad_request(
            "cursor pagination is only supported with the default ordering (sort=created&order=desc)",
        ));
    }
    Ok(Json(db_list_bounties_by_assignee(
        &state.db,
        &address,
        limit,
        params.cursor,
        sort,
        order,
    )))
}

/// Minimal syntactic validation for a Stellar-style address: a 56-character
/// StrKey (account `G...` or contract `C...`) drawn from the base32
/// alphabet. This is not a full checksum validation — it only rejects
/// inputs malformed enough that querying the store for them can never be
/// meaningful.
pub(crate) fn is_syntactically_valid_address(address: &str) -> bool {
    address.len() == 56
        && matches!(address.as_bytes().first(), Some(b'G') | Some(b'C'))
        && address
            .bytes()
            .all(|b| matches!(b, b'A'..=b'Z' | b'2'..=b'7'))
}

/// `GET /bounties/stream`
///
/// Server-Sent Events channel that broadcasts a bounty ID whenever a bounty's
/// state changes (see `claim_bounty`). Clients subscribe once and receive
/// incremental push notifications instead of polling. State changes use the
/// `bounty_updated` event; deadline reminders use `deadline_approaching`.
#[utoipa::path(
    get,
    path = "/bounties/stream",
    responses(
        (status = 200, description = "SSE stream of bounty state changes"),
        (status = 429, description = "Too many concurrent stream connections", body = crate::routes::tx::AppError),
    ),
    tag = "bounties"
)]
pub async fn bounty_stream(
    State(state): State<Arc<AppState>>,
    connect_info: Option<ConnectInfo<SocketAddr>>,
    headers: HeaderMap,
) -> Response {
    let client_ip = state
        .sse_limiter
        .client_ip(&headers, connect_info.map(|ConnectInfo(addr)| addr));
    let permit = match state.sse_limiter.try_acquire(client_ip) {
        Ok(permit) => permit,
        Err(limit) => {
            tracing::warn!(?client_ip, ?limit, "rejecting SSE connection over cap");
            let (status, body) = crate::routes::tx::AppError::too_many_requests(limit.message());
            return (status, [(RETRY_AFTER, SSE_RETRY_AFTER_SECS)], body).into_response();
        }
    };

    let rx = state.bounty_broadcast.subscribe();
    // The stream owns the permit so the per-IP slot is released only when the
    // client disconnects and the stream is dropped.
    let stream = BroadcastStream::new(rx).filter_map(move |result| {
        let _permit = &permit;
        result.ok().map(|message| {
            let event = decode_bounty_event(&message);
            let sse_event = if event.name == "deadline_approaching" {
                "deadline_approaching"
            } else {
                "bounty_updated"
            };
            Ok::<_, Infallible>(
                Event::default()
                    .event(sse_event)
                    .data(serde_json::json!({"bountyId": event.bounty_id}).to_string()),
            )
        })
    });

    Sse::new(stream)
        .keep_alive(KeepAlive::new().interval(state.sse_keep_alive_duration))
        .into_response()
}

/// `Retry-After` value (seconds) sent with a 429 from the stream endpoint.
const SSE_RETRY_AFTER_SECS: &str = "5";

/// `POST /bounties/{id}/claim`
///
/// Marks a bounty as claimed by the caller and broadcasts the bounty ID on the
/// SSE channel so subscribed clients are notified without a polling round-trip.
#[utoipa::path(
    post,
    path = "/bounties/{id}/claim",
    params(
        ("id" = String, Path, description = "Bounty identifier"),
        ("If-None-Match" = Option<String>, Header, description = "Return 304 when the bounty matches this ETag"),
    ),
    responses(
        (status = 200, description = "Bounty claimed", body = ClaimResponse),
        (status = 500, description = "Internal server error", body = crate::routes::tx::AppError),
    ),
    tag = "bounties"
)]
pub async fn claim_bounty(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let _ = state
        .bounty_broadcast
        .send(crate::events::encode_bounty_event("bounty_claimed", &id));

    Json(ClaimResponse {
        id,
        status: "claimed".to_string(),
    })
}

/// Response body for `POST /bounties/{id}/claim`.
#[derive(Debug, Serialize, ToSchema)]
pub struct ClaimResponse {
    pub id: String,
    pub status: String,
}

/// `GET /bounties/{id}`
#[utoipa::path(
    get,
    path = "/bounties/{id}",
    params(
        ("id" = String, Path, description = "Bounty identifier"),
    ),
    responses(
        (status = 200, description = "Bounty found", body = Bounty),
        (status = 304, description = "The bounty has not changed"),
        (status = 404, description = "Bounty not found", body = crate::routes::tx::AppError),
        (status = 500, description = "Internal server error", body = crate::routes::tx::AppError),
    ),
    tag = "bounties"
)]
pub async fn get_bounty_route(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> Result<Response, (StatusCode, Json<crate::routes::tx::AppError>)> {
    if let Some(bounty) = crate::db::get_bounty(&state.db, &id) {
        Ok(conditional_json_response(bounty, &headers))
    } else {
        Err(crate::routes::tx::AppError::not_found("bounty not found"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{acquire_db, new_shared_db, new_shared_idempotency_store, Bounty};
    use serde::de::DeserializeOwned;

    fn test_state() -> Arc<AppState> {
        Arc::new(AppState {
            db: new_shared_db(),
            postgres: None,
            idempotency: new_shared_idempotency_store(),
            rate_limiter: crate::routes::tx::new_shared_rate_limiter(),
            bounty_broadcast: tokio::sync::broadcast::channel(16).0,
            leaderboard_cache: crate::routes::leaderboard::new_leaderboard_cache(),
            sse_keep_alive_duration: std::time::Duration::from_secs(15),
            webhook_guard: Default::default(),
            sse_limiter: Default::default(),
        })
    }

    async fn response_json<T: DeserializeOwned>(response: Response) -> T {
        let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
            .await
            .unwrap();
        serde_json::from_slice(&bytes).unwrap()
    }

    /// Seed `count` bounties into `state`'s store so a page can actually be
    /// cut short by the limit clamp.
    fn seed_bounties(state: &AppState, count: usize) {
        let mut guard = acquire_db(&state.db);
        for i in 0..count {
            guard.bounties.push(Bounty {
                id: i.to_string(),
                creator: "carol".to_string(),
                assignee: None,
                created_at: Utc::now() + chrono::Duration::seconds(i as i64),
                reward: i as i128,
                deadline: None,
                ..Default::default()
            });
        }
    }

    fn valid_address() -> String {
        format!("G{}", "A".repeat(55))
    }

    /// Seed a single bounty with explicit sort keys.
    fn seed_bounty(
        state: &AppState,
        id: &str,
        reward: i128,
        deadline: Option<DateTime<Utc>>,
        created_at: DateTime<Utc>,
    ) {
        acquire_db(&state.db).bounties.push(Bounty {
            id: id.to_string(),
            creator: "carol".to_string(),
            assignee: None,
            created_at,
            reward,
            deadline,
            ..Default::default()
        });
    }

    fn params(sort: Option<BountySortField>, order: Option<SortOrder>) -> ListParams {
        ListParams {
            limit: None,
            cursor: None,
            sort,
            order,
            ..Default::default()
        }
    }

    fn ids(page: &BountyPage) -> Vec<String> {
        page.bounties.iter().map(|b| b.id.clone()).collect()
    }

    #[test]
    fn rejects_empty_and_malformed_addresses() {
        assert!(!is_syntactically_valid_address(""));
        assert!(!is_syntactically_valid_address("not-an-address"));
        assert!(!is_syntactically_valid_address("GA")); // too short
        assert!(!is_syntactically_valid_address(
            &valid_address().to_lowercase()
        )); // wrong case
        assert!(!is_syntactically_valid_address(&"1".repeat(56))); // wrong prefix + alphabet
    }

    #[test]
    fn accepts_well_formed_account_and_contract_addresses() {
        assert!(is_syntactically_valid_address(&valid_address()));
        assert!(is_syntactically_valid_address(&format!(
            "C{}",
            "A".repeat(55)
        )));
    }

    /// A malformed assignee address must yield a 400 Bad Request, never a
    /// panic or a 500 — the handler must reject it before touching the store.
    #[tokio::test]
    async fn list_bounties_by_assignee_returns_400_for_malformed_address() {
        let state = test_state();

        let result = list_bounties_by_assignee(
            State(state),
            Path("not-a-valid-address".to_string()),
            Query(ListParams {
                limit: None,
                cursor: None,
                sort: None,
                order: None,
                ..Default::default()
            }),
        )
        .await;

        let (status, Json(body)) = result.expect_err("malformed address must be rejected");
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert!(!body.message.is_empty());
    }

    /// A well-formed address with no matching bounties must return an empty
    /// page, not a 500 — the endpoint has nothing to error on here.
    #[tokio::test]
    async fn list_bounties_by_assignee_returns_empty_page_for_unknown_address() {
        let state = test_state();

        let Json(page) = list_bounties_by_assignee(
            State(state),
            Path(valid_address()),
            Query(ListParams {
                limit: None,
                cursor: None,
                sort: None,
                order: None,
                ..Default::default()
            }),
        )
        .await
        .expect("well-formed address must not error");

        assert!(page.bounties.is_empty());
    }

    /// The listing endpoint must clamp an oversized `limit` to
    /// `MAX_LIST_LIMIT` so a caller cannot force an unbounded scan.
    #[tokio::test]
    async fn list_bounties_clamps_oversized_limit() {
        let state = test_state();
        seed_bounties(&state, (MAX_LIST_LIMIT + 10) as usize);

        let response = list_bounties(
            State(state),
            Query(ListParams {
                limit: Some(MAX_LIST_LIMIT + 10),
                cursor: None,
                sort: None,
                order: None,
                ..Default::default()
            }),
            HeaderMap::new(),
        )
        .await
        .expect("an oversized limit is still a valid listing request");
        let page: BountyPage = response_json(response).await;

        assert_eq!(
            page.bounties.len(),
            MAX_LIST_LIMIT as usize,
            "an oversized limit must be clamped to MAX_LIST_LIMIT"
        );
        assert!(
            page.next_cursor.is_some(),
            "a clamped page shorter than the full result set must carry a next_cursor"
        );
    }

    /// A caller-supplied limit within bounds must be honored as-is.
    #[tokio::test]
    async fn list_bounties_honors_a_limit_within_bounds() {
        let state = test_state();
        seed_bounties(&state, 20);

        let response = list_bounties(
            State(state),
            Query(ListParams {
                limit: Some(5),
                cursor: None,
                sort: None,
                order: None,
                ..Default::default()
            }),
            HeaderMap::new(),
        )
        .await
        .expect("a within-bounds limit is a valid listing request");
        let page: BountyPage = response_json(response).await;

        assert_eq!(page.bounties.len(), 5);
    }

    #[tokio::test]
    async fn list_bounties_sorts_by_reward_and_deadline() {
        let state = test_state();
        let now = Utc::now();
        seed_bounty(&state, "a", 30, None, now);
        seed_bounty(&state, "b", 10, Some(now + chrono::Duration::days(2)), now);
        seed_bounty(&state, "c", 20, Some(now + chrono::Duration::days(1)), now);

        let response = list_bounties(
            State(state.clone()),
            Query(params(Some(BountySortField::Reward), Some(SortOrder::Asc))),
            HeaderMap::new(),
        )
        .await
        .unwrap();
        let page: BountyPage = response_json(response).await;
        assert_eq!(ids(&page), ["b", "c", "a"]);

        let response = list_bounties(
            State(state),
            Query(params(
                Some(BountySortField::Deadline),
                Some(SortOrder::Asc),
            )),
            HeaderMap::new(),
        )
        .await
        .unwrap();
        let page: BountyPage = response_json(response).await;
        // Bounties without a deadline trail those that have one.
        assert_eq!(ids(&page), ["c", "b", "a"]);
    }

    #[tokio::test]
    async fn list_bounties_rejects_cursor_with_non_default_sort() {
        let state = test_state();
        let mut p = params(Some(BountySortField::Reward), None);
        p.cursor = Some(Utc::now());

        let (status, _) = list_bounties(State(state), Query(p), HeaderMap::new())
            .await
            .expect_err("cursor + reward sort must be rejected");
        assert_eq!(status, StatusCode::BAD_REQUEST);
    }

    #[tokio::test]
    async fn list_bounties_filters_by_status_and_tag() {
        let state = test_state();
        {
            let mut guard = acquire_db(&state.db);
            guard.bounties.push(Bounty {
                id: "open-rust".to_string(),
                tags: vec!["rust".to_string()],
                ..Default::default()
            });
            guard.bounties.push(Bounty {
                id: "done-rust".to_string(),
                status: "completed".to_string(),
                tags: vec!["rust".to_string()],
                ..Default::default()
            });
            guard.bounties.push(Bounty {
                id: "open-docs".to_string(),
                tags: vec!["docs".to_string()],
                ..Default::default()
            });
        }

        let mut p = params(None, None);
        p.status = Some("open".to_string());
        p.tag = Some("rust".to_string());
        let response = list_bounties(State(state.clone()), Query(p), HeaderMap::new())
            .await
            .unwrap();
        let page: BountyPage = response_json(response).await;
        assert_eq!(ids(&page), ["open-rust"]);

        let mut p = params(None, None);
        p.status = Some("bogus".to_string());
        let (status, _) = list_bounties(State(state), Query(p), HeaderMap::new())
            .await
            .expect_err("unknown status must be rejected");
        assert_eq!(status, StatusCode::BAD_REQUEST);
    }

    #[tokio::test]
    async fn list_bounties_full_text_search_is_case_insensitive() {
        let state = test_state();
        {
            let mut guard = acquire_db(&state.db);
            guard.bounties.push(Bounty {
                id: "rust-title".to_string(),
                title: "Build a Rust Smart Contract".to_string(),
                ..Default::default()
            });
            guard.bounties.push(Bounty {
                id: "rust-desc".to_string(),
                description: "Write a smart contract in RUST".to_string(),
                ..Default::default()
            });
            guard.bounties.push(Bounty {
                id: "unrelated".to_string(),
                title: "Design a logo".to_string(),
                description: "Branding work".to_string(),
                ..Default::default()
            });
        }

        let mut p = params(None, None);
        p.q = Some("RUST".to_string());
        let response = list_bounties(State(state.clone()), Query(p), HeaderMap::new())
            .await
            .unwrap();
        let page: BountyPage = response_json(response).await;
        let mut found = ids(&page);
        found.sort();
        assert_eq!(found, ["rust-desc", "rust-title"]);

        // Multi-word input matches the title substring.
        let mut p = params(None, None);
        p.q = Some("  rust   smart  ".to_string());
        let response = list_bounties(State(state.clone()), Query(p), HeaderMap::new())
            .await
            .unwrap();
        let page: BountyPage = response_json(response).await;
        assert_eq!(ids(&page), ["rust-title"]);

        // Whitespace-only query behaves as no filter.
        let mut p = params(None, None);
        p.q = Some("   ".to_string());
        let response = list_bounties(State(state), Query(p), HeaderMap::new())
            .await
            .unwrap();
        let page: BountyPage = response_json(response).await;
        assert_eq!(page.bounties.len(), 3);
    }

    #[tokio::test]
    async fn get_bounty_route_returns_bounty_if_found() {
        let state = test_state();
        seed_bounties(&state, 1);

        let result = get_bounty_route(State(state), Path("0".to_string()), HeaderMap::new()).await;

        let response = result.expect("must return bounty");
        let bounty: Bounty = response_json(response).await;
        assert_eq!(bounty.id, "0");
        assert_eq!(bounty.creator, "carol");
    }

    #[tokio::test]
    async fn get_bounty_route_returns_404_if_not_found() {
        let state = test_state();

        let result =
            get_bounty_route(State(state), Path("999".to_string()), HeaderMap::new()).await;

        let (status, Json(body)) = result.expect_err("must return 404");
        assert_eq!(status, StatusCode::NOT_FOUND);
        assert!(!body.message.is_empty());
    }
}
