import {
  Contract,
  SorobanRpc,
  TransactionBuilder,
  Networks,
  BASE_FEE,
  xdr,
  Address,
  nativeToScVal,
  scValToNative,
  Keypair,
} from "@stellar/stellar-sdk";

export * from "./types";
export * from "./errors";
export * from "./mock";
export * from "./wallet-adapter";

import {
  NetworkConfig,
  Bounty,
  BountyMeta,
  Contributor,
  CreateBountyParams,
  TopUpParams,
  UnclaimParams,
  ExtendDeadlineParams,
  ReopenBountyParams,
  ReassignBountyParams,
  SubmitWorkParams,
  FeeBumpRetryOptions,
  MergeMintSdkError,
  RetryOptions,
  MutationOptions,
  SimulateResult,
  BountyWatchCallback,
  WatchUnsubscribe,
} from "./types";

import { parseSimulationError, TransactionFailedError } from "./errors";

export const TESTNET: Omit<NetworkConfig, "contractId"> = {
  rpcUrl: "https://soroban-testnet.stellar.org",
  networkPassphrase: Networks.TESTNET,
};

export const MAINNET: Omit<NetworkConfig, "contractId"> = {
  // Public, keyless Stellar mainnet Soroban RPC endpoint. Replace with an
  // endpoint you operate/trust for production use.
  rpcUrl: "https://mainnet.sorobanrpc.com",
  networkPassphrase: Networks.PUBLIC,
};

/**
 * Maximum number of bounty ids a single `getBountiesByCreator` page may return.
 * Mirrors the contract-side cap so clients can validate before submitting a read.
 */
export const MAX_BOUNTIES_BY_CREATOR_LIMIT = 50;

/**
 * Builds a full `NetworkConfig` by combining a base template (e.g. `TESTNET` or `MAINNET`)
 * with a specific `contractId` and optional overrides.
 */
export function createNetworkConfig(
  base: Omit<NetworkConfig, "contractId">,
  contractId: string,
  overrides?: Partial<Omit<NetworkConfig, "contractId">>
): NetworkConfig {
  return {
    ...base,
    contractId,
    ...overrides,
  };
}

// === Helpers

function addressToScVal(address: string): xdr.ScVal {
  return new Address(address).toScVal();
}

export function symbolToScVal(value: string): xdr.ScVal {
  if (value.length > 32) {
    throw new MergeMintSdkError(`value exceeds 32-character Symbol limit: ${value}`, "INVALID_ARGUMENT");
  }
  return nativeToScVal(value, { type: "symbol" });
}

function symbolVecToScVal(values: string[]): xdr.ScVal {
  return xdr.ScVal.scvVec(
    values.map((v) => symbolToScVal(v))
  );
}

function u32ToScVal(value: number): xdr.ScVal {
  return nativeToScVal(value, { type: "u32" });
}

function i128ToScVal(value: bigint): xdr.ScVal {
  return nativeToScVal(value, { type: "i128" });
}

function vecAddressToScVal(addresses: string[]): xdr.ScVal {
  return xdr.ScVal.scvVec(
    addresses.map((addr) => new Address(addr).toScVal())
  );
}

/**
 * Encodes `Option<Vec<Address>>` as a Soroban `ScVal`: `None` is `scvVoid`
 * and `Some` is the bare vector (a `Some(...)` map would be a struct, not an
 * option). An empty vector is a valid `Some`, not `None`.
 */
export function optionVecAddressToScVal(addresses: string[] | null | undefined): xdr.ScVal {
  if (!addresses) {
    return xdr.ScVal.scvVoid();
  }
  return vecAddressToScVal(addresses);
}

/**
 * Encodes `Option<u32>` as a Soroban `ScVal`: `None` is `scvVoid` and `Some`
 * is the bare `u32` ScVal.
 */
export function optionU32ToScVal(value: number | null | undefined): xdr.ScVal {
  if (value === null || value === undefined) {
    return xdr.ScVal.scvVoid();
  }
  return u32ToScVal(value);
}

function milestoneToScVal(ms: { description: string; reward: bigint; completed: boolean }): xdr.ScVal {
  return xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: nativeToScVal("description", { type: "symbol" }),
      val: symbolToScVal(ms.description),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("reward", { type: "symbol" }),
      val: i128ToScVal(ms.reward),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("completed", { type: "symbol" }),
      val: nativeToScVal(ms.completed, { type: "bool" }),
    }),
  ]);
}

function milestonesToScVal(milestones: Array<{ description: string; reward: bigint; completed: boolean }>): xdr.ScVal {
  return xdr.ScVal.scvVec(milestones.map(milestoneToScVal));
}

function bytesNToHex(scVal: xdr.ScVal): string {
  const bytes = scVal.bytes();
  return Buffer.from(bytes).toString("hex");
}

function hexToBytesN(hex: string): xdr.ScVal {
  const buf = Buffer.from(hex, "hex");
  return xdr.ScVal.scvBytes(buf);
}

function parseBounty(raw: unknown): Bounty {
  const map = raw as Record<string, unknown>;
  const assigneesRaw = (map.assignees as Array<[unknown, unknown]>) ?? [];
  const verifiersRaw = map.required_verifiers as Array<unknown> | null;
  const tagsRaw = (map.tags as Array<unknown>) ?? [];
  const milestonesRaw = (map.milestones as Array<Record<string, unknown>>) ?? [];
  return {
    creator: map.creator as string,
    rewardAmount: BigInt(map.reward_amount as string),
    rewardToken: map.reward_token as string,
    assignees: assigneesRaw.map(([addr, share]) => ({
      address: addr as string,
      shareBp: share as number,
    })),
    maxAssignees: map.max_assignees as number,
    status: map.status as string,
    minReputation: map.min_reputation as number,
    deadline: (map.deadline as number | null) ?? null,
    requiredVerifiers: verifiersRaw?.map((v) => v as string),
    approvalThreshold: (map.approval_threshold as number) ?? 1,
    tags: tagsRaw.map((t) => t as string),
    milestones: milestonesRaw.map((ms) => ({
      description: ms.description as string,
      reward: BigInt(ms.reward as string | number),
      completed: ms.completed as boolean,
    })),
  };
}

function parseContributor(raw: unknown): Contributor {
  const map = raw as Record<string, unknown>;
  return {
    address: map.address as string,
    reputation: map.reputation as number,
    totalEarned: BigInt(map.total_earned as string),
    contributionCount: map.contribution_count as number,
    activeClaims: map.active_claims as number,
    metadata: (map.metadata as string | null) ?? null,
  };
}

// === Retry (RPC round-trip)

const NO_RETRY: RetryOptions = { attempts: 1, backoffMs: 0 };

function normalizeRetry(retry: RetryOptions | undefined): RetryOptions {
  if (!retry) return NO_RETRY;
  if (!Number.isInteger(retry.attempts) || retry.attempts < 1) {
    throw new Error(
      `Invalid retry.attempts: expected an integer >= 1, got ${retry.attempts}`
    );
  }
  if (!Number.isFinite(retry.backoffMs) || retry.backoffMs < 0) {
    throw new Error(
      `Invalid retry.backoffMs: expected a number >= 0, got ${retry.backoffMs}`
    );
  }
  return { attempts: retry.attempts, backoffMs: retry.backoffMs };
}

/** Default fee-bump retry settings: 3 attempts, doubling the fee each time. */
const DEFAULT_FEE_BUMP: FeeBumpRetryOptions = { maxRetries: 3, feeMultiplier: 2 };

function normalizeFeeBumpRetry(opts: FeeBumpRetryOptions | undefined): FeeBumpRetryOptions | null {
  if (!opts) return null;
  if (!Number.isInteger(opts.maxRetries) || opts.maxRetries < 1) {
    throw new Error(
      `Invalid feeBumpRetry.maxRetries: expected an integer >= 1, got ${opts.maxRetries}`
    );
  }
  if (!Number.isFinite(opts.feeMultiplier) || opts.feeMultiplier <= 1) {
    throw new Error(
      `Invalid feeBumpRetry.feeMultiplier: expected a number > 1, got ${opts.feeMultiplier}`
    );
  }
  return { maxRetries: opts.maxRetries, feeMultiplier: opts.feeMultiplier };
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// === SDK

/** Minimum supported contract version (semantic versioning). */
const SUPPORTED_CONTRACT_VERSION_MIN = "1.0.0";

/** Maximum supported contract version (semantic versioning). */
const SUPPORTED_CONTRACT_VERSION_MAX = "1.99.99";

/** Numeric `major.minor.patch` comparison; a plain string compare misorders `1.10.0` vs `1.9.0`. */
function compareSemver(a: string, b: string): number {
  const pa = a.split(".").map((n) => parseInt(n, 10) || 0);
  const pb = b.split(".").map((n) => parseInt(n, 10) || 0);
  for (let k = 0; k < 3; k++) {
    const d = (pa[k] ?? 0) - (pb[k] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

export class MergeMintSDK {
  private readonly rpc: SorobanRpc.Server;
  private readonly contract: Contract;
  private readonly networkPassphrase: string;
  private readonly contractId: string;
  private readonly retry: RetryOptions;
  private readonly feeBumpRetry: FeeBumpRetryOptions | null;
  private versionCheckPerformed = false;
  private readonly skipVersionCheck: boolean;

  /**
   * Creates an SDK bound to a single Soroban RPC endpoint and contract.
   *
   * @param config - Network configuration. `rpcUrl` must be a real provider
   * endpoint, `contractId` the deployed MergeMint contract, and
   * `networkPassphrase` the passphrase of the target network (see {@link TESTNET}
   * and {@link MAINNET}). Pass `retry` to make every RPC round-trip tolerate
   * transient failures — see {@link RetryOptions}. Pass `feeBumpRetry` to
   * enable exponential fee-bump retries on transaction submission under
   * congestion — see {@link FeeBumpRetryOptions}. Pass `skipVersionCheck: true`
   * to skip the lazy contract version compatibility check (advanced users only).
   * @throws {@link MergeMintSdkError} if `rpcUrl` still contains a placeholder,
   * if `contractId` is invalid, or if any retry option is out of range.
   */
  constructor(config: NetworkConfig) {
    if (!config.contractId || typeof config.contractId !== "string" || config.contractId.trim() === "") {
      throw new MergeMintSdkError("Invalid contractId: contractId must be a non-empty string.", "INVALID_CONTRACT_ID");
    }
    if (config.contractId.includes("...") || config.contractId.startsWith("0x0000000000000000000000000000000000000000000000000000000000000000")) {
      throw new MergeMintSdkError(`Invalid contractId: placeholder or null address detected in configuration: "${config.contractId}".`, "INVALID_CONTRACT_ID");
    }
    if (config.rpcUrl.includes("XCa...") || config.rpcUrl.includes("...")) {
      throw new MergeMintSdkError("Invalid RPC URL: placeholder detected in configuration. Please provide a valid Soroban RPC provider URL.", "INVALID_RPC_URL");
    }
    this.rpc = new SorobanRpc.Server(config.rpcUrl);
    this.contract = new Contract(config.contractId.trim());
    this.networkPassphrase = config.networkPassphrase;
    this.contractId = config.contractId.trim();
    this.retry = normalizeRetry(config.retry);
    this.feeBumpRetry = normalizeFeeBumpRetry(config.feeBumpRetry);
    this.skipVersionCheck = config.skipVersionCheck ?? false;
  }

  /**
   * Checks if the contract version is compatible with this SDK.
   * Called lazily on the first read operation unless `skipVersionCheck` is true.
   *
   * @throws MergeMintSdkError if the contract version is incompatible.
   */
  private async ensureCompatibleVersion(): Promise<void> {
    if (this.versionCheckPerformed || this.skipVersionCheck) return;

    this.versionCheckPerformed = true;

    try {
      const result = await this.simulateRead("version", []);
      if (!result) {
        throw new MergeMintSdkError(
          "Contract version check failed: no version returned.",
          "INCOMPATIBLE_CONTRACT"
        );
      }

      const version = String(scValToNative(result));
      if (!this.isVersionInRange(version)) {
        throw new MergeMintSdkError(
          `Incompatible contract version: "${version}". This SDK supports versions ${SUPPORTED_CONTRACT_VERSION_MIN} to ${SUPPORTED_CONTRACT_VERSION_MAX}. Upgrade the SDK or pass skipVersionCheck: true to override this check.`,
          "INCOMPATIBLE_CONTRACT"
        );
      }
    } catch (error) {
      if (error instanceof MergeMintSdkError) throw error;
      throw new MergeMintSdkError(
        `Failed to check contract version: ${error instanceof Error ? error.message : String(error)}`,
        "VERSION_CHECK_FAILED"
      );
    }
  }

  private isVersionInRange(version: string): boolean {
    return (
      compareSemver(version, SUPPORTED_CONTRACT_VERSION_MIN) >= 0 &&
      compareSemver(version, SUPPORTED_CONTRACT_VERSION_MAX) <= 0
    );
  }

  // === Read methods (no transaction needed)

  /**
   * Reads a single bounty by id.
   *
   * @param bountyId - Bounty id as a hex-encoded `BytesN<32>` string.
   * @returns The decoded {@link Bounty}, or `null` when the contract account is
   * unreachable, the simulation errors, or no bounty exists for that id.
   * @throws {@link MergeMintSdkError} if `bountyId` is not valid hex, or if the
   * RPC transport fails on every attempt allowed by the configured retry policy,
   * or if the contract version is incompatible with this SDK.
   */
  async getBounty(bountyId: string): Promise<Bounty | null> {
    await this.ensureCompatibleVersion();
    const result = await this.simulateRead("get_bounty", [hexToBytesN(bountyId)]);
    if (result === null || result === undefined) {
      return null;
    }
    return parseBounty(result);
  }

  /**
   * Reads a page of bounty ids created by `creator`.
   *
   * @param bountyId - Bounty id as a hex-encoded `BytesN<32>` string.
   * @returns The {@link BountyMeta}, or `null` when the contract account is
   * unreachable, the simulation errors, or no metadata exists for that id.
   * @throws {@link MergeMintSdkError} if `bountyId` is not valid hex, or if the
   * RPC transport fails on every attempt allowed by the configured retry policy.
   */
  async getBountyMeta(bountyId: string): Promise<BountyMeta | null> {
    const result = await this.simulateRead("get_bounty_meta", [
      hexToBytesN(bountyId),
    ]);
    if (!result) return null;
    const raw = scValToNative(result) as Record<string, string>;
    return { title: raw.title, description: raw.description };
  }

  /**
   * Reads a contributor's on-chain reputation record.
   *
   * @param address - Stellar account address (`G...`) or contract address (`C...`).
   * @returns The decoded {@link Contributor}, or `null` when the contract account
   * is unreachable, the simulation errors, or the address has no record.
   * @throws {@link MergeMintSdkError} if `address` is not a valid Stellar address,
   * or if the RPC transport fails on every attempt allowed by the configured retry
   * policy.
   */
  async getContributor(address: string): Promise<Contributor | null> {
    const result = await this.simulateRead("get_contributor", [addressToScVal(address)]);
    if (!result) return null;
    return parseContributor(scValToNative(result));
  }

  /**
   * Reads a page of bounty ids created by `creator`, in creation order.
   *
   * @param creator - Stellar account address (`G...`) or contract address (`C...`).
   * @param offset - Zero-based offset of the first id to return (default: 0).
   * @param limit - Maximum ids to return, in `[1, 50]` (default: 50).
   * @returns Bounty ids as hex-encoded strings; an empty array when the contract
   * account is unreachable, the simulation errors, or the creator has none.
   * @throws {@link MergeMintSdkError} if `offset` or `limit` is out of range, or
   * if the RPC transport fails on every attempt allowed by the configured retry
   * policy.
   */
  async getBountiesByCreator(
    creator: string,
    offset: number = 0,
    limit: number = MAX_BOUNTIES_BY_CREATOR_LIMIT
  ): Promise<string[]> {
    if (!Number.isInteger(offset) || offset < 0) {
      throw new MergeMintSdkError(
        `Invalid offset: expected an integer >= 0, got ${offset}`,
        "INVALID_ARGUMENT"
      );
    }
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_BOUNTIES_BY_CREATOR_LIMIT) {
      throw new MergeMintSdkError(
        `Invalid limit: expected an integer in [1, ${MAX_BOUNTIES_BY_CREATOR_LIMIT}], got ${limit}`,
        "INVALID_ARGUMENT"
      );
    }
    // The contract takes `cursor: Option<u32>` (an offset; a plain u32 encodes
    // `Some`) and returns `(Vec<BountyId>, Option<u32>)`.
    const result = await this.simulateRead("get_bounties_by_creator", [
      addressToScVal(creator),
      u32ToScVal(offset),
      u32ToScVal(limit),
    ]);
    if (!result) return [];
    const [ids] = scValToNative(result) as [Buffer[], number | undefined];
    return ids.map((b) => Buffer.from(b).toString("hex"));
  }

  /**
   * Reads a bounded page of a contributor's bounty history (completed or cancelled bounties).
   *
   * @param address - Stellar account address (`G...`) or contract address (`C...`).
   * @param offset - Zero-based offset of the first item to return (default: 0).
   * @param limit - Maximum items to return, capped at 50 (default: 50).
   * @returns Bounty ids as hex-encoded strings, newest first; an empty array
   * when the contract account is unreachable, simulation errors, or no records match.
   * @throws Error if `address` is not a valid Stellar address, or if the RPC
   * transport fails on every attempt allowed by the configured retry policy.
   */
  async getContributorBountyHistory(
    address: string,
    offset = 0,
    limit = 50,
  ): Promise<string[]> {
    const result = await this.simulateRead(
      "get_contributor_bounty_history",
      [addressToScVal(address), u32ToScVal(offset), u32ToScVal(limit)],
    );
    if (!result) return [];
    const ids = scValToNative(result) as Buffer[];
    return ids.map((b) => Buffer.from(b).toString("hex"));
  }

  /**
   * Reads the total number of bounties ever created by the contract.
   *
   * @returns The count as a `bigint`; `0n` when the contract account is
   * unreachable or the simulation errors.
   * @throws {@link MergeMintSdkError} if the RPC transport fails on every attempt
   * allowed by the configured retry policy.
   */
  async getBountyCount(): Promise<bigint> {
    const result = await this.simulateRead("get_bounty_count", []);
    if (!result) return 0n;
    return BigInt(scValToNative(result) as string | number | bigint);
  }

  /**
   * Counts the total number of bounties created by `creator`.
   *
   * @returns Bounty ids as hex-encoded strings; an empty array when the contract
   * account is unreachable or the simulation errors.
   * @throws {@link MergeMintSdkError} if the RPC transport fails on every attempt
   * allowed by the configured retry policy.
   */
  async getOpenBounties(): Promise<string[]> {
    const result = await this.simulateRead("get_open_bounties", []);
    if (!result) return [];
    const ids = scValToNative(result) as Buffer[];
    return ids.map((b) => Buffer.from(b).toString("hex"));
  }

  /**
   * Fetches multiple bounties by their IDs, automatically chunking large requests.
   * Preserves input order and skips missing IDs.
   *
   * @param bountyIds - Array of bounty IDs as hex-encoded `BytesN<32>` strings.
   * @param chunkSize - Maximum bounties per RPC call (default: 10).
   * @returns Array of {@link Bounty} objects in the same order as input.
   * Missing or unreachable bounties are omitted from the result.
   * @throws {@link MergeMintSdkError} if any bountyId is not valid hex, or if the
   * RPC transport fails on every attempt allowed by the configured retry policy.
   */
  async getBountiesByIds(bountyIds: string[], chunkSize: number = 10): Promise<Bounty[]> {
    if (!Array.isArray(bountyIds) || bountyIds.length === 0) {
      return [];
    }

    const results: Map<string, Bounty> = new Map();

    // Process bounties in chunks
    for (let i = 0; i < bountyIds.length; i += chunkSize) {
      const chunk = bountyIds.slice(i, i + chunkSize);
      const chunkResults = await Promise.all(
        chunk.map((id) => this.getBounty(id))
      );

      chunk.forEach((id, index) => {
        const bounty = chunkResults[index];
        if (bounty) {
          results.set(id, bounty);
        }
      });
    }

    // Return bounties in original order, preserving input order
    return bountyIds
      .map((id) => results.get(id))
      .filter((b): b is Bounty => b !== undefined);
  }

  // === Write methods (return assembled transaction XDR for signing)

  /**
   * Builds a `create_bounty` transaction. The transaction is simulated and
   * assembled but **not** signed or submitted — sign the returned XDR and submit
   * it yourself. Pass `options.simulate: true` to return the fee and footprint instead.
   *
   * @param params - Bounty definition; see {@link CreateBountyParams}.
   * @param sourceAccount - Address that funds and signs the transaction.
   * @returns The assembled transaction as a base64 XDR string.
   * @throws {@link SimulationFailedError} (or a more specific subclass) if the
   * simulation fails; {@link MergeMintSdkError} for argument validation errors.
   */
  async createBounty(
    params: CreateBountyParams,
    sourceAccount: string,
    options?: MutationOptions
  ): Promise<string | SimulateResult> {
    const args = [
      addressToScVal(params.creator),
      symbolToScVal(params.title),
      symbolToScVal(params.description),
      i128ToScVal(params.rewardAmount),
      addressToScVal(params.rewardToken),
      u32ToScVal(params.minReputation),
      optionU32ToScVal(params.deadline),
      symbolVecToScVal(params.tags),
      u32ToScVal(params.maxAssignees),
      optionVecAddressToScVal(params.requiredVerifiers),
      u32ToScVal(params.approvalThreshold ?? 1),
      milestonesToScVal(params.milestones ?? []),
    ];
    return this.buildTransaction("create_bounty", args, sourceAccount, options);
  }

  /**
   * Builds a `claim_bounty` transaction assigning a contributor to an open
   * bounty. Not signed or submitted. Pass `options.simulate: true` to return the fee and footprint.
   *
   * @param contributor - Address of the claiming contributor.
   * @param bountyId - Bounty id as a hex-encoded `BytesN<32>` string.
   * @param sourceAccount - Address that funds and signs the transaction.
   * @returns The assembled transaction as a base64 XDR string.
   * @throws {@link SimulationFailedError} (or subclass) if the simulation fails.
   */
  async claimBounty(
    contributor: string,
    bountyId: string,
    sourceAccount: string,
    options?: MutationOptions
  ): Promise<string | SimulateResult> {
    const args = [addressToScVal(contributor), hexToBytesN(bountyId)];
    return this.buildTransaction("claim_bounty", args, sourceAccount, options);
  }

  /**
   * Builds a `complete_bounty` transaction, which distributes the reward to the
   * assignees by basis-point share. Not signed or submitted. Pass `options.simulate: true` to return fee and footprint.
   *
   * @param verifier - Address attesting that the work is complete.
   * @param bountyId - Bounty id as a hex-encoded `BytesN<32>` string.
   * @param sourceAccount - Address that funds and signs the transaction.
   * @returns The assembled transaction as a base64 XDR string.
   * @throws {@link SimulationFailedError} (or subclass) if the simulation fails.
   */
  async completeBounty(
    verifier: string,
    bountyId: string,
    sourceAccount: string,
    options?: MutationOptions
  ): Promise<string | SimulateResult> {
    const args = [addressToScVal(verifier), hexToBytesN(bountyId)];
    return this.buildTransaction("complete_bounty", args, sourceAccount, options);
  }

  /**
   * Builds an `approve_completion` transaction recording one verifier approval
   * toward the bounty's `approvalThreshold`. Not signed or submitted. Pass `options.simulate: true` to return fee and footprint.
   *
   * @param verifier - Address casting the approval.
   * @param bountyId - Bounty id as a hex-encoded `BytesN<32>` string.
   * @param sourceAccount - Address that funds and signs the transaction.
   * @returns The assembled transaction as a base64 XDR string.
   * @throws {@link SimulationFailedError} (or subclass) if the simulation fails.
   */
  async approveCompletion(
    verifier: string,
    bountyId: string,
    sourceAccount: string,
    options?: MutationOptions
  ): Promise<string | SimulateResult> {
    const args = [addressToScVal(verifier), hexToBytesN(bountyId)];
    return this.buildTransaction("approve_completion", args, sourceAccount, options);
  }

  /**
   * Builds a `resolve_dispute` transaction settling a disputed bounty. Not
   * signed or submitted. Pass `options.simulate: true` to return fee and footprint.
   *
   * @param arbitrator - Address authorised to resolve the dispute.
   * @param bountyId - Bounty id as a hex-encoded `BytesN<32>` string.
   * @param resolution - `"complete"` pays the assignees; `"cancel"` refunds the
   * creator.
   * @param sourceAccount - Address that funds and signs the transaction.
   * @returns The assembled transaction as a base64 XDR string.
   * @throws {@link SimulationFailedError} (or subclass) if the simulation fails.
   */
  async resolveDispute(
    arbitrator: string,
    bountyId: string,
    resolution: "complete" | "cancel",
    sourceAccount: string,
    options?: MutationOptions
  ): Promise<string | SimulateResult> {
    const args = [
      addressToScVal(arbitrator),
      hexToBytesN(bountyId),
      symbolToScVal(resolution),
    ];
    return this.buildTransaction("resolve_dispute", args, sourceAccount, options);
  }

  // === #920 New lifecycle entrypoints

  /**
   * Builds a `top_up_bounty` transaction that adds additional reward tokens to
   * an existing open bounty's escrow. Not signed or submitted.
   *
   * The on-chain contract transfers `params.amount` tokens from `params.funder`
   * (the bounty creator) to the bounty's escrow, increasing the total reward
   * available to assignees. The contract enforces creator-only auth, a
   * non-paused contract, an active bounty status, and a positive amount, and
   * performs a checked `i128` addition of the reward.
   *
   * @param params - {@link TopUpParams}: funder (creator) address, bounty id,
   * and amount.
   * @param sourceAccount - Address that funds and signs the transaction.
   * @returns The assembled transaction as a base64 XDR string.
   * @throws {@link SimulationFailedError} (or subclass) if the contract rejects
   * the top-up — e.g. the caller is not the bounty creator, the bounty is not
   * active, the contract is paused, the reward addition overflows, or the
   * funder has insufficient balance.
   * @throws {@link MergeMintSdkError} with `INVALID_ARGUMENT` if `params.amount`
   * is not a positive `bigint`.
   */
  async topUp(params: TopUpParams, sourceAccount: string): Promise<string> {
    if (params.amount <= 0n) {
      throw new MergeMintSdkError(
        "topUp: amount must be a positive integer.",
        "INVALID_ARGUMENT"
      );
    }
    const args = [
      addressToScVal(params.funder),
      hexToBytesN(params.bountyId),
      i128ToScVal(params.amount),
    ];
    return this.buildTransaction("top_up_bounty", args, sourceAccount);
  }

  /**
   * Builds an `unclaim` transaction that releases a contributor's active claim
   * on a bounty, making the slot available to another contributor. Not signed or
   * submitted.
   *
   * @param params - {@link UnclaimParams}: contributor address and bounty id.
   * @param sourceAccount - Address that funds and signs the transaction.
   * @returns The assembled transaction as a base64 XDR string.
   * @throws {@link SimulationFailedError} (or subclass) if the contract rejects
   * the unclaim — e.g. the contributor is not an assignee, or the bounty is
   * already completed.
   */
  async unclaim(params: UnclaimParams, sourceAccount: string): Promise<string> {
    const args = [
      addressToScVal(params.contributor),
      hexToBytesN(params.bountyId),
    ];
    return this.buildTransaction("unclaim", args, sourceAccount);
  }

  /**
   * Builds an `extend_deadline` transaction that pushes the bounty's deadline
   * forward. Only the original creator may call this. Not signed or submitted.
   *
   * @param params - {@link ExtendDeadlineParams}: creator address, bounty id,
   * and new deadline (Unix timestamp in seconds).
   * @param sourceAccount - Address that funds and signs the transaction.
   * @returns The assembled transaction as a base64 XDR string.
   * @throws {@link SimulationFailedError} (or subclass) if the contract rejects
   * the extension — e.g. `newDeadline` is not later than the current deadline,
   * or the caller is not the bounty creator.
   * @throws {@link MergeMintSdkError} with `INVALID_ARGUMENT` if `newDeadline`
   * is not a positive integer.
   */
  async extendDeadline(
    params: ExtendDeadlineParams,
    sourceAccount: string
  ): Promise<string> {
    if (!Number.isInteger(params.newDeadline) || params.newDeadline <= 0) {
      throw new MergeMintSdkError(
        "extendDeadline: newDeadline must be a positive Unix timestamp (seconds).",
        "INVALID_ARGUMENT"
      );
    }
    const args = [
      addressToScVal(params.creator),
      hexToBytesN(params.bountyId),
      u32ToScVal(params.newDeadline),
    ];
    return this.buildTransaction("extend_deadline", args, sourceAccount);
  }

  /**
   * Builds a `reopen_bounty` transaction that puts a bounty whose deadline
   * passed back into `open` status so contributors can claim and work on it
   * again.  Only the original creator may call this.  Not signed or submitted.
   *
   * @param params - {@link ReopenBountyParams}: creator address, bounty id,
   * and new deadline (Unix timestamp in seconds).
   * @param sourceAccount - Address that funds and signs the transaction.
   * @returns The assembled transaction as a base64 XDR string.
   * @throws {@link SimulationFailedError} (or subclass) if the contract rejects
   * the reopen — e.g. the bounty was already refunded (`refund_reopen`), the
   * new deadline is not in the future, or the caller is not the bounty creator.
   * @throws {@link MergeMintSdkError} with `INVALID_ARGUMENT` if `newDeadline`
   * is not a positive integer.
   */
  async reopenBounty(
    params: ReopenBountyParams,
    sourceAccount: string
  ): Promise<string> {
    if (!Number.isInteger(params.newDeadline) || params.newDeadline <= 0) {
      throw new MergeMintSdkError(
        "reopenBounty: newDeadline must be a positive Unix timestamp (seconds).",
        "INVALID_ARGUMENT"
      );
    }
    const args = [
      addressToScVal(params.creator),
      hexToBytesN(params.bountyId),
      u32ToScVal(params.newDeadline),
    ];
    return this.buildTransaction("reopen_bounty", args, sourceAccount);
  }

  /**
   * Builds a `reassign_bounty` transaction that moves a claimed bounty from
   * the current assignee to a different contributor.  Only the original
   * creator may reassign, and the new assignee must pass the same eligibility
   * checks as `claim_bounty`.  Not signed or submitted.
   *
   * @param params - {@link ReassignBountyParams}: creator address, bounty id,
   * and the new assignee's address.
   * @param sourceAccount - Address that funds and signs the transaction.
   * @returns The assembled transaction as a base64 XDR string.
   * @throws {@link SimulationFailedError} (or subclass) if the contract rejects
   * the reassignment — e.g. a dispute is open on the bounty, the new assignee
   * does not meet the minimum reputation, or the caller is not the creator.
   * @throws {@link MergeMintSdkError} with `INVALID_ARGUMENT` if `newAssignee`
   * is empty.
   */
  async reassignBounty(
    params: ReassignBountyParams,
    sourceAccount: string
  ): Promise<string> {
    if (!params.newAssignee || params.newAssignee.trim() === "") {
      throw new MergeMintSdkError(
        "reassignBounty: newAssignee must be a non-empty address.",
        "INVALID_ARGUMENT"
      );
    }
    const args = [
      addressToScVal(params.creator),
      hexToBytesN(params.bountyId),
      addressToScVal(params.newAssignee),
    ];
    return this.buildTransaction("reassign_bounty", args, sourceAccount);
  }

  /**
   * Builds a `submit_work` transaction through which the assignee signals that
   * their work is ready for review.  Creator and verifiers review the
   * submission before `complete_bounty` distributes the reward.  Not signed or
   * submitted.
   *
   * @param params - {@link SubmitWorkParams}: assignee address, bounty id, and
   * a submission note (mapped to a contract `Symbol`, so it must respect the
   * 32-character Symbol limit).
   * @param sourceAccount - Address that funds and signs the transaction.
   * @returns The assembled transaction as a base64 XDR string.
   * @throws {@link SimulationFailedError} (or subclass) if the contract rejects
   * the submission — e.g. the caller is not an assignee on the bounty.
   * @throws {@link MergeMintSdkError} with `INVALID_ARGUMENT` if `submission`
   * is empty or exceeds the 32-character Symbol limit.
   */
  async submitWork(
    params: SubmitWorkParams,
    sourceAccount: string
  ): Promise<string> {
    if (!params.submission || params.submission.length === 0) {
      throw new MergeMintSdkError(
        "submitWork: submission must be a non-empty note or reference.",
        "INVALID_ARGUMENT"
      );
    }
    if (params.submission.length > 32) {
      throw new MergeMintSdkError(
        "submitWork: submission exceeds the 32-character Symbol limit.",
        "INVALID_ARGUMENT"
      );
    }
    const args = [
      addressToScVal(params.assignee),
      hexToBytesN(params.bountyId),
      symbolToScVal(params.submission),
    ];
    return this.buildTransaction("submit_work", args, sourceAccount);
  }

  /**
   * Pause the bounty contract (admin-only).
   */
  async pauseContract(sourceAccount: string): Promise<string> {
    return this.buildTransaction("pause", [], sourceAccount);
  }

  /**
   * Unpause the bounty contract (admin-only).
   */
  async unpauseContract(sourceAccount: string): Promise<string> {
    return this.buildTransaction("unpause", [], sourceAccount);
  }

  // === #922 Transaction submission with fee-bump retry

  /**
   * Submits a **signed** transaction XDR to the network.  When
   * `feeBumpRetry` is configured (or `retryOptions` is passed explicitly),
   * each failed submission is retried with an exponentially higher fee
   * wrapped in a fee-bump transaction.
   *
   * The base fee used for the first attempt is the fee embedded in the
   * signed XDR.  On every subsequent attempt the fee is multiplied by
   * `feeMultiplier` (default 2×), so a base fee of 100 stroops becomes
   * 200, 400, 800, … on retries.
   *
   * @param signedXdr - Base64 XDR of a signed transaction (the output of
   * signing what `createBounty`, `claimBounty`, etc. return).
   * @param feeSourceKeypair - Keypair used to sign the fee-bump envelope on
   * retries.  When omitted, fee-bump retries are disabled regardless of the
   * `feeBumpRetry` configuration.
   * @param retryOptions - Override the instance-level `feeBumpRetry` config
   * for this single submission.
   * @returns The final transaction hash once the transaction is confirmed.
   * @throws {@link TransactionFailedError} if all retries are exhausted or
   * the network definitively rejects the transaction.
   */
  async submitTransaction(
    signedXdr: string,
    feeSourceKeypair?: Keypair,
    retryOptions?: FeeBumpRetryOptions
  ): Promise<string> {
    const opts = retryOptions ?? this.feeBumpRetry ?? DEFAULT_FEE_BUMP;
    const { maxRetries, feeMultiplier } = opts;

    let lastError: unknown;
    const baseFee = parseInt(BASE_FEE, 10);

    for (let attempt = 0; attempt < maxRetries; attempt++) {
      try {
        let xdrToSubmit: string = signedXdr;

        // On retry attempts, wrap in a fee-bump envelope if a keypair is provided.
        if (attempt > 0 && feeSourceKeypair) {
          const bumpFee = Math.round(baseFee * Math.pow(feeMultiplier, attempt));
          // Parse the inner transaction from the original signed XDR.
          const innerTx = TransactionBuilder.fromXDR(signedXdr, this.networkPassphrase);
          // `buildFeeBumpTransaction` requires an inner `Transaction`, not a
          // `FeeBumpTransaction`.  The cast is safe here because we only ever
          // pass a regular transaction XDR as `signedXdr`.
          const feeBumpTx = TransactionBuilder.buildFeeBumpTransaction(
            feeSourceKeypair,
            String(bumpFee),
            innerTx as import("@stellar/stellar-sdk").Transaction,
            this.networkPassphrase
          );
          feeBumpTx.sign(feeSourceKeypair);
          xdrToSubmit = feeBumpTx.toXDR();
        }

        const parsedTx = TransactionBuilder.fromXDR(xdrToSubmit, this.networkPassphrase);
        const result = await this.withRetry(() =>
          this.rpc.sendTransaction(parsedTx as Parameters<typeof this.rpc.sendTransaction>[0])
        );

        if (result.status === "ERROR") {
          throw new TransactionFailedError(
            (result.errorResult as { toXDR?: (fmt: string) => string } | undefined)?.toXDR?.("base64") ?? "unknown error",
            result
          );
        }

        // Poll for confirmation
        return await this.pollTransactionStatus(result.hash);
      } catch (err) {
        lastError = err;

        // Do not retry on definitive auth/account failures.
        if (err instanceof TransactionFailedError) {
          const raw = err.rawMessage.toLowerCase();
          if (
            raw.includes("op_bad_auth") ||
            raw.includes("op_no_account") ||
            raw.includes("tx_bad_auth")
          ) {
            throw err;
          }
        }

        if (attempt < maxRetries - 1) {
          await sleep(200 * 2 ** attempt);
        }
      }
    }

    const rawMsg = lastError instanceof Error ? lastError.message : String(lastError);
    throw new TransactionFailedError(
      `All ${maxRetries} submission attempts failed. Last error: ${rawMsg}`,
      lastError
    );
  }

  /**
   * Estimates the fee for a transaction without submitting it.
   * Simulates the call and returns resource and inclusion fees.
   *
   * @param method - Contract method name (e.g. "create_bounty", "claim_bounty").
   * @param args - ScVal arguments for the method.
   * @param sourceAccount - Address that would fund and sign the transaction.
   * @returns Fee estimates in stroops and formatted XLM.
   * @throws {@link MergeMintSdkError} if the simulation fails or the RPC transport
   * fails on every attempt allowed by the configured retry policy.
   */
  async estimateFee(method: string, args: xdr.ScVal[], sourceAccount: string): Promise<{
    resourceFeeStroops: bigint;
    resourceFeeXlm: string;
    inclusionFeeStroops: bigint;
    inclusionFeeXlm: string;
    totalFeeStroops: bigint;
    totalFeeXlm: string;
  }> {
    const account = await this.withRetry(() =>
      this.rpc.getAccount(sourceAccount)
    );

    const tx = new TransactionBuilder(account, {
      fee: BASE_FEE,
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(this.contract.call(method, ...args))
      .setTimeout(30)
      .build();

    const sim = await this.withRetry(() => this.rpc.simulateTransaction(tx));

    if (SorobanRpc.Api.isSimulationError(sim)) {
      throw new MergeMintSdkError(
        `Fee estimation failed: ${parseSimulationError(sim.error).message}`,
        "SIMULATION_FAILED"
      );
    }

    const result = sim as SorobanRpc.Api.SimulateTransactionSuccessResponse;
    const resourceFeeStroops = BigInt(result.minResourceFee || "1000000");
    const inclusionFeeStroops = BigInt(BASE_FEE);
    const totalFeeStroops = resourceFeeStroops + inclusionFeeStroops;

    // Helper to format stroops to XLM
    const stroopsToXlm = (stroops: bigint): string => {
      const xlmValue = Number(stroops) / 10_000_000;
      return xlmValue.toFixed(7).replace(/\.?0+$/, '');
    };

    return {
      resourceFeeStroops,
      resourceFeeXlm: stroopsToXlm(resourceFeeStroops),
      inclusionFeeStroops,
      inclusionFeeXlm: stroopsToXlm(inclusionFeeStroops),
      totalFeeStroops,
      totalFeeXlm: stroopsToXlm(totalFeeStroops),
    };
  }

  // === Internals

  /**
   * Polls for transaction confirmation, returning the hash once the
   * transaction is found in a closed ledger.
   */
  private async pollTransactionStatus(hash: string, maxAttempts = 20): Promise<string> {
    for (let i = 0; i < maxAttempts; i++) {
      await sleep(500);
      const status = await this.withRetry(() => this.rpc.getTransaction(hash));
      if (status.status === SorobanRpc.Api.GetTransactionStatus.SUCCESS) {
        return hash;
      }
      if (status.status === SorobanRpc.Api.GetTransactionStatus.FAILED) {
        throw new TransactionFailedError(
          `Transaction ${hash} failed on-chain.`,
          status
        );
      }
      // NOT_FOUND means still pending — keep polling
    }
    throw new TransactionFailedError(
      `Transaction ${hash} did not confirm within the polling window.`,
      { hash }
    );
  }

  /**
   * Runs a single RPC round-trip under the configured retry policy, doubling the
   * backoff after every failed attempt. Rethrows the last error once the
   * attempt budget is exhausted.
   */
  private async withRetry<T>(operation: () => Promise<T>): Promise<T> {
    const { attempts, backoffMs } = this.retry;
    let lastError: unknown;

    for (let attempt = 0; attempt < attempts; attempt++) {
      try {
        return await operation();
      } catch (err) {
        lastError = err;
        if (attempt < attempts - 1) {
          await sleep(backoffMs * 2 ** attempt);
        }
      }
    }

    throw lastError;
  }

  // === Internal helpers

  private async simulateRead(method: string, args: xdr.ScVal[]): Promise<xdr.ScVal | null> {
    // An unreachable contract account is reported as "no result" (null)
    // rather than an error, once the retry policy is exhausted.
    const account = await this.withRetry(() =>
      this.rpc.getAccount(this.contractId)
    ).catch(() => null);
    if (!account) return null;

    const tx = new TransactionBuilder(account, {
      fee: BASE_FEE,
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(this.contract.call(method, ...args))
      .setTimeout(30)
      .build();

    const sim = await this.withRetry(() => this.rpc.simulateTransaction(tx));
    if (SorobanRpc.Api.isSimulationError(sim)) return null;

    const result = (sim as SorobanRpc.Api.SimulateTransactionSuccessResponse)
      .result;
    return result?.retval ?? null;
  }

  private async buildTransaction(
    method: string,
    args: xdr.ScVal[],
    sourceAccount: string
  ): Promise<string>;
  private async buildTransaction(
    method: string,
    args: xdr.ScVal[],
    sourceAccount: string,
    options?: MutationOptions
  ): Promise<string | SimulateResult>;
  private async buildTransaction(
    method: string,
    args: xdr.ScVal[],
    sourceAccount: string,
    options?: MutationOptions
  ): Promise<string | SimulateResult> {
    const account = await this.withRetry(() =>
      this.rpc.getAccount(sourceAccount)
    );
    const tx = new TransactionBuilder(account, {
      fee: BASE_FEE,
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(this.contract.call(method, ...args))
      .setTimeout(30)
      .build();

    const sim = await this.withRetry(() => this.rpc.simulateTransaction(tx));
    if (SorobanRpc.Api.isSimulationError(sim)) {
      throw parseSimulationError(sim.error ?? "Simulation failed");
    }

    const simResponse = sim as SorobanRpc.Api.SimulateTransactionSuccessResponse;

    if (options?.simulate) {
      const resources = simResponse.transactionData.build().resources();
      const footprint = resources.footprint();
      return {
        resourceFee: BigInt(simResponse.minResourceFee),
        footprint: {
          readOnly: footprint.readOnly().map((k) => k.toXDR("base64")),
          readWrite: footprint.readWrite().map((k) => k.toXDR("base64")),
        },
        resources: {
          instructions: resources.instructions(),
          readBytes: resources.readBytes(),
          writeBytes: resources.writeBytes(),
        },
      };
    }

    const prepared = SorobanRpc.assembleTransaction(
      tx,
      simResponse
    ).build();

    return prepared.toXDR();
  }
}

// === Watch helpers

/**
 * Watches a single bounty for changes using either SSE (if configured) or polling.
 * Calls the callback whenever relevant events arrive, with debouncing to prevent
 * rapid successive calls.
 *
 * @param sdk - The SDK instance to use for fetching bounty data.
 * @param bountyId - The bounty id to watch.
 * @param callback - Called when the bounty state changes or an error occurs.
 * @param options - Configuration for polling/SSE (debounceMs, sseUrl, pollIntervalMs).
 * @returns An unsubscribe function to stop watching.
 */
export function watchBounty(
  sdk: MergeMintSDK,
  bountyId: string,
  callback: BountyWatchCallback,
  options?: {
    debounceMs?: number;
    sseUrl?: string;
    pollIntervalMs?: number;
  }
): WatchUnsubscribe {
  const debounceMs = options?.debounceMs ?? 500;
  const pollIntervalMs = options?.pollIntervalMs ?? 5000;

  let unsubscribed = false;
  let debounceTimer: NodeJS.Timeout | null = null;
  let eventSource: EventSource | null = null;
  let pollTimer: NodeJS.Timeout | null = null;

  const fetchAndNotify = async () => {
    if (unsubscribed) return;
    try {
      const bounty = await sdk.getBounty(bountyId);
      callback(bounty, undefined);
    } catch (error) {
      callback(null, error instanceof Error ? error : new Error(String(error)));
    }
  };

  const debouncedFetch = () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(fetchAndNotify, debounceMs);
  };

  // Try SSE first if URL is provided
  if (options?.sseUrl && typeof EventSource !== "undefined") {
    try {
      const sseUrl = new URL(options.sseUrl);
      sseUrl.searchParams.set("bountyId", bountyId);
      eventSource = new EventSource(sseUrl.toString());

      eventSource.addEventListener("bounty_updated", () => {
        debouncedFetch();
      });

      eventSource.addEventListener("error", () => {
        if (eventSource) {
          eventSource.close();
          eventSource = null;
        }
        // Fall back to polling on error
        pollTimer = setInterval(debouncedFetch, pollIntervalMs);
        debouncedFetch();
      });

      // Initial fetch
      debouncedFetch();

      return () => {
        unsubscribed = true;
        if (debounceTimer) clearTimeout(debounceTimer);
        if (eventSource) eventSource.close();
        if (pollTimer) clearInterval(pollTimer);
      };
    } catch {
      // Fall through to polling
      eventSource = null;
    }
  }

  // Polling fallback
  pollTimer = setInterval(debouncedFetch, pollIntervalMs);
  debouncedFetch();

  return () => {
    unsubscribed = true;
    if (debounceTimer) clearTimeout(debounceTimer);
    if (eventSource) eventSource.close();
    if (pollTimer) clearInterval(pollTimer);
  };
}
