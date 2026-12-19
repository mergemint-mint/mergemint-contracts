import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { useOptionalWalletAddress } from "../../lib/WalletContext";
import type { RewardToken } from "../../types";
import { TokenSelector } from "../TokenSelector";

/**
 * Minimum reward in raw token units (contract MIN_REWARD_AMOUNT, docs/contract-reference.md).
 * Per-token overrides set on-chain via set_min_reward are not exposed by the token list,
 * so this is the default floor only.
 */
export const MIN_REWARD_RAW_UNITS = 100n;

/**
 * Converts a decimal string to raw token units using integer arithmetic (no float rounding).
 * Callers must ensure the fractional part has at most `decimals` digits.
 */
export function toRawUnits(amount: string, decimals: number): bigint {
  const [whole, fraction = ""] = amount.trim().split(".");
  return BigInt(whole + fraction.padEnd(decimals, "0"));
}

/** Formats raw token units as a decimal string with trailing zeros removed. */
export function formatRawUnits(raw: bigint, decimals: number): string {
  if (decimals === 0) return raw.toString();
  const digits = raw.toString().padStart(decimals + 1, "0");
  const whole = digits.slice(0, -decimals);
  const fraction = digits.slice(-decimals).replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole;
}

/**
 * Validates a reward amount against the selected token's decimals and the minimum reward.
 * @param amount Reward amount as typed by the user
 * @param token Selected token from the allowlist
 * @returns Error message, or null when valid (or when the amount is empty; required-ness is checked elsewhere)
 */
export function validateRewardAmountForToken(amount: string, token: RewardToken): string | null {
  const trimmed = amount.trim();
  if (!trimmed) return null;

  const fraction = trimmed.split(".")[1] ?? "";
  if (fraction.length > token.decimals) {
    return `${token.symbol} supports at most ${token.decimals} decimal places.`;
  }

  if (toRawUnits(trimmed, token.decimals) < MIN_REWARD_RAW_UNITS) {
    const minimum = formatRawUnits(MIN_REWARD_RAW_UNITS, token.decimals);
    return `Minimum reward is ${minimum} ${token.symbol}.`;
  }

  return null;
}

/**
 * True when the entered amount is greater than the creator's balance.
 * Balance is compared as a display-unit number; this drives a non-blocking warning only.
 */
export function exceedsBalance(amount: string, balance: string | null): boolean {
  if (balance === null) return false;
  const value = Number(amount);
  const available = Number(balance);
  return Number.isFinite(value) && Number.isFinite(available) && value > available;
}

export interface RewardStepValues {
  reward: string;
  rewardToken: string;
  maxAssignees: number;
}

interface RewardStepProps extends RewardStepValues {
  /** Allowlisted tokens, populated by the parent via onTokensLoaded. */
  tokens: RewardToken[];
  errors: Partial<Record<keyof RewardStepValues, string>>;
  onChange: (patch: Partial<RewardStepValues>) => void;
  onTokensLoaded: (tokens: RewardToken[]) => void;
}

/**
 * Reward & Token step body: token selection, reward amount, and max assignees.
 * Shows a non-blocking warning when the amount exceeds the connected creator's balance.
 * Renders field groups only; the parent owns the step wrapper and navigation.
 */
export function RewardStep({
  reward,
  rewardToken,
  maxAssignees,
  tokens,
  errors,
  onChange,
  onTokensLoaded,
}: RewardStepProps) {
  const walletAddress = useOptionalWalletAddress();
  const [balance, setBalance] = useState<string | null>(null);

  const selectedToken = tokens.find((t) => t.address === rewardToken);

  useEffect(() => {
    setBalance(null);
    if (!walletAddress || !rewardToken) return;

    let cancelled = false;
    api
      .getTokenBalance(rewardToken, walletAddress)
      .then(({ balance: fetched }) => {
        if (!cancelled) setBalance(fetched);
      })
      .catch(() => {
        if (!cancelled) setBalance(null);
      });
    return () => {
      cancelled = true;
    };
  }, [walletAddress, rewardToken]);

  const overBalance = exceedsBalance(reward, balance);

  return (
    <>
      <div className="wizard-field-group">
        <span className="wizard-field-label">Reward Token</span>
        <TokenSelector
          value={rewardToken}
          walletAddress={walletAddress}
          onChange={(address) => onChange({ rewardToken: address })}
          onTokensLoaded={onTokensLoaded}
        />
        {errors.rewardToken && (
          <span className="wizard-field-error" role="alert">
            {errors.rewardToken}
          </span>
        )}
      </div>

      <div className="wizard-field-group">
        <label htmlFor="reward">Reward Amount</label>
        <input
          id="reward"
          aria-label="Reward Amount"
          className="wizard-input"
          inputMode="decimal"
          value={reward}
          onChange={(e) => onChange({ reward: e.target.value })}
        />
        {selectedToken && (
          <span className="wizard-field-hint">
            Up to {selectedToken.decimals} decimal places ({selectedToken.symbol})
          </span>
        )}
        {balance !== null && selectedToken && (
          <span className="wizard-field-hint">
            Your balance: {balance} {selectedToken.symbol}
          </span>
        )}
        {overBalance && (
          <span className="wizard-field-warning" role="status">
            Reward amount exceeds your balance.
          </span>
        )}
        {errors.reward && (
          <span className="wizard-field-error" role="alert">
            {errors.reward}
          </span>
        )}
      </div>

      <div className="wizard-field-group">
        <label htmlFor="maxAssignees">Max Assignees</label>
        <input
          id="maxAssignees"
          aria-label="Max Assignees"
          className="wizard-input"
          type="number"
          min={1}
          value={maxAssignees}
          onChange={(e) => {
            const value = parseInt(e.target.value, 10);
            onChange({ maxAssignees: Number.isFinite(value) ? value : 1 });
          }}
        />
        {errors.maxAssignees && (
          <span className="wizard-field-error" role="alert">
            {errors.maxAssignees}
          </span>
        )}
      </div>
    </>
  );
}
