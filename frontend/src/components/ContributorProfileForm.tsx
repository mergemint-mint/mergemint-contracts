/**
 * ContributorProfileForm — reusable component for editing contributor metadata
 * and viewing assigned bounties. Migrated from app/src/components/ContributorProfile.tsx
 * as part of frontend consolidation (#916).
 */
import React, { useEffect, useState } from 'react';
import { CharCounter } from './CharCounter';
import { TxButton } from './TxButton';
import { TxResultBanner } from './TxResultBanner';
import { useTxFlow } from '../hooks/useTxFlow';
import { METADATA_URI_MAX_LENGTH, validateMetadataUri } from '../lib/validation';
import { API_BASE, api } from '../lib/api';
import { NetworkName } from '../lib/types';

// Minimal Bounty type used for the assignee list display
interface AssigneeBounty {
  id: string;
  title: string;
  status: string;
  reward: string;
}

interface ContributorProfileFormProps {
  initialMetadata?: string;
  /** Stellar address of the contributor — signs the update and fetches assigned bounties. */
  address?: string;
  network: NetworkName;
}

export function ContributorProfileForm({
  initialMetadata = '',
  address,
  network,
}: ContributorProfileFormProps) {
  const [metadata, setMetadata] = useState(initialMetadata);
  const [assignedBounties, setAssignedBounties] = useState<AssigneeBounty[]>([]);
  const [bountiesLoading, setBountiesLoading] = useState(false);
  const [bountiesError, setBountiesError] = useState<string | null>(null);
  const { pending, error, result, retry, run } = useTxFlow(network);

  const uriError = validateMetadataUri(metadata);
  // Only surface the message once the user has typed something; the empty state is covered by the disabled button.
  const validationError = metadata.trim() ? uriError : null;
  const canSubmit = Boolean(address) && uriError === null;

  // Fetch bounties assigned to this contributor whenever the address changes.
  // Uses the GET /api/v1/bounties/assignee/{address} endpoint (#481).
  useEffect(() => {
    if (!address) return;

    setBountiesLoading(true);
    setBountiesError(null);

    fetch(`${API_BASE}/bounties/assignee/${encodeURIComponent(address)}`)
      .then((res) => {
        if (!res.ok) throw new Error(`Failed to fetch assigned bounties (${res.status})`);
        return res.json() as Promise<{ bounties: AssigneeBounty[] }>;
      })
      .then((data) => setAssignedBounties(data.bounties ?? []))
      .catch((err: Error) => setBountiesError(err.message))
      .finally(() => setBountiesLoading(false));
  }, [address]);

  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    if (!address || uriError) return;
    const uri = metadata.trim();
    try {
      await run(() => api.updateContributorMetadata(address, uri));
    } catch {
      // useTxFlow already stores the failure in `error`, which TxResultBanner shows.
      return;
    }
    setMetadata('');
  }

  return (
    <div className="contributor-profile">
      <form onSubmit={handleSave} className="contributor-profile-form">
        <label htmlFor="contributor-metadata">Metadata URI</label>
        <input
          id="contributor-metadata"
          type="url"
          value={metadata}
          maxLength={METADATA_URI_MAX_LENGTH}
          disabled={pending}
          aria-invalid={validationError ? true : undefined}
          aria-describedby={validationError ? 'contributor-metadata-error' : undefined}
          onChange={(event) => setMetadata(event.target.value)}
        />
        <div className="field-footer">
          <CharCounter length={metadata.length} max={METADATA_URI_MAX_LENGTH} />
          <span className="helper-text">
            Must be an http:// or https:// URL, up to {METADATA_URI_MAX_LENGTH} characters.
          </span>
        </div>
        {validationError && (
          <span id="contributor-metadata-error" className="field-error" role="alert">
            {validationError}
          </span>
        )}
        <TxButton
          type="submit"
          pending={pending}
          pendingLabel="Saving…"
          disabled={!canSubmit}
        >
          Save
        </TxButton>
        <TxResultBanner result={result} error={error} onRetry={retry} retrying={pending} />
      </form>

      {address && (
        <section className="assigned-bounties">
          <h3>Assigned Bounties</h3>
          {bountiesLoading && <p className="loading-text">Loading assigned bounties…</p>}
          {bountiesError && (
            <p className="error-text">Could not load assigned bounties: {bountiesError}</p>
          )}
          {!bountiesLoading && !bountiesError && assignedBounties.length === 0 && (
            <p className="empty-text">No bounties assigned to this contributor.</p>
          )}
          {assignedBounties.length > 0 && (
            <ul className="bounty-list">
              {assignedBounties.map((b) => (
                <li key={b.id} className="bounty-item">
                  <span className="bounty-title">{b.title}</span>
                  <span className={`bounty-status bounty-status--${b.status}`}>{b.status}</span>
                  <span className="bounty-reward">{b.reward}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
