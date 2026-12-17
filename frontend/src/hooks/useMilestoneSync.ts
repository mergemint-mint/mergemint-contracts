import { useEffect, useState } from 'react';
import type { Bounty } from '../types';

/** First pass: polling only. Tracker integration and optimistic rollback remain. */
export function useMilestoneSync(bountyId: string | undefined, enabled = true) {
  const [bounty, setBounty] = useState<Bounty | null>(null);
  const [error, setError] = useState<Error | null>(null);
  useEffect(() => {
    if (!bountyId || !enabled) return;
    let active = true;
    let polling = false;
    const controller = new AbortController();
    const poll = async () => {
      if (polling) return;
      polling = true;
      try {
        const response = await fetch(`/bounties/${encodeURIComponent(bountyId)}`, { signal: controller.signal });
        if (!response.ok) throw new Error(`Bounty refresh failed: ${response.status}`);
        const next = await response.json() as Bounty;
        if (active) { setBounty(next); setError(null); }
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason : new Error(String(reason)));
      } finally { polling = false; }
    };
    void poll();
    const timer = setInterval(() => { void poll(); }, 10_000);
    return () => { active = false; controller.abort(); clearInterval(timer); };
  }, [bountyId, enabled]);
  return { bounty, error };
}
