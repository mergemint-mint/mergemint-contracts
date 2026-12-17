import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { MergeMintClient, type Bounty, type NetworkConfig } from '@mergemint/sdk';
export interface BountyDetailProps {
  bountyId: string;
  network: NetworkConfig;
  renderActions?: (bounty: Bounty) => ReactNode;
}
export function BountyDetail({ bountyId, network, renderActions }: BountyDetailProps) {
  const client = useMemo(() => new MergeMintClient(network), [network]);
  const [bounty, setBounty] = useState<Bounty | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  useEffect(() => {
    let active = true; setLoading(true); setError(null); setBounty(null);
    client.getBounty(bountyId).then((next) => { if (active) setBounty(next); })
      .catch((reason) => { if (active) setError(reason instanceof Error ? reason : new Error(String(reason))); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [client, bountyId]);
  if (loading) return <div role="status">Loading…</div>;
  if (error) return <p role="alert">{error.message}</p>;
  if (!bounty) return <p>Bounty not found</p>;
  return <article><dl><dt>Creator</dt><dd>{bounty.creator}</dd><dt>Reward</dt><dd>{bounty.rewardAmount.toString()}</dd><dt>Status</dt><dd>{bounty.status}</dd></dl>{renderActions?.(bounty)}</article>;
}
