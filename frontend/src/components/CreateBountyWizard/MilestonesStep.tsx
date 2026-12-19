import React, { useCallback } from "react";

/** Milestone shares are expressed in basis points; the full reward is 10 000 bp (100%). */
export const MILESTONE_BP_TOTAL = 10000;

export interface MilestoneDraft {
  description: string;
  /** Raw input value; parsed as an integer number of basis points on validation. */
  shareBp: string;
  /** Optional deadline in YYYY-MM-DD form. Empty string means no deadline. */
  deadline: string;
}

export interface MilestoneSplitResult {
  valid: boolean;
  /** Per-milestone error messages, index-aligned with the input array. */
  rowErrors: Array<string | undefined>;
  /** Sum of all parsed integer share values (invalid rows count as 0). */
  totalBp: number;
  /** Summary message for the whole split, or null when the split is valid. */
  message: string | null;
}

const DEADLINE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Creates an empty milestone row for the milestones step.
 * @returns A milestone draft with blank description, share and deadline
 */
export function createEmptyMilestoneDraft(): MilestoneDraft {
  return { description: "", shareBp: "", deadline: "" };
}

/**
 * Parses a basis-point input string into a non-negative integer.
 * @param value Raw input string
 * @returns The integer value, or null if the input is not a plain integer
 */
export function parseBasisPoints(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

/**
 * Validates that every milestone has a description and a positive basis-point share,
 * and that the shares sum to exactly 10 000 bp.
 * @param milestones Milestone rows from the wizard
 * @returns Per-row errors, the running total and an overall message
 */
export function validateMilestoneSplit(milestones: MilestoneDraft[]): MilestoneSplitResult {
  const rowErrors: Array<string | undefined> = [];
  let totalBp = 0;

  milestones.forEach((milestone, index) => {
    const label = `Milestone ${index + 1}`;
    const share = parseBasisPoints(milestone.shareBp);
    let error: string | undefined;

    if (!milestone.description.trim()) {
      error = `${label} needs a description.`;
    } else if (share === null || share < 1 || share > MILESTONE_BP_TOTAL) {
      error = `${label} needs a share between 1 and ${MILESTONE_BP_TOTAL} bp.`;
    } else if (milestone.deadline && !DEADLINE_PATTERN.test(milestone.deadline)) {
      error = `${label} has an invalid deadline.`;
    }

    if (share !== null) {
      totalBp += share;
    }
    rowErrors.push(error);
  });

  let message: string | null = null;
  if (milestones.length === 0) {
    message = "Add at least one milestone.";
  } else if (rowErrors.some((error) => error !== undefined)) {
    message = null;
  } else if (totalBp !== MILESTONE_BP_TOTAL) {
    const remaining = MILESTONE_BP_TOTAL - totalBp;
    message =
      remaining > 0
        ? `Shares are ${remaining} bp short of ${MILESTONE_BP_TOTAL}.`
        : `Shares exceed ${MILESTONE_BP_TOTAL} bp by ${Math.abs(remaining)}.`;
  }

  const valid = milestones.length > 0 && rowErrors.every((error) => error === undefined) && message === null;

  return { valid, rowErrors, totalBp, message };
}

interface MilestonesStepProps {
  milestones: MilestoneDraft[];
  onChange: (next: MilestoneDraft[]) => void;
  /** Validation message from the parent (e.g. set on Next), shown when the split is invalid. */
  error?: string;
}

/**
 * Milestones step of the create bounty wizard. Lets the creator add, edit and remove
 * weighted milestones and shows live validation against the 10 000 bp total.
 * @param props Controlled milestone list, change handler and optional parent error
 * @returns The rendered milestones step
 */
export function MilestonesStep({ milestones, onChange, error }: MilestonesStepProps) {
  const split = validateMilestoneSplit(milestones);
  const percentage = Math.min(split.totalBp, MILESTONE_BP_TOTAL) / (MILESTONE_BP_TOTAL / 100);

  const handleAdd = useCallback(() => {
    onChange([...milestones, createEmptyMilestoneDraft()]);
  }, [milestones, onChange]);

  const handleRemove = useCallback(
    (index: number) => {
      onChange(milestones.filter((_, i) => i !== index));
    },
    [milestones, onChange]
  );

  const handleFieldChange = useCallback(
    (index: number, field: keyof MilestoneDraft, value: string) => {
      const next = [...milestones];
      next[index] = { ...next[index], [field]: value };
      onChange(next);
    },
    [milestones, onChange]
  );

  return (
    <div className="wizard-milestones-step" data-testid="milestones-step">
      <div className="wizard-milestones-header">
        <h3>Milestones</h3>
        <p className="wizard-milestones-hint">
          Split the reward into milestones. Shares must add up to exactly {MILESTONE_BP_TOTAL} bp (100%).
        </p>
      </div>

      {milestones.length === 0 && (
        <p className="wizard-milestones-empty">No milestones yet. Add one to split the reward.</p>
      )}

      <ul className="wizard-milestones-list">
        {milestones.map((milestone, index) => (
          <li key={index} className="wizard-milestone-item" data-testid={`milestone-${index}`}>
            <div className="wizard-milestone-order">{index + 1}</div>
            <div className="wizard-milestone-fields">
              <div className="wizard-field-group">
                <label htmlFor={`milestone-description-${index}`}>Description</label>
                <input
                  id={`milestone-description-${index}`}
                  aria-label={`Milestone ${index + 1} description`}
                  className="wizard-input"
                  value={milestone.description}
                  onChange={(e) => handleFieldChange(index, "description", e.target.value)}
                />
              </div>
              <div className="wizard-field-group">
                <label htmlFor={`milestone-share-${index}`}>Share (bp)</label>
                <input
                  id={`milestone-share-${index}`}
                  aria-label={`Milestone ${index + 1} share`}
                  className="wizard-input"
                  inputMode="numeric"
                  value={milestone.shareBp}
                  onChange={(e) => handleFieldChange(index, "shareBp", e.target.value)}
                />
              </div>
              <div className="wizard-field-group">
                <label htmlFor={`milestone-deadline-${index}`}>Deadline (optional)</label>
                <input
                  id={`milestone-deadline-${index}`}
                  aria-label={`Milestone ${index + 1} deadline`}
                  className="wizard-input"
                  type="date"
                  value={milestone.deadline}
                  onChange={(e) => handleFieldChange(index, "deadline", e.target.value)}
                />
              </div>
            </div>
            <div className="wizard-milestone-controls">
              <button
                type="button"
                className="wizard-icon-button danger"
                aria-label={`Remove milestone ${index + 1}`}
                onClick={() => handleRemove(index)}
              >
                ✕
              </button>
            </div>
            {split.rowErrors[index] && (
              <span className="wizard-field-error" role="alert">
                {split.rowErrors[index]}
              </span>
            )}
          </li>
        ))}
      </ul>

      <div className="wizard-milestones-summary">
        <div
          className="wizard-split-bar"
          role="progressbar"
          aria-label="Milestone split"
          aria-valuemin={0}
          aria-valuemax={MILESTONE_BP_TOTAL}
          aria-valuenow={split.totalBp}
        >
          <div className="wizard-split-bar-fill" style={{ width: `${percentage}%` }} />
        </div>
        <span data-testid="milestone-total">
          {split.totalBp} / {MILESTONE_BP_TOTAL} bp ({percentage.toFixed(2)}%)
        </span>
        {split.message && (
          <span className="wizard-field-error" role="alert">
            {split.message}
          </span>
        )}
      </div>

      {error && !split.message && (
        <span className="wizard-field-error" role="alert">
          {error}
        </span>
      )}

      <div className="wizard-actions">
        <button type="button" className="wizard-button" onClick={handleAdd}>
          Add Milestone
        </button>
      </div>
    </div>
  );
}
