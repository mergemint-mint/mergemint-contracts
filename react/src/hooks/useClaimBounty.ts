import { useCallback, useRef, useState } from 'react';
import type { MergeMintClient } from '@mergemint/sdk';
/** Builds the claim transaction using the existing SDK. Wallet submission remains caller-owned. */
export function useClaimBounty(client: MergeMintClient, contributor: string, sourceAccount = contributor) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [result, setResult] = useState<Awaited<ReturnType<MergeMintClient['claimBounty']>> | null>(null);
  const inFlight = useRef(false);
  const claim = useCallback(async (bountyId: string) => {
    if (inFlight.current) throw new Error('Claim already in progress');
    inFlight.current = true; setPending(true); setError(null); setResult(null);
    try { const next = await client.claimBounty(contributor, bountyId, sourceAccount); setResult(next); return next; }
    catch (reason) { const normalized = reason instanceof Error ? reason : new Error(String(reason)); setError(normalized); throw normalized; }
    finally { inFlight.current = false; setPending(false); }
  }, [client, contributor, sourceAccount]);
  return { claim, pending, error, result };
}
