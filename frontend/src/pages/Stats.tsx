import React, { useEffect, useState } from 'react';

interface StatusCount {
  status: string;
  count: number;
}

interface TokenTotal {
  token_address: string;
  amount: number;
  decimals: number;
}

interface TopContributor {
  address: string;
  completed_bounties: number;
}

interface StatsResponse {
  open_bounties: number;
  bounties_by_status: StatusCount[];
  total_paid_out: TokenTotal[];
  active_contributors: number;
  top_contributors: TopContributor[];
}

const STATS_ENDPOINT = '/api/stats';

const STATUS_ORDER = ['open', 'claimed', 'submitted', 'completed', 'cancelled'];

function statusRank(status: string): number {
  const index = STATUS_ORDER.indexOf(status);
  return index === -1 ? STATUS_ORDER.length : index;
}

function formatCount(value: number): string {
  return value.toLocaleString();
}

function formatTokenAmount(amount: number, decimals: number): string {
  return (amount / 10 ** decimals).toLocaleString(undefined, { maximumFractionDigits: 7 });
}

function shortenAddress(address: string): string {
  return address.length > 12 ? `${address.slice(0, 6)}…${address.slice(-4)}` : address;
}

function SkeletonBlock({ width }: { width: string }) {
  return (
    <span
      className="stats-skeleton"
      style={{
        display: 'inline-block',
        width,
        height: '1em',
        borderRadius: 4,
        background: 'rgba(127, 127, 127, 0.25)',
      }}
      aria-hidden="true"
    />
  );
}

function StatusBars({ statuses }: { statuses: StatusCount[] }) {
  const max = Math.max(1, ...statuses.map((entry) => entry.count));
  return (
    <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '0.5rem' }}>
      {statuses.map((entry) => (
        <li
          key={entry.status}
          style={{
            display: 'grid',
            gridTemplateColumns: '7rem 1fr 4rem',
            alignItems: 'center',
            gap: '0.5rem',
          }}
        >
          <span style={{ textTransform: 'capitalize' }}>{entry.status}</span>
          <span
            role="img"
            aria-label={`${entry.status}: ${entry.count}`}
            style={{
              display: 'block',
              height: 12,
              borderRadius: 4,
              overflow: 'hidden',
              background: 'rgba(127, 127, 127, 0.15)',
            }}
          >
            <span
              style={{
                display: 'block',
                height: '100%',
                width: `${(entry.count / max) * 100}%`,
                background: '#3b82f6',
              }}
            />
          </span>
          <span style={{ textAlign: 'right' }}>{formatCount(entry.count)}</span>
        </li>
      ))}
    </ul>
  );
}

export function Stats() {
  const [data, setData] = useState<StatsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(STATS_ENDPOINT);
        if (!res.ok) {
          throw new Error(`Failed to load stats (${res.status})`);
        }
        const json = (await res.json()) as StatsResponse;
        if (!cancelled) setData(json);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load stats');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, []);

  const statuses = data
    ? [...data.bounties_by_status].sort(
        (left, right) => statusRank(left.status) - statusRank(right.status),
      )
    : [];
  const totalBounties = statuses.reduce((sum, entry) => sum + entry.count, 0);
  const completedBounties = statuses.find((entry) => entry.status === 'completed')?.count ?? 0;

  return (
    <main className="stats-page" style={{ maxWidth: 960, margin: '0 auto', padding: '1.5rem' }}>
      <h1>Platform Stats</h1>

      {error && (
        <div role="alert" className="stats-error" style={{ color: '#b00020', marginBottom: '1rem' }}>
          {error}
        </div>
      )}

      <section
        className="stats-overview"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
          gap: '1rem',
          marginBottom: '2rem',
        }}
      >
        <div className="stats-card">
          <h2>Total Bounties</h2>
          <p>{loading ? <SkeletonBlock width="4ch" /> : formatCount(totalBounties)}</p>
        </div>
        <div className="stats-card">
          <h2>Open</h2>
          <p>{loading ? <SkeletonBlock width="4ch" /> : formatCount(data?.open_bounties ?? 0)}</p>
        </div>
        <div className="stats-card">
          <h2>Completed</h2>
          <p>{loading ? <SkeletonBlock width="4ch" /> : formatCount(completedBounties)}</p>
        </div>
        <div className="stats-card">
          <h2>Contributors</h2>
          <p>
            {loading ? <SkeletonBlock width="4ch" /> : formatCount(data?.active_contributors ?? 0)}
          </p>
        </div>
      </section>

      <section className="stats-status" style={{ marginBottom: '2rem' }}>
        <h2>Bounties by Status</h2>
        {loading ? (
          <ul>
            <li><SkeletonBlock width="30ch" /></li>
            <li><SkeletonBlock width="20ch" /></li>
          </ul>
        ) : statuses.length > 0 ? (
          <StatusBars statuses={statuses} />
        ) : (
          <p>No bounties yet.</p>
        )}
      </section>

      <section className="stats-totals" style={{ marginBottom: '2rem' }}>
        <h2>Reward Volume by Token</h2>
        {loading ? (
          <ul>
            <li><SkeletonBlock width="12ch" /></li>
            <li><SkeletonBlock width="10ch" /></li>
          </ul>
        ) : data && data.total_paid_out.length > 0 ? (
          <ul>
            {data.total_paid_out.map((entry) => (
              <li key={entry.token_address}>
                <strong title={entry.token_address}>{shortenAddress(entry.token_address)}</strong>:{' '}
                {formatTokenAmount(entry.amount, entry.decimals)}
              </li>
            ))}
          </ul>
        ) : (
          <p>No completed payouts yet.</p>
        )}
      </section>

      <section className="stats-contributors">
        <h2>Top Contributors</h2>
        {loading ? (
          <ul>
            <li><SkeletonBlock width="20ch" /></li>
            <li><SkeletonBlock width="18ch" /></li>
            <li><SkeletonBlock width="22ch" /></li>
          </ul>
        ) : data && data.top_contributors.length > 0 ? (
          <ol>
            {data.top_contributors.map((entry) => (
              <li key={entry.address}>
                <span title={entry.address}>{shortenAddress(entry.address)}</span> —{' '}
                {formatCount(entry.completed_bounties)} completed
              </li>
            ))}
          </ol>
        ) : (
          <p>No completed bounties yet.</p>
        )}
      </section>
    </main>
  );
}

export default Stats;
