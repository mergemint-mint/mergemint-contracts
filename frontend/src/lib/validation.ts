// On-chain title is stored as a Soroban Symbol, which caps out at 32 characters
// and only permits [a-zA-Z0-9_]. Description is a bounded UTF-8 String, so it
// uses a separate (larger) length cap rather than the Symbol limit.
export const SYMBOL_MAX_LENGTH = 32;

export const DESCRIPTION_MAX_LENGTH = 256;

export const TITLE_REGEX = /^[a-zA-Z0-9_]{1,32}$/;

export const REWARD_AMOUNT_REGEX = /^\d+(\.\d{1,7})?$/;

export const CONTRACT_ADDRESS_REGEX = /^C[A-Z2-7]{55}$/;

export const STELLAR_ADDRESS_REGEX = /^G[A-Z2-7]{55}$/;

/**
 * Validates that a reward amount is a positive decimal string with up to 7 decimal places.
 * @param value The reward string input
 * @returns True if valid, false otherwise
 */
export function isValidRewardAmount(value: string): boolean {
  if (!REWARD_AMOUNT_REGEX.test(value.trim())) {
    return false;
  }
  return parseFloat(value) > 0;
}

/**
 * Validates that a string is a valid Soroban contract address.
 * @param value The address string input
 * @returns True if valid, false otherwise
 */
export function isValidContractAddress(value: string): boolean {
  return CONTRACT_ADDRESS_REGEX.test(value.trim());
}

/**
 * Validates that a string is a Stellar account address (G… strkey, 56 chars).
 * @param value The address string input
 * @returns True if valid, false otherwise
 */
export function isValidStellarAddress(value: string): boolean {
  return STELLAR_ADDRESS_REGEX.test(value.trim());
}

/**
 * Validates that a description fits within the on-chain UTF-8 String length cap.
 * @param value The description string input
 * @returns True if non-empty and within cap, false otherwise
 */
export function isValidDescriptionLength(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= DESCRIPTION_MAX_LENGTH;
}

export const METADATA_URI_MAX_LENGTH = 128;

/**
 * Validates that a contributor metadata URI is an absolute http(s) URL within the length cap.
 * @param value The metadata URI string input
 * @returns True if valid, false otherwise
 */
export function isValidMetadataUri(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > METADATA_URI_MAX_LENGTH) {
    return false;
  }
  try {
    const url = new URL(trimmed);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * Returns a user-facing error for a contributor metadata URI, or null when valid.
 * @param value The metadata URI string input
 * @returns Error message, or null if valid
 */
export function validateMetadataUri(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return "Metadata URI is required.";
  }
  if (trimmed.length > METADATA_URI_MAX_LENGTH) {
    return `Metadata URI must be ${METADATA_URI_MAX_LENGTH} characters or less.`;
  }
  if (!isValidMetadataUri(trimmed)) {
    return "Enter a valid http:// or https:// URL.";
  }
  return null;
}

/**
 * Validates that a title is a valid Soroban Symbol: 1-32 chars matching [a-zA-Z0-9_].
 * @param value The title string input
 * @returns True if valid, false otherwise
 */
export function isValidTitle(value: string): boolean {
  return TITLE_REGEX.test(value.trim());
}

/**
 * Validates that max assignees is a positive integer greater than or equal to 1.
 * @param value Number of assignees
 * @returns True if integer >= 1, false otherwise
 */
export function isValidMaxAssignees(value: number): boolean {
  return Number.isInteger(value) && value >= 1;
}

export interface FormMilestone {
  description: string;
  reward: string;
}

export interface DetailsStepErrors {
  title?: string;
  description?: string;
}

/**
 * Validates inputs for the Details step.
 * @param data Object containing title and description
 * @returns Validation outcome with field-level errors
 */
export function validateDetailsStep(data: { title: string; description: string }): {
  valid: boolean;
  errors: DetailsStepErrors;
} {
  const errors: DetailsStepErrors = {};
  const trimmedTitle = data.title.trim();
  if (!trimmedTitle) {
    errors.title = "Title is required.";
  } else if (!isValidTitle(trimmedTitle)) {
    errors.title = `Title must be 1-${SYMBOL_MAX_LENGTH} characters using only letters, numbers, and underscores.`;
  }

  const trimmedDescription = data.description.trim();
  if (!trimmedDescription) {
    errors.description = "Description is required.";
  } else if (!isValidDescriptionLength(trimmedDescription)) {
    errors.description = `Description must be ${DESCRIPTION_MAX_LENGTH} characters or less.`;
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export interface RewardStepErrors {
  reward?: string;
  maxAssignees?: string;
}

/**
 * Validates inputs for the Reward step.
 * @param data Object containing reward amount and optional maxAssignees
 * @returns Validation outcome with field-level errors
 */
export function validateRewardStep(data: { reward: string; maxAssignees?: number }): {
  valid: boolean;
  errors: RewardStepErrors;
} {
  const errors: RewardStepErrors = {};
  const trimmedReward = data.reward.trim();

  if (!trimmedReward) {
    errors.reward = "Reward amount is required.";
  } else if (!isValidRewardAmount(trimmedReward)) {
    errors.reward = "Enter a positive number with up to 7 decimal places.";
  }

  if (data.maxAssignees !== undefined && !isValidMaxAssignees(data.maxAssignees)) {
    errors.maxAssignees = "Max assignees must be at least 1.";
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export interface MilestonesStepErrors {
  milestones?: string;
  verifiers?: string;
}

/**
 * Validates inputs for the Milestones step.
 * @param data Object containing milestones, optional totalReward, verifiers, and threshold
 * @returns Validation outcome with field-level errors
 */
export function validateMilestonesStep(data: {
  milestones?: FormMilestone[];
  totalReward?: string;
  verifiers?: string[];
  threshold?: number;
}): {
  valid: boolean;
  errors: MilestonesStepErrors;
} {
  const errors: MilestonesStepErrors = {};

  if (data.milestones && data.milestones.length > 0) {
    let milestoneSum = 0;
    let hasInvalidMilestone = false;

    for (let i = 0; i < data.milestones.length; i++) {
      const milestone = data.milestones[i];
      if (!milestone.description.trim()) {
        errors.milestones = `Milestone #${i + 1} requires a description.`;
        hasInvalidMilestone = true;
        break;
      }
      if (!isValidRewardAmount(milestone.reward)) {
        errors.milestones = `Milestone #${i + 1} has an invalid reward amount.`;
        hasInvalidMilestone = true;
        break;
      }
      milestoneSum += parseFloat(milestone.reward);
    }

    if (!hasInvalidMilestone && data.totalReward && isValidRewardAmount(data.totalReward)) {
      const expectedTotal = parseFloat(data.totalReward);
      if (Math.abs(milestoneSum - expectedTotal) > 0.0000001) {
        errors.milestones = `Sum of milestone rewards must equal the total bounty reward (${expectedTotal}).`;
      }
    }
  }

  if (data.verifiers && data.verifiers.length > 0) {
    const activeVerifiers = data.verifiers.filter((verifier) => verifier.trim() !== "");
    if (activeVerifiers.length > 0) {
      const threshold = data.threshold ?? 1;
      if (threshold < 1 || threshold > activeVerifiers.length) {
        errors.verifiers = `Approval threshold must be between 1 and ${activeVerifiers.length}.`;
      }
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export interface VerifiersStepErrors {
  verifiers?: string;
  threshold?: string;
}

/**
 * Validates inputs for the Verifiers step: every verifier must be a valid,
 * unique Stellar address, and the approval threshold must be between 1 and
 * the number of verifiers (inclusive).
 * @param data Object containing verifier addresses and the approval threshold
 * @returns Validation outcome with field-level errors
 */
export function validateVerifiersStep(data: { verifiers: string[]; threshold: number }): {
  valid: boolean;
  errors: VerifiersStepErrors;
} {
  const errors: VerifiersStepErrors = {};
  const addresses = data.verifiers.map((verifier) => verifier.trim());

  if (addresses.length === 0) {
    errors.verifiers = "Add at least one verifier.";
  } else if (addresses.some((address) => !isValidStellarAddress(address))) {
    errors.verifiers = "Each verifier must be a valid Stellar address starting with G.";
  } else if (new Set(addresses).size !== addresses.length) {
    errors.verifiers = "Verifier addresses must be unique.";
  }

  if (
    !Number.isInteger(data.threshold) ||
    data.threshold < 1 ||
    data.threshold > addresses.length
  ) {
    errors.threshold = `Approval threshold must be between 1 and ${addresses.length}.`;
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}
