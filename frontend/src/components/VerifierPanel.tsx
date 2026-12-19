import { useMemo, useState } from 'react';
import { useBounty } from '../hooks/useBounty';

export interface VerifierPanelProps {
  bountyId: string;
  verifiers: string[];
  threshold: number;
  connectedAddress?: string | null;
  onApprove?: (bountyId: string) => Promise<void> | void;
}

export interface VerifierPanelViewProps {
  verifiers: string[];
  threshold: number;
  approvals: string[];
  connectedAddress?: string | null;
  loading?: boolean;
  error?: string | null;
  submitting?: boolean;
  submitError?: string | null;
  onApprove?: () => void;
}

export interface ApprovalProgress {
  count: number;
  threshold: number;
  percent: number;
  reached: boolean;
}

function shortenAddress(address: string): string {
  if (address.length <= 10) return address;
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

/**
 * Counts approvals that come from the verifier set only. Approvals from
 * addresses outside the set never advance the threshold.
 */
export function getApprovalProgress(
  verifiers: string[],
  approvals: string[],
  threshold: number,
): ApprovalProgress {
  const verifierSet = new Set(verifiers.map((v) => v.toLowerCase()));
  const approvedVerifiers = new Set(
    approvals
      .map((a) => a.toLowerCase())
      .filter((a) => verifierSet.has(a)),
  );
  const count = approvedVerifiers.size;
  const percent =
    threshold > 0 ? Math.min(100, Math.round((count / threshold) * 100)) : 0;
  return { count, threshold, percent, reached: count >= threshold };
}

export function VerifierPanelView({
  verifiers,
  threshold,
  approvals,
  connectedAddress,
  loading = false,
  error = null,
  submitting = false,
  submitError = null,
  onApprove,
}: VerifierPanelViewProps) {
  const normalizedAddress = connectedAddress?.toLowerCase() ?? null;

  const isVerifier = useMemo(
    () =>
      normalizedAddress !== null &&
      verifiers.some((v) => v.toLowerCase() === normalizedAddress),
    [normalizedAddress, verifiers],
  );

  const hasApproved = useMemo(
    () =>
      normalizedAddress !== null &&
      approvals.some((a) => a.toLowerCase() === normalizedAddress),
    [normalizedAddress, approvals],
  );

  const progress = useMemo(
    () => getApprovalProgress(verifiers, approvals, threshold),
    [verifiers, approvals, threshold],
  );

  const approveDisabled =
    !isVerifier || hasApproved || submitting || progress.reached || !onApprove;

  const handleApprove = () => {
    if (approveDisabled || !onApprove) return;
    onApprove();
  };

  return (
    <section className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm sm:p-6">
      <header className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="text-lg font-semibold text-gray-900">Verifier Approvals</h2>
        <span
          className={`inline-flex items-center rounded-full px-3 py-1 text-sm font-medium ${
            progress.reached
              ? 'bg-green-100 text-green-800'
              : 'bg-yellow-100 text-yellow-800'
          }`}
        >
          {progress.count} / {progress.threshold} approvals
        </span>
      </header>

      <div
        role="progressbar"
        aria-label="Approval threshold progress"
        aria-valuemin={0}
        aria-valuemax={progress.threshold}
        aria-valuenow={progress.count}
        className="mb-4 h-2 w-full overflow-hidden rounded-full bg-gray-200"
      >
        <div
          className={`h-full rounded-full transition-all ${
            progress.reached ? 'bg-green-500' : 'bg-indigo-500'
          }`}
          style={{ width: `${progress.percent}%` }}
        />
      </div>

      {loading && (
        <p className="text-sm text-gray-500">Loading approvals...</p>
      )}

      {error && !loading && (
        <p className="text-sm text-red-600">
          Failed to load approvals: {error}
        </p>
      )}

      {!loading && !error && (
        <ul className="mb-4 space-y-2">
          {verifiers.map((verifier) => {
            const approved = approvals.some(
              (a) => a.toLowerCase() === verifier.toLowerCase(),
            );
            return (
              <li
                key={verifier}
                className="flex items-center justify-between rounded-lg bg-gray-50 px-3 py-2 text-sm"
              >
                <span className="font-mono text-gray-700" title={verifier}>
                  {shortenAddress(verifier)}
                </span>
                <span
                  className={
                    approved ? 'text-green-600' : 'text-gray-400'
                  }
                >
                  {approved ? 'Approved' : 'Pending'}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {submitError && (
        <p className="mb-2 text-sm text-red-600">{submitError}</p>
      )}

      <button
        type="button"
        onClick={handleApprove}
        disabled={approveDisabled}
        className="w-full rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-gray-300 sm:w-auto"
      >
        {submitting
          ? 'Submitting...'
          : hasApproved
            ? 'Already Approved'
            : progress.reached
              ? 'Threshold Reached'
              : 'Approve Completion'}
      </button>

      {!isVerifier && normalizedAddress && (
        <p className="mt-2 text-xs text-gray-500">
          Only addresses in the verifier set can approve this bounty.
        </p>
      )}
    </section>
  );
}

export function VerifierPanel({
  bountyId,
  verifiers,
  threshold,
  connectedAddress,
  onApprove,
}: VerifierPanelProps) {
  const { approvals, loading, error, refetch } = useBounty(bountyId);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const handleApprove = async () => {
    if (submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      if (onApprove) {
        await onApprove(bountyId);
      }
      await refetch();
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Failed to submit approval',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <VerifierPanelView
      verifiers={verifiers}
      threshold={threshold}
      approvals={approvals}
      connectedAddress={connectedAddress}
      loading={loading}
      error={error}
      submitting={submitting}
      submitError={submitError}
      onApprove={handleApprove}
    />
  );
}

export default VerifierPanel;
