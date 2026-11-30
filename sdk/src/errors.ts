/**
 * @file errors.ts
 * Typed error classes for every contract-level error the MergeMint SDK can
 * surface.  Each class extends {@link MergeMintSdkError} and carries the
 * matching `code` so callers can use `instanceof` checks or `switch (err.code)`
 * without parsing raw message strings.
 *
 * The `rawMessage` property always preserves the original simulation / RPC
 * error text so developers retain full debugging context.
 */

import { MergeMintSdkError, MergeMintErrorCode } from "./types";

// ---------------------------------------------------------------------------
// Base helper
// ---------------------------------------------------------------------------

/**
 * Creates a typed SDK error while preserving the original RPC/simulation
 * message in `rawMessage`.
 */
export class ContractError extends MergeMintSdkError {
  /** The unmodified error string returned by the Soroban RPC / simulation. */
  public readonly rawMessage: string;

  constructor(message: string, code: MergeMintErrorCode, rawMessage: string, details?: unknown) {
    super(message, code, details);
    this.rawMessage = rawMessage;
    this.name = "ContractError";
    Object.setPrototypeOf(this, ContractError.prototype);
  }
}

// ---------------------------------------------------------------------------
// Per-error typed classes
// ---------------------------------------------------------------------------

/** Thrown when the contract rejects an action because the caller is not authorised. */
export class UnauthorizedError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Unauthorized: caller is not permitted to perform this action.", "UNAUTHORIZED", rawMessage, details);
    this.name = "UnauthorizedError";
    Object.setPrototypeOf(this, UnauthorizedError.prototype);
  }
}

/** Thrown when the requested bounty or contributor record does not exist. */
export class NotFoundError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Not found: the requested resource does not exist on-chain.", "NOT_FOUND", rawMessage, details);
    this.name = "NotFoundError";
    Object.setPrototypeOf(this, NotFoundError.prototype);
  }
}

/** Thrown when a simulation fails due to a contract-level error. */
export class SimulationFailedError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super(`Simulation failed: ${rawMessage}`, "SIMULATION_FAILED", rawMessage, details);
    this.name = "SimulationFailedError";
    Object.setPrototypeOf(this, SimulationFailedError.prototype);
  }
}

/** Thrown when a transaction is submitted but ultimately rejected by the network. */
export class TransactionFailedError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super(`Transaction failed: ${rawMessage}`, "TRANSACTION_FAILED", rawMessage, details);
    this.name = "TransactionFailedError";
    Object.setPrototypeOf(this, TransactionFailedError.prototype);
  }
}

/** Thrown when a method argument fails validation before any RPC call is made. */
export class InvalidArgumentError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super(`Invalid argument: ${rawMessage}`, "INVALID_ARGUMENT", rawMessage, details);
    this.name = "InvalidArgumentError";
    Object.setPrototypeOf(this, InvalidArgumentError.prototype);
  }
}

/** Thrown when the SDK is constructed with an invalid or placeholder contract id. */
export class InvalidContractIdError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super(`Invalid contract id: ${rawMessage}`, "INVALID_CONTRACT_ID", rawMessage, details);
    this.name = "InvalidContractIdError";
    Object.setPrototypeOf(this, InvalidContractIdError.prototype);
  }
}

/** Thrown when the SDK is constructed with an invalid or placeholder RPC URL. */
export class InvalidRpcUrlError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super(`Invalid RPC URL: ${rawMessage}`, "INVALID_RPC_URL", rawMessage, details);
    this.name = "InvalidRpcUrlError";
    Object.setPrototypeOf(this, InvalidRpcUrlError.prototype);
  }
}

/** Thrown when `reopen_bounty` is rejected because the bounty is past refund or already reopened. */
export class ReopenNotAllowedError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super(
      "Reopen not allowed: the bounty cannot be reopened (e.g. already reopened or refunded).",
      "INVALID_ARGUMENT",
      rawMessage,
      details
    );
    this.name = "ReopenNotAllowedError";
    Object.setPrototypeOf(this, ReopenNotAllowedError.prototype);
  }
}

/** Thrown when `submit_work` is rejected because the assignee has no work record on the bounty. */
export class SubmissionNotFoundError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super(
      "Submission not found: the assignee has no work submission registered for this bounty.",
      "NOT_FOUND",
      rawMessage,
      details
    );
    this.name = "SubmissionNotFoundError";
    Object.setPrototypeOf(this, SubmissionNotFoundError.prototype);
  }
}

/** Thrown when the contract reports `ContractPaused`. */
export class ContractPausedError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Contract paused.", "CONTRACT_PAUSED", rawMessage, details);
    this.name = "ContractPausedError";
    Object.setPrototypeOf(this, ContractPausedError.prototype);
  }
}

/** Thrown when the contract reports `AlreadyInitialized`. */
export class AlreadyInitializedError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Already initialized.", "ALREADY_INITIALIZED", rawMessage, details);
    this.name = "AlreadyInitializedError";
    Object.setPrototypeOf(this, AlreadyInitializedError.prototype);
  }
}

/** Thrown when the contract reports `NotInitialized`. */
export class NotInitializedError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Not initialized.", "NOT_INITIALIZED", rawMessage, details);
    this.name = "NotInitializedError";
    Object.setPrototypeOf(this, NotInitializedError.prototype);
  }
}

/** Thrown when the contract reports `NotPendingAdmin`. */
export class NotPendingAdminError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Not pending admin.", "NOT_PENDING_ADMIN", rawMessage, details);
    this.name = "NotPendingAdminError";
    Object.setPrototypeOf(this, NotPendingAdminError.prototype);
  }
}

/** Thrown when the contract reports `NotPendingOwner`. */
export class NotPendingOwnerError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Not pending owner.", "NOT_PENDING_OWNER", rawMessage, details);
    this.name = "NotPendingOwnerError";
    Object.setPrototypeOf(this, NotPendingOwnerError.prototype);
  }
}

/** Thrown when the contract reports `OwnerCannotBeAssignee`. */
export class OwnerCannotBeAssigneeError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Owner cannot be assignee.", "OWNER_CANNOT_BE_ASSIGNEE", rawMessage, details);
    this.name = "OwnerCannotBeAssigneeError";
    Object.setPrototypeOf(this, OwnerCannotBeAssigneeError.prototype);
  }
}

/** Thrown when the contract reports `BountyNotOpen`. */
export class BountyNotOpenError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Bounty not open.", "BOUNTY_NOT_OPEN", rawMessage, details);
    this.name = "BountyNotOpenError";
    Object.setPrototypeOf(this, BountyNotOpenError.prototype);
  }
}

/** Thrown when the contract reports `BountyAlreadyClaimed`. */
export class BountyAlreadyClaimedError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Bounty already claimed.", "BOUNTY_ALREADY_CLAIMED", rawMessage, details);
    this.name = "BountyAlreadyClaimedError";
    Object.setPrototypeOf(this, BountyAlreadyClaimedError.prototype);
  }
}

/** Thrown when the contract reports `BountyAlreadyCompleted`. */
export class BountyAlreadyCompletedError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Bounty already completed.", "BOUNTY_ALREADY_COMPLETED", rawMessage, details);
    this.name = "BountyAlreadyCompletedError";
    Object.setPrototypeOf(this, BountyAlreadyCompletedError.prototype);
  }
}

/** Thrown when the contract reports `BountyExpired`. */
export class BountyExpiredError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Bounty expired.", "BOUNTY_EXPIRED", rawMessage, details);
    this.name = "BountyExpiredError";
    Object.setPrototypeOf(this, BountyExpiredError.prototype);
  }
}

/** Thrown when the contract reports `BountyNotExpired`. */
export class BountyNotExpiredError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Bounty not expired.", "BOUNTY_NOT_EXPIRED", rawMessage, details);
    this.name = "BountyNotExpiredError";
    Object.setPrototypeOf(this, BountyNotExpiredError.prototype);
  }
}

/** Thrown when the contract reports `BountyCancelled`. */
export class BountyCancelledError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Bounty cancelled.", "BOUNTY_CANCELLED", rawMessage, details);
    this.name = "BountyCancelledError";
    Object.setPrototypeOf(this, BountyCancelledError.prototype);
  }
}

/** Thrown when the contract reports `SubmissionAlreadyExists`. */
export class SubmissionAlreadyExistsError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Submission already exists.", "SUBMISSION_ALREADY_EXISTS", rawMessage, details);
    this.name = "SubmissionAlreadyExistsError";
    Object.setPrototypeOf(this, SubmissionAlreadyExistsError.prototype);
  }
}

/** Thrown when the contract reports `SubmissionRejected`. */
export class SubmissionRejectedError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Submission rejected.", "SUBMISSION_REJECTED", rawMessage, details);
    this.name = "SubmissionRejectedError";
    Object.setPrototypeOf(this, SubmissionRejectedError.prototype);
  }
}

/** Thrown when the contract reports `MilestoneDeadlinePassed`. */
export class MilestoneDeadlinePassedError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Milestone deadline passed.", "MILESTONE_DEADLINE_PASSED", rawMessage, details);
    this.name = "MilestoneDeadlinePassedError";
    Object.setPrototypeOf(this, MilestoneDeadlinePassedError.prototype);
  }
}

/** Thrown when the contract reports `MilestoneDeadlineNotPassed`. */
export class MilestoneDeadlineNotPassedError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Milestone deadline not passed.", "MILESTONE_DEADLINE_NOT_PASSED", rawMessage, details);
    this.name = "MilestoneDeadlineNotPassedError";
    Object.setPrototypeOf(this, MilestoneDeadlineNotPassedError.prototype);
  }
}

/** Thrown when the contract reports `RewardTokenNotAllowed`. */
export class RewardTokenNotAllowedError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Reward token not allowed.", "REWARD_TOKEN_NOT_ALLOWED", rawMessage, details);
    this.name = "RewardTokenNotAllowedError";
    Object.setPrototypeOf(this, RewardTokenNotAllowedError.prototype);
  }
}

/** Thrown when the contract reports `ClaimCooldownActive`. */
export class ClaimCooldownActiveError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Claim cooldown active.", "CLAIM_COOLDOWN_ACTIVE", rawMessage, details);
    this.name = "ClaimCooldownActiveError";
    Object.setPrototypeOf(this, ClaimCooldownActiveError.prototype);
  }
}

/** Thrown when the contract reports `NothingToClaim`. */
export class NothingToClaimError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Nothing to claim.", "NOTHING_TO_CLAIM", rawMessage, details);
    this.name = "NothingToClaimError";
    Object.setPrototypeOf(this, NothingToClaimError.prototype);
  }
}

/** Thrown when the contract reports `InsufficientRewardPool`. */
export class InsufficientRewardPoolError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Insufficient reward pool.", "INSUFFICIENT_REWARD_POOL", rawMessage, details);
    this.name = "InsufficientRewardPoolError";
    Object.setPrototypeOf(this, InsufficientRewardPoolError.prototype);
  }
}

/** Thrown when the contract reports `RewardAlreadyClaimed`. */
export class RewardAlreadyClaimedError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Reward already claimed.", "REWARD_ALREADY_CLAIMED", rawMessage, details);
    this.name = "RewardAlreadyClaimedError";
    Object.setPrototypeOf(this, RewardAlreadyClaimedError.prototype);
  }
}

/** Thrown when the contract reports `AppealWindowClosed`. */
export class AppealWindowClosedError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Appeal window closed.", "APPEAL_WINDOW_CLOSED", rawMessage, details);
    this.name = "AppealWindowClosedError";
    Object.setPrototypeOf(this, AppealWindowClosedError.prototype);
  }
}

/** Thrown when the contract reports `AppealAlreadyFiled`. */
export class AppealAlreadyFiledError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Appeal already filed.", "APPEAL_ALREADY_FILED", rawMessage, details);
    this.name = "AppealAlreadyFiledError";
    Object.setPrototypeOf(this, AppealAlreadyFiledError.prototype);
  }
}

/** Thrown when the contract reports `AppealNotResolved`. */
export class AppealNotResolvedError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Appeal not resolved.", "APPEAL_NOT_RESOLVED", rawMessage, details);
    this.name = "AppealNotResolvedError";
    Object.setPrototypeOf(this, AppealNotResolvedError.prototype);
  }
}

/** Thrown when the contract reports `InsufficientFunds`. */
export class InsufficientFundsError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Insufficient funds.", "INSUFFICIENT_FUNDS", rawMessage, details);
    this.name = "InsufficientFundsError";
    Object.setPrototypeOf(this, InsufficientFundsError.prototype);
  }
}

/** Thrown when the contract reports `InvalidAmount`. */
export class InvalidAmountError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Invalid amount.", "INVALID_AMOUNT", rawMessage, details);
    this.name = "InvalidAmountError";
    Object.setPrototypeOf(this, InvalidAmountError.prototype);
  }
}

/** Thrown when the contract reports `AmountTooLarge`. */
export class AmountTooLargeError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Amount too large.", "AMOUNT_TOO_LARGE", rawMessage, details);
    this.name = "AmountTooLargeError";
    Object.setPrototypeOf(this, AmountTooLargeError.prototype);
  }
}

/** Thrown when the contract reports `EscrowLocked`. */
export class EscrowLockedError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Escrow locked.", "ESCROW_LOCKED", rawMessage, details);
    this.name = "EscrowLockedError";
    Object.setPrototypeOf(this, EscrowLockedError.prototype);
  }
}

/** Thrown when the contract reports `EscrowAlreadyReleased`. */
export class EscrowAlreadyReleasedError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Escrow already released.", "ESCROW_ALREADY_RELEASED", rawMessage, details);
    this.name = "EscrowAlreadyReleasedError";
    Object.setPrototypeOf(this, EscrowAlreadyReleasedError.prototype);
  }
}

/** Thrown when the contract reports `ContributorAlreadyRegistered`. */
export class ContributorAlreadyRegisteredError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Contributor already registered.", "CONTRIBUTOR_ALREADY_REGISTERED", rawMessage, details);
    this.name = "ContributorAlreadyRegisteredError";
    Object.setPrototypeOf(this, ContributorAlreadyRegisteredError.prototype);
  }
}

/** Thrown when the contract reports `ContributorNotRegistered`. */
export class ContributorNotRegisteredError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Contributor not registered.", "CONTRIBUTOR_NOT_REGISTERED", rawMessage, details);
    this.name = "ContributorNotRegisteredError";
    Object.setPrototypeOf(this, ContributorNotRegisteredError.prototype);
  }
}

/** Thrown when the contract reports `ContributorSuspended`. */
export class ContributorSuspendedError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Contributor suspended.", "CONTRIBUTOR_SUSPENDED", rawMessage, details);
    this.name = "ContributorSuspendedError";
    Object.setPrototypeOf(this, ContributorSuspendedError.prototype);
  }
}

/** Thrown when the contract reports `CorruptedIndex`. */
export class CorruptedIndexError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Corrupted index.", "CORRUPTED_INDEX", rawMessage, details);
    this.name = "CorruptedIndexError";
    Object.setPrototypeOf(this, CorruptedIndexError.prototype);
  }
}

/** Thrown when the contract reports `IndexOutOfBounds`. */
export class IndexOutOfBoundsError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Index out of bounds.", "INDEX_OUT_OF_BOUNDS", rawMessage, details);
    this.name = "IndexOutOfBoundsError";
    Object.setPrototypeOf(this, IndexOutOfBoundsError.prototype);
  }
}

/** Thrown when the contract reports `StorageFull`. */
export class StorageFullError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Storage full.", "STORAGE_FULL", rawMessage, details);
    this.name = "StorageFullError";
    Object.setPrototypeOf(this, StorageFullError.prototype);
  }
}

/** Thrown when the contract reports `StorageKeyMissing`. */
export class StorageKeyMissingError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Storage key missing.", "STORAGE_KEY_MISSING", rawMessage, details);
    this.name = "StorageKeyMissingError";
    Object.setPrototypeOf(this, StorageKeyMissingError.prototype);
  }
}

/** Thrown when the contract reports `InvalidDeadline`. */
export class InvalidDeadlineError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Invalid deadline.", "INVALID_DEADLINE", rawMessage, details);
    this.name = "InvalidDeadlineError";
    Object.setPrototypeOf(this, InvalidDeadlineError.prototype);
  }
}

/** Thrown when the contract reports `InvalidTitle`. */
export class InvalidTitleError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Invalid title.", "INVALID_TITLE", rawMessage, details);
    this.name = "InvalidTitleError";
    Object.setPrototypeOf(this, InvalidTitleError.prototype);
  }
}

/** Thrown when the contract reports `InvalidDescription`. */
export class InvalidDescriptionError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Invalid description.", "INVALID_DESCRIPTION", rawMessage, details);
    this.name = "InvalidDescriptionError";
    Object.setPrototypeOf(this, InvalidDescriptionError.prototype);
  }
}

/** Thrown when the contract reports `InvalidToken`. */
export class InvalidTokenError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Invalid token.", "INVALID_TOKEN", rawMessage, details);
    this.name = "InvalidTokenError";
    Object.setPrototypeOf(this, InvalidTokenError.prototype);
  }
}

/** Thrown when the contract reports `InvalidState`. */
export class InvalidStateError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Invalid state.", "INVALID_STATE", rawMessage, details);
    this.name = "InvalidStateError";
    Object.setPrototypeOf(this, InvalidStateError.prototype);
  }
}

/** Thrown when the contract reports `InvalidMilestone`. */
export class InvalidMilestoneError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Invalid milestone.", "INVALID_MILESTONE", rawMessage, details);
    this.name = "InvalidMilestoneError";
    Object.setPrototypeOf(this, InvalidMilestoneError.prototype);
  }
}

/** Thrown when the contract reports `RateLimitExceeded`. */
export class RateLimitExceededError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Rate limit exceeded.", "RATE_LIMIT_EXCEEDED", rawMessage, details);
    this.name = "RateLimitExceededError";
    Object.setPrototypeOf(this, RateLimitExceededError.prototype);
  }
}

/** Thrown when the contract reports `OperationNotAllowed`. */
export class OperationNotAllowedError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Operation not allowed.", "OPERATION_NOT_ALLOWED", rawMessage, details);
    this.name = "OperationNotAllowedError";
    Object.setPrototypeOf(this, OperationNotAllowedError.prototype);
  }
}

/** Thrown when the contract reports `AlreadyProcessed`. */
export class AlreadyProcessedError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Already processed.", "ALREADY_PROCESSED", rawMessage, details);
    this.name = "AlreadyProcessedError";
    Object.setPrototypeOf(this, AlreadyProcessedError.prototype);
  }
}

/** Thrown when the contract reports `NotProcessed`. */
export class NotProcessedError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Not processed.", "NOT_PROCESSED", rawMessage, details);
    this.name = "NotProcessedError";
    Object.setPrototypeOf(this, NotProcessedError.prototype);
  }
}

/** Thrown when the contract reports `UpgradeNotAllowed`. */
export class UpgradeNotAllowedError extends ContractError {
  constructor(rawMessage: string, details?: unknown) {
    super("Upgrade not allowed.", "UPGRADE_NOT_ALLOWED", rawMessage, details);
    this.name = "UpgradeNotAllowedError";
    Object.setPrototypeOf(this, UpgradeNotAllowedError.prototype);
  }
}


// ---------------------------------------------------------------------------
// Canonical ContractError table
// ---------------------------------------------------------------------------

/**
 * A single entry in the canonical {@link CONTRACT_ERROR_TABLE}.  Each entry
 * ties a `ContractError` variant (by its canonical message and, where
 * available, its numeric `#[contracterror]` code) to the SDK error code and
 * typed error class that should be surfaced to callers.
 */
export interface ContractErrorMapping {
  /** Canonical `ContractError` variant name as declared in `src/errors.rs`. */
  variant: string;
  /** Numeric `#[contracterror]` discriminant, when the variant declares one. */
  code?: number;
  /** Canonical message emitted by the contract for this variant. */
  message: string;
  /** SDK error code surfaced to callers. */
  sdkCode: MergeMintErrorCode;
  /** Factory that builds the typed error class for this variant. */
  create: (rawMessage: string, details?: unknown) => ContractError;
}

/**
 * Canonical mapping of every `ContractError` variant declared in
 * `src/errors.rs` to its SDK error code and typed error class.
 *
 * This table is the single source of truth used by
 * {@link parseSimulationError}; keeping it exhaustive guarantees that no
 * contract error degrades into an opaque {@link SimulationFailedError}.
 */
export const CONTRACT_ERROR_TABLE: readonly ContractErrorMapping[] = [
  // --- Generic / lifecycle -------------------------------------------------
  { variant: "ContractPaused", code: 1, message: "ContractPaused", sdkCode: "CONTRACT_PAUSED", create: (r, d) => new ContractPausedError(r, d) },
  { variant: "Unauthorized", code: 2, message: "Unauthorized", sdkCode: "UNAUTHORIZED", create: (r, d) => new UnauthorizedError(r, d) },
  { variant: "NotFound", code: 3, message: "NotFound", sdkCode: "NOT_FOUND", create: (r, d) => new NotFoundError(r, d) },
  { variant: "InvalidArgument", code: 4, message: "InvalidArgument", sdkCode: "INVALID_ARGUMENT", create: (r, d) => new InvalidArgumentError(r, d) },
  { variant: "AlreadyInitialized", code: 5, message: "AlreadyInitialized", sdkCode: "ALREADY_INITIALIZED", create: (r, d) => new AlreadyInitializedError(r, d) },
  { variant: "NotInitialized", code: 6, message: "NotInitialized", sdkCode: "NOT_INITIALIZED", create: (r, d) => new NotInitializedError(r, d) },

  // --- Admin / ownership ---------------------------------------------------
  { variant: "NotAdmin", code: 7, message: "NotAdmin", sdkCode: "UNAUTHORIZED", create: (r, d) => new UnauthorizedError(r, d) },
  { variant: "NotPendingAdmin", code: 8, message: "NotPendingAdmin", sdkCode: "NOT_PENDING_ADMIN", create: (r, d) => new NotPendingAdminError(r, d) },
  { variant: "NotPendingOwner", code: 9, message: "NotPendingOwner", sdkCode: "NOT_PENDING_OWNER", create: (r, d) => new NotPendingOwnerError(r, d) },
  { variant: "OwnerCannotBeAssignee", code: 10, message: "OwnerCannotBeAssignee", sdkCode: "OWNER_CANNOT_BE_ASSIGNEE", create: (r, d) => new OwnerCannotBeAssigneeError(r, d) },

  // --- Bounty lifecycle ----------------------------------------------------
  { variant: "BountyNotFound", code: 11, message: "BountyNotFound", sdkCode: "NOT_FOUND", create: (r, d) => new NotFoundError(r, d) },
  { variant: "BountyNotOpen", code: 12, message: "BountyNotOpen", sdkCode: "BOUNTY_NOT_OPEN", create: (r, d) => new BountyNotOpenError(r, d) },
  { variant: "BountyAlreadyClaimed", code: 13, message: "BountyAlreadyClaimed", sdkCode: "BOUNTY_ALREADY_CLAIMED", create: (r, d) => new BountyAlreadyClaimedError(r, d) },
  { variant: "BountyAlreadyCompleted", code: 14, message: "BountyAlreadyCompleted", sdkCode: "BOUNTY_ALREADY_COMPLETED", create: (r, d) => new BountyAlreadyCompletedError(r, d) },
  { variant: "BountyExpired", code: 15, message: "BountyExpired", sdkCode: "BOUNTY_EXPIRED", create: (r, d) => new BountyExpiredError(r, d) },
  { variant: "BountyNotExpired", code: 16, message: "BountyNotExpired", sdkCode: "BOUNTY_NOT_EXPIRED", create: (r, d) => new BountyNotExpiredError(r, d) },
  { variant: "BountyCancelled", code: 17, message: "BountyCancelled", sdkCode: "BOUNTY_CANCELLED", create: (r, d) => new BountyCancelledError(r, d) },
  { variant: "BountyAlreadyReopened", code: 18, message: "BountyAlreadyReopened", sdkCode: "INVALID_ARGUMENT", create: (r, d) => new ReopenNotAllowedError(r, d) },
  { variant: "ReopenNotAllowed", code: 19, message: "ReopenNotAllowed", sdkCode: "INVALID_ARGUMENT", create: (r, d) => new ReopenNotAllowedError(r, d) },

  // --- Assignment / submission --------------------------------------------
  { variant: "NotAssignee", code: 20, message: "NotAssignee", sdkCode: "UNAUTHORIZED", create: (r, d) => new UnauthorizedError(r, d) },
  { variant: "NotBountyOwner", code: 21, message: "NotBountyOwner", sdkCode: "UNAUTHORIZED", create: (r, d) => new UnauthorizedError(r, d) },
  { variant: "SubmissionNotFound", code: 22, message: "SubmissionNotFound", sdkCode: "NOT_FOUND", create: (r, d) => new SubmissionNotFoundError(r, d) },
  { variant: "SubmissionAlreadyExists", code: 23, message: "SubmissionAlreadyExists", sdkCode: "SUBMISSION_ALREADY_EXISTS", create: (r, d) => new SubmissionAlreadyExistsError(r, d) },
  { variant: "SubmissionRejected", code: 24, message: "SubmissionRejected", sdkCode: "SUBMISSION_REJECTED", create: (r, d) => new SubmissionRejectedError(r, d) },
  { variant: "MilestoneDeadlinePassed", code: 25, message: "MilestoneDeadlinePassed", sdkCode: "MILESTONE_DEADLINE_PASSED", create: (r, d) => new MilestoneDeadlinePassedError(r, d) },
  { variant: "MilestoneDeadlineNotPassed", code: 26, message: "MilestoneDeadlineNotPassed", sdkCode: "MILESTONE_DEADLINE_NOT_PASSED", create: (r, d) => new MilestoneDeadlineNotPassedError(r, d) },

  // --- Rewards / claims ----------------------------------------------------
  { variant: "RewardTokenNotAllowed", code: 27, message: "RewardTokenNotAllowed", sdkCode: "REWARD_TOKEN_NOT_ALLOWED", create: (r, d) => new RewardTokenNotAllowedError(r, d) },
  { variant: "ClaimCooldownActive", code: 28, message: "ClaimCooldownActive", sdkCode: "CLAIM_COOLDOWN_ACTIVE", create: (r, d) => new ClaimCooldownActiveError(r, d) },
  { variant: "NothingToClaim", code: 29, message: "NothingToClaim", sdkCode: "NOTHING_TO_CLAIM", create: (r, d) => new NothingToClaimError(r, d) },
  { variant: "InsufficientRewardPool", code: 30, message: "InsufficientRewardPool", sdkCode: "INSUFFICIENT_REWARD_POOL", create: (r, d) => new InsufficientRewardPoolError(r, d) },
  { variant: "RewardAlreadyClaimed", code: 31, message: "RewardAlreadyClaimed", sdkCode: "REWARD_ALREADY_CLAIMED", create: (r, d) => new RewardAlreadyClaimedError(r, d) },

  // --- Appeals -------------------------------------------------------------
  { variant: "AppealWindowClosed", code: 32, message: "AppealWindowClosed", sdkCode: "APPEAL_WINDOW_CLOSED", create: (r, d) => new AppealWindowClosedError(r, d) },
  { variant: "AppealAlreadyFiled", code: 33, message: "AppealAlreadyFiled", sdkCode: "APPEAL_ALREADY_FILED", create: (r, d) => new AppealAlreadyFiledError(r, d) },
  { variant: "AppealNotFound", code: 34, message: "AppealNotFound", sdkCode: "NOT_FOUND", create: (r, d) => new NotFoundError(r, d) },
  { variant: "AppealNotResolved", code: 35, message: "AppealNotResolved", sdkCode: "APPEAL_NOT_RESOLVED", create: (r, d) => new AppealNotResolvedError(r, d) },

  // --- Escrow / funds ------------------------------------------------------
  { variant: "InsufficientFunds", code: 36, message: "InsufficientFunds", sdkCode: "INSUFFICIENT_FUNDS", create: (r, d) => new InsufficientFundsError(r, d) },
  { variant: "InvalidAmount", code: 37, message: "InvalidAmount", sdkCode: "INVALID_AMOUNT", create: (r, d) => new InvalidAmountError(r, d) },
  { variant: "AmountTooLarge", code: 38, message: "AmountTooLarge", sdkCode: "AMOUNT_TOO_LARGE", create: (r, d) => new AmountTooLargeError(r, d) },
  { variant: "EscrowLocked", code: 39, message: "EscrowLocked", sdkCode: "ESCROW_LOCKED", create: (r, d) => new EscrowLockedError(r, d) },
  { variant: "EscrowAlreadyReleased", code: 40, message: "EscrowAlreadyReleased", sdkCode: "ESCROW_ALREADY_RELEASED", create: (r, d) => new EscrowAlreadyReleasedError(r, d) },

  // --- Contributor records -------------------------------------------------
  { variant: "ContributorNotFound", code: 41, message: "ContributorNotFound", sdkCode: "NOT_FOUND", create: (r, d) => new NotFoundError(r, d) },
  { variant: "ContributorAlreadyRegistered", code: 42, message: "ContributorAlreadyRegistered", sdkCode: "CONTRIBUTOR_ALREADY_REGISTERED", create: (r, d) => new ContributorAlreadyRegisteredError(r, d) },
  { variant: "ContributorNotRegistered", code: 43, message: "ContributorNotRegistered", sdkCode: "CONTRIBUTOR_NOT_REGISTERED", create: (r, d) => new ContributorNotRegisteredError(r, d) },
  { variant: "ContributorSuspended", code: 44, message: "ContributorSuspended", sdkCode: "CONTRIBUTOR_SUSPENDED", create: (r, d) => new ContributorSuspendedError(r, d) },

  // --- Indexing / storage --------------------------------------------------
  { variant: "CorruptedIndex", code: 45, message: "CorruptedIndex", sdkCode: "CORRUPTED_INDEX", create: (r, d) => new CorruptedIndexError(r, d) },
  { variant: "IndexOutOfBounds", code: 46, message: "IndexOutOfBounds", sdkCode: "INDEX_OUT_OF_BOUNDS", create: (r, d) => new IndexOutOfBoundsError(r, d) },
  { variant: "StorageFull", code: 47, message: "StorageFull", sdkCode: "STORAGE_FULL", create: (r, d) => new StorageFullError(r, d) },
  { variant: "StorageKeyMissing", code: 48, message: "StorageKeyMissing", sdkCode: "STORAGE_KEY_MISSING", create: (r, d) => new StorageKeyMissingError(r, d) },

  // --- Validation ----------------------------------------------------------
  { variant: "InvalidDeadline", code: 49, message: "InvalidDeadline", sdkCode: "INVALID_DEADLINE", create: (r, d) => new InvalidDeadlineError(r, d) },
  { variant: "InvalidTitle", code: 50, message: "InvalidTitle", sdkCode: "INVALID_TITLE", create: (r, d) => new InvalidTitleError(r, d) },
  { variant: "InvalidDescription", code: 51, message: "InvalidDescription", sdkCode: "INVALID_DESCRIPTION", create: (r, d) => new InvalidDescriptionError(r, d) },
  { variant: "InvalidToken", code: 52, message: "InvalidToken", sdkCode: "INVALID_TOKEN", create: (r, d) => new InvalidTokenError(r, d) },
  { variant: "InvalidState", code: 53, message: "InvalidState", sdkCode: "INVALID_STATE", create: (r, d) => new InvalidStateError(r, d) },
  { variant: "InvalidMilestone", code: 54, message: "InvalidMilestone", sdkCode: "INVALID_MILESTONE", create: (r, d) => new InvalidMilestoneError(r, d) },

  // --- Rate limiting / misc ------------------------------------------------
  { variant: "RateLimitExceeded", code: 55, message: "RateLimitExceeded", sdkCode: "RATE_LIMIT_EXCEEDED", create: (r, d) => new RateLimitExceededError(r, d) },
  { variant: "OperationNotAllowed", code: 56, message: "OperationNotAllowed", sdkCode: "OPERATION_NOT_ALLOWED", create: (r, d) => new OperationNotAllowedError(r, d) },
  { variant: "AlreadyProcessed", code: 57, message: "AlreadyProcessed", sdkCode: "ALREADY_PROCESSED", create: (r, d) => new AlreadyProcessedError(r, d) },
  { variant: "NotProcessed", code: 58, message: "NotProcessed", sdkCode: "NOT_PROCESSED", create: (r, d) => new NotProcessedError(r, d) },
  { variant: "UpgradeNotAllowed", code: 59, message: "UpgradeNotAllowed", sdkCode: "UPGRADE_NOT_ALLOWED", create: (r, d) => new UpgradeNotAllowedError(r, d) },
  { variant: "UnknownError", code: 60, message: "UnknownError", sdkCode: "SIMULATION_FAILED", create: (r, d) => new SimulationFailedError(r, d) },
];

// ---------------------------------------------------------------------------
// Simulation error parser
// ---------------------------------------------------------------------------

/**
 * Maps well-known patterns in a raw Soroban simulation / submission error
 * string to a specific typed {@link ContractError} subclass.
 *
 * Call this inside a `catch` block (or in `buildTransaction`) so that SDK
 * consumers receive typed errors instead of raw strings:
 *
 * ```ts
 * try {
 *   return await sdk.claimBounty(contributor, bountyId, source);
 * } catch (err) {
 *   throw parseSimulationError(String(err));
 * }
 * ```
 *
 * If no known pattern matches the raw message, a generic
 * {@link SimulationFailedError} is returned so the raw text is still
 * accessible.
 */
export function parseSimulationError(raw: string): ContractError {
  const lower = raw.toLowerCase();

  // A transaction-level failure wins over the operation result it carries
  // (e.g. "tx_failed: op_bad_auth" is a failed transaction, not just an auth error).
  if (
    lower.includes("transaction failed") ||
    lower.includes("tx_failed") ||
    lower.includes("op_no_account")
  ) {
    return new TransactionFailedError(raw);
  }

  // 1. Explicit legacy / heuristic patterns kept for backwards compatibility.
  // These are checked before the table so a descriptive message (e.g.
  // "submission not found") is not hidden by an ambiguous numeric code.
  if (
    lower.includes("unauthorized") ||
    lower.includes("not authorized") ||
    lower.includes("op_bad_auth") ||
    lower.includes("tx_bad_auth")
  ) {
    return new UnauthorizedError(raw);
  }

  if (
    lower.includes("not found") ||
    lower.includes("notfound") ||
    lower.includes("does not exist") ||
    lower.includes("no such") ||
    lower.includes("submission not found")
  ) {
    return new NotFoundError(raw);
  }

  if (
    lower.includes("refund_reopen") ||
    lower.includes("reopen not allowed") ||
    lower.includes("already reopened")
  ) {
    return new ReopenNotAllowedError(raw);
  }

  if (lower.includes("invalid argument") || lower.includes("invalid param")) {
    return new InvalidArgumentError(raw);
  }

  // 2. Numeric `#[contracterror]` code (e.g. "Error(Contract, #28)").
  const numericMatch = raw.match(/#(\d+)/);
  if (numericMatch) {
    const numericCode = Number(numericMatch[1]);
    const byCode = CONTRACT_ERROR_TABLE.find((entry) => entry.code === numericCode);
    if (byCode) {
      return byCode.create(raw);
    }
  }

  // 3. Canonical `ContractError` message (e.g. "Error(Contract, ClaimCooldownActive)").
  for (const entry of CONTRACT_ERROR_TABLE) {
    if (lower.includes(entry.message.toLowerCase())) {
      return entry.create(raw);
    }
  }

  // Fallthrough: preserve raw message inside a generic simulation error.
  return new SimulationFailedError(raw);
}
