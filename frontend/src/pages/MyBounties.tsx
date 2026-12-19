import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, BountySortField, ListBountiesParams, SortOrder } from '../lib/api';
import { useWallet } from '../lib/WalletContext';
import { BountyCard } from '../components/BountyCard';
import { BountyFilters } from '../components/BountyFilters';
import { EmptyState } from '../components/EmptyState';
import { mapErrorMessage } from '../utils/format';
import type { Bounty, BountyStatus } from '../types';

type OwnerTab = 'created' | 'assigned' | 'all';

const TAB_LABELS: Record<OwnerTab, string> = {
  created: 'Created by me',
  assigned: 'Assigned to me',
  all: 'All mine',
};

const EMPTY_STATES: Record<OwnerTab, { title: string; description: string }> = {
  created: {
    title: 'No bounties created yet',
    description: 'Bounties you create will appear here.',
  },
  assigned: {
    title: 'No bounties assigned to you',
    description: 'Bounties you claim or are assigned will appear here.',
  },
  all: {
    title: 'No bounties yet',
    description: 'Bounties you create or are assigned will appear here.',
  },
};

/**
 * Merges two bounty pages, dropping duplicates (a bounty can be both created
 * and assigned by the same wallet) while keeping server order.
 */
function mergeUnique(a: Bounty[], b: Bounty[]): Bounty[] {
  const seen = new Set<string>();
  const out: Bounty[] = [];
  for (const bounty of [...a, ...b]) {
    if (!seen.has(bounty.id)) {
      seen.add(bounty.id);
      out.push(bounty);
    }
  }
  return out;
}

/** Creator/assignee dashboard for the connected wallet's bounties (#1063, #1360). */
export default function MyBounties() {
  const { address, connect, connecting } = useWallet();
  const navigate = useNavigate();
  const [tab, setTab] = useState<OwnerTab>('created');
  const [status, setStatus] = useState<BountyStatus | 'all'>('all');
  const [tag, setTag] = useState('');
  const [sort, setSort] = useState<BountySortField>('created');
  const [order, setOrder] = useState<SortOrder>('desc');
  const [q, setQ] = useState('');
  const [bounties, setBounties] = useState<Bounty[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  // Start loading so the empty state doesn't flash before the first fetch.
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchPage = useCallback(
    async (cursor?: string) => {
      if (!address) return;
      setLoading(true);
      setError(null);
      try {
        const params: ListBountiesParams = {
          status: status === 'all' ? undefined : status,
          tag: tag || undefined,
          sort,
          order,
          cursor,
        };
        // "All mine" merges the first page of each list; it has no cursor of its own.
        if (tab === 'all') {
          const [created, assigned] = await Promise.all([
            api.getBountiesByCreator(address, { ...params, cursor: undefined }),
            api.getBountiesByAssignee(address, { ...params, cursor: undefined }),
          ]);
          setBounties(mergeUnique(created.bounties ?? [], assigned.bounties ?? []));
          setNextCursor(null);
        } else {
          const page =
            tab === 'created'
              ? await api.getBountiesByCreator(address, params)
              : await api.getBountiesByAssignee(address, params);
          setBounties((prev) => (cursor ? [...prev, ...(page.bounties ?? [])] : page.bounties ?? []));
          setNextCursor(page.nextCursor ?? null);
        }
      } catch (err) {
        setError(mapErrorMessage(err instanceof Error ? err.message : String(err)));
      } finally {
        setLoading(false);
      }
    },
    [address, tab, status, tag, sort, order]
  );

  useEffect(() => {
    void fetchPage();
  }, [fetchPage]);

  // Keyword search is not supported by the API, so it narrows the loaded page locally.
  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return bounties;
    return bounties.filter(
      (bounty) =>
        bounty.id.toLowerCase().includes(needle) ||
        bounty.creator.toLowerCase().includes(needle)
    );
  }, [bounties, q]);

  const handleReset = useCallback(() => {
    setStatus('all');
    setTag('');
    setSort('created');
    setOrder('desc');
    setQ('');
  }, []);

  if (!address) {
    return (
      <main className="my-bounties">
        <h1>My bounties</h1>
        <p>Connect your wallet to see the bounties you created or were assigned.</p>
        <button type="button" onClick={() => void connect()} disabled={connecting}>
          {connecting ? 'Connecting…' : 'Connect wallet'}
        </button>
      </main>
    );
  }

  return (
    <main className="my-bounties">
      <h1>My bounties</h1>
      <p>Manage the bounties you created and track the ones assigned to you.</p>
      <Link to="/create">Create bounty</Link>

      <div role="tablist" aria-label="Bounty ownership" className="my-bounties__tabs">
        {(Object.keys(TAB_LABELS) as OwnerTab[]).map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            id={`my-bounties-tab-${value}`}
            aria-selected={tab === value}
            aria-controls="my-bounties-panel"
            tabIndex={tab === value ? 0 : -1}
            className={tab === value ? 'my-bounties__tab my-bounties__tab--active' : 'my-bounties__tab'}
            onClick={() => setTab(value)}
          >
            {TAB_LABELS[value]}
          </button>
        ))}
      </div>

      <div role="tabpanel" id="my-bounties-panel" aria-labelledby={`my-bounties-tab-${tab}`}>
        <BountyFilters
          status={status}
          tag={tag}
          q={q}
          sort={sort}
          order={order}
          onStatusChange={setStatus}
          onTagChange={setTag}
          onQueryChange={setQ}
          onSortChange={setSort}
          onOrderChange={setOrder}
          onReset={handleReset}
        />

        {error && (
          <>
            <p role="alert">{error}</p>
            <button type="button" onClick={() => void fetchPage()}>
              Retry
            </button>
          </>
        )}

        {!loading && !error && visible.length === 0 && (
          <EmptyState
            title={EMPTY_STATES[tab].title}
            description={EMPTY_STATES[tab].description}
            action={
              tab === 'assigned'
                ? { label: 'Browse open bounties', onClick: () => navigate('/') }
                : { label: 'Create bounty', onClick: () => navigate('/create') }
            }
          />
        )}

        <div className="bounty-grid">
          {visible.map((bounty) => (
            <BountyCard key={bounty.id} bounty={bounty} currentUser={address} />
          ))}
          {loading && (
            <>
              <BountyCard key="loading-skeleton-1" loading />
              <BountyCard key="loading-skeleton-2" loading />
              <BountyCard key="loading-skeleton-3" loading />
            </>
          )}
        </div>

        {nextCursor && (
          <button type="button" onClick={() => void fetchPage(nextCursor)} disabled={loading}>
            {loading ? 'Loading…' : 'Load more'}
          </button>
        )}
      </div>
    </main>
  );
}
