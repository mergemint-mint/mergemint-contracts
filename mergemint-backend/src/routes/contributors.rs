use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::get,
    Json, Router,
};
use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};

use crate::{
    bounties::{self, Bounty, BountyStatus},
    state::AppState,
};

const DEFAULT_LIMIT: usize = 20;
const MAX_LIMIT: usize = 100;

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ContributorHistoryItem {
    pub bounty_id: String,
    pub title: String,
    pub reward: String,
    pub status: String,
    pub completed_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ContributorHistoryPage {
    pub items: Vec<ContributorHistoryItem>,
    pub next_cursor: Option<String>,
}

#[derive(Debug, Clone, Deserialize, IntoParams)]
#[serde(rename_all = "camelCase")]
pub struct ContributorHistoryQuery {
    /// Opaque cursor returned as `nextCursor` by a previous page.
    pub cursor: Option<String>,
    /// Maximum number of items to return (default 20, max 100).
    pub limit: Option<usize>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct ErrorResponse {
    pub error: String,
}

/// Cursor payload: encodes the last item's `completedAt` plus `bountyId`
/// so paging stays stable even when multiple bounties share a timestamp.
#[derive(Debug, Clone, Serialize, Deserialize)]
struct HistoryCursor {
    completed_at: String,
    bounty_id: String,
}

impl HistoryCursor {
    fn encode(&self) -> String {
        let raw = format!("{}|{}", self.completed_at, self.bounty_id);
        base64_encode(raw.as_bytes())
    }

    fn decode(cursor: &str) -> Option<Self> {
        let bytes = base64_decode(cursor)?;
        let raw = String::from_utf8(bytes).ok()?;
        let (completed_at, bounty_id) = raw.split_once('|')?;
        if completed_at.is_empty() || bounty_id.is_empty() {
            return None;
        }
        Some(Self {
            completed_at: completed_at.to_string(),
            bounty_id: bounty_id.to_string(),
        })
    }
}

fn base64_encode(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity((input.len() + 2) / 3 * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = *chunk.get(1).unwrap_or(&0) as u32;
        let b2 = *chunk.get(2).unwrap_or(&0) as u32;
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((n >> 18) & 0x3f) as usize] as char);
        out.push(TABLE[((n >> 12) & 0x3f) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((n >> 6) & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(n & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

fn base64_decode(input: &str) -> Option<Vec<u8>> {
    fn val(c: u8) -> Option<u8> {
        match c {
            b'A'..=b'Z' => Some(c - b'A'),
            b'a'..=b'z' => Some(c - b'a' + 26),
            b'0'..=b'9' => Some(c - b'0' + 52),
            b'+' => Some(62),
            b'/' => Some(63),
            _ => None,
        }
    }
    let bytes: Vec<u8> = input.bytes().filter(|b| !b.is_ascii_whitespace()).collect();
    if bytes.is_empty() || bytes.len() % 4 != 0 {
        return None;
    }
    let mut out = Vec::with_capacity(bytes.len() / 4 * 3);
    for chunk in bytes.chunks(4) {
        let c0 = val(chunk[0])?;
        let c1 = val(chunk[1])?;
        let c2 = if chunk[2] == b'=' { None } else { Some(val(chunk[2])?) };
        let c3 = if chunk[3] == b'=' { None } else { Some(val(chunk[3])?) };
        let n = ((c0 as u32) << 18) | ((c1 as u32) << 12)
            | ((c2.unwrap_or(0) as u32) << 6)
            | (c3.unwrap_or(0) as u32);
        out.push(((n >> 16) & 0xff) as u8);
        if c2.is_some() {
            out.push(((n >> 8) & 0xff) as u8);
        }
        if c3.is_some() {
            out.push((n & 0xff) as u8);
        }
    }
    Some(out)
}

fn error_response(status: StatusCode, message: impl Into<String>) -> Response {
    (
        status,
        Json(ErrorResponse {
            error: message.into(),
        }),
    )
        .into_response()
}

fn completed_at_of(bounty: &Bounty) -> Option<String> {
    bounty
        .completed_at
        .clone()
        .or_else(|| bounty.updated_at.clone())
}

fn to_history_item(bounty: &Bounty, completed_at: String) -> ContributorHistoryItem {
    ContributorHistoryItem {
        bounty_id: bounty.id.clone(),
        title: bounty.title.clone(),
        reward: bounty.reward.clone(),
        status: BountyStatus::Completed.as_str().to_string(),
        completed_at,
    }
}

/// GET /contributors/:address/history
///
/// Returns a paginated list of a contributor's completed bounties, sorted by
/// `completedAt` descending.
#[utoipa::path(
    get,
    path = "/contributors/{address}/history",
    tag = "contributors",
    params(
        ("address" = String, Path, description = "Contributor address"),
        ContributorHistoryQuery
    ),
    responses(
        (status = 200, description = "Paginated contributor history", body = ContributorHistoryPage),
        (status = 400, description = "Invalid address or cursor", body = ErrorResponse),
        (status = 500, description = "Internal server error", body = ErrorResponse)
    )
)]
pub async fn get_contributor_history(
    State(state): State<AppState>,
    Path(address): Path<String>,
    Query(query): Query<ContributorHistoryQuery>,
) -> Response {
    if !bounties::is_syntactically_valid_address(&address) {
        return error_response(StatusCode::BAD_REQUEST, "invalid contributor address");
    }

    let limit = query
        .limit
        .unwrap_or(DEFAULT_LIMIT)
        .clamp(1, MAX_LIMIT);

    let cursor = match query.cursor.as_deref() {
        Some(raw) if !raw.is_empty() => match HistoryCursor::decode(raw) {
            Some(cursor) => Some(cursor),
            None => return error_response(StatusCode::BAD_REQUEST, "invalid cursor"),
        },
        _ => None,
    };

    let bounties = match state.bounty_index.list_bounties().await {
        Ok(bounties) => bounties,
        Err(err) => {
            tracing::error!(error = %err, "failed to load bounties for contributor history");
            return error_response(StatusCode::INTERNAL_SERVER_ERROR, "failed to load history");
        }
    };

    let mut entries: Vec<(String, ContributorHistoryItem)> = bounties
        .into_iter()
        .filter(|bounty| bounty.status == BountyStatus::Completed)
        .filter(|bounty| {
            bounty
                .assignee
                .as_deref()
                .map(|assignee| assignee.eq_ignore_ascii_case(&address))
                .unwrap_or(false)
        })
        .filter_map(|bounty| {
            let completed_at = completed_at_of(&bounty)?;
            let item = to_history_item(&bounty, completed_at.clone());
            Some((completed_at, item))
        })
        .collect();

    // Sort by completedAt descending, tie-breaking on bountyId descending for
    // deterministic ordering across pages.
    entries.sort_by(|(a_ts, a_item), (b_ts, b_item)| {
        b_ts.cmp(a_ts)
            .then_with(|| b_item.bounty_id.cmp(&a_item.bounty_id))
    });

    if let Some(cursor) = cursor {
        entries.retain(|(completed_at, item)| {
            completed_at.as_str() < cursor.completed_at.as_str()
                || (completed_at.as_str() == cursor.completed_at.as_str()
                    && item.bounty_id.as_str() < cursor.bounty_id.as_str())
        });
    }

    let has_more = entries.len() > limit;
    let page_entries: Vec<(String, ContributorHistoryItem)> =
        entries.into_iter().take(limit).collect();

    let next_cursor = if has_more {
        page_entries.last().map(|(completed_at, item)| {
            HistoryCursor {
                completed_at: completed_at.clone(),
                bounty_id: item.bounty_id.clone(),
            }
            .encode()
        })
    } else {
        None
    };

    let items = page_entries.into_iter().map(|(_, item)| item).collect();

    (
        StatusCode::OK,
        Json(ContributorHistoryPage { items, next_cursor }),
    )
        .into_response()
}

pub fn router() -> Router<AppState> {
    Router::new().route("/contributors/{address}/history", get(get_contributor_history))
}