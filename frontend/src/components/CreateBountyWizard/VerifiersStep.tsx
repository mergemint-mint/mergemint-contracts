import React from "react";
import type { VerifiersStepErrors } from "../../lib/validation";

export interface VerifiersStepProps {
  verifiers: string[];
  threshold: number;
  errors: VerifiersStepErrors;
  onAddVerifier: () => void;
  onRemoveVerifier: (index: number) => void;
  onVerifierChange: (index: number, value: string) => void;
  onThresholdChange: (value: number) => void;
}

/**
 * Verifiers step of the create bounty wizard: manages the multi-sig verifier
 * Stellar addresses and the approval threshold.
 * @param props Verifier list, threshold, field errors and change handlers
 * @returns The rendered VerifiersStep component
 */
export function VerifiersStep({
  verifiers,
  threshold,
  errors,
  onAddVerifier,
  onRemoveVerifier,
  onVerifierChange,
  onThresholdChange,
}: VerifiersStepProps) {
  return (
    <>
      <div className="wizard-field-group">
        <label htmlFor="verifier">Verifiers</label>
        {verifiers.map((verifier, index) => (
          <div key={index} className="wizard-verifier-row">
            <input
              id={`verifier-${index}`}
              aria-label={`Verifier ${index + 1}`}
              className="wizard-input"
              value={verifier}
              onChange={(e) => onVerifierChange(index, e.target.value)}
            />
            <button
              type="button"
              className="wizard-icon-button danger"
              aria-label={`Remove verifier ${index + 1}`}
              onClick={() => onRemoveVerifier(index)}
            >
              ✕
            </button>
          </div>
        ))}
        <button type="button" className="wizard-button" onClick={onAddVerifier}>
          Add Verifier
        </button>
        {errors.verifiers && (
          <span className="wizard-field-error" role="alert">
            {errors.verifiers}
          </span>
        )}
      </div>

      <div className="wizard-field-group">
        <label htmlFor="threshold">Approval Threshold</label>
        <input
          id="threshold"
          aria-label="Approval Threshold"
          className="wizard-input"
          type="number"
          min={1}
          max={verifiers.length || 1}
          value={threshold}
          onChange={(e) => {
            const value = parseInt(e.target.value, 10);
            onThresholdChange(Number.isFinite(value) ? value : 1);
          }}
        />
        {errors.threshold && (
          <span className="wizard-field-error" role="alert">
            {errors.threshold}
          </span>
        )}
      </div>
    </>
  );
}
