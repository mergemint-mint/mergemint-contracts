import { useEffect, useMemo, useState } from 'react';
import { MergeMintClient, type NetworkConfig } from '@mergemint/sdk';
export interface ListBountiesParams { creator?: string; offset?: number; limit?: number; }
export interface BountyListProps {
  network: NetworkConfig;
  filters?: ListBountiesParams;
  onBountyClick?: (id: string) => void;
}
/** First pass: load IDs. BountyCard content and pagination remain. */
export function BountyList({ network, filters, onBountyClick }: BountyListProps) {
  const client = useMemo(() => new MergeMintClient(network), [network]);
  const [ids, setIds] = useState<string[] | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const creator = filters?.creator; const offset = filters?.offset ?? 0; const limit = filters?.limit ?? 50;
  useEffect(() => {
    let active = true; setIds(null); setError(null);
    const request = creator ? client.getBountiesByCreator(creator, offset, limit) : client.getOpenBounties();
    request.then((next) => { if (active) setIds(next); }).catch((reason) => {
      if (active) setError(reason instanceof Error ? reason : new Error(String(reason)));
    });
    return () => { active = false; };
  }, [client, creator, offset, limit]);
  if (error) return <p role="alert">{error.message}</p>;
  if (ids === null) return <div role="status" aria-busy="true">Loading…</div>;
  return <ul>{ids.map((id) => <li key={id}><button type="button" onClick={() => onBountyClick?.(id)}>{id}</button></li>)}</ul>;
}
