import React, { useMemo } from 'react';
import { Contributor, ReputationPoint } from '../types';
import ReputationChart, { ReputationHistoryEntry } from './ReputationChart';
import './ProfileComponents.css';

interface ProfileStatsProps {
  contributor: Contributor;
}

/**
 * Converts oldest-first reputation points into the entries ReputationChart
 * expects, deriving each entry's `amount` as the change from the previous point.
 */
export function toChartEntries(history: ReputationPoint[]): ReputationHistoryEntry[] {
  let previous = 0;
  return history.map((point, index) => {
    const reputation = Number.isFinite(point.reputation) ? point.reputation : 0;
    const amount = index === 0 ? reputation : reputation - previous;
    previous = reputation;
    return { date: point.date, amount, reputation };
  });
}

/** Highest reputation reached, considering both the current score and every history point. */
export function peakReputation(current: number, history: ReputationPoint[]): number {
  let peak = Number.isFinite(current) ? current : 0;
  for (const point of history) {
    if (Number.isFinite(point.reputation) && point.reputation > peak) peak = point.reputation;
  }
  return peak;
}

/**
 * Renders the contributor's key statistics (reputation, completed bounties,
 * peak reputation) and a reputation-over-time chart.
 * Part of the redesigned contributor profile (#896).
 */
export function ProfileStats({ contributor }: ProfileStatsProps) {
  const chartEntries = useMemo(
    () => toChartEntries(contributor.reputationHistory),
    [contributor.reputationHistory],
  );
  const peak = peakReputation(contributor.reputation, contributor.reputationHistory);

  return (
    <section className="profile-stats" aria-label="Contributor statistics">
      <dl className="profile-stats__list">
        <div className="profile-stats__item">
          <dt className="profile-stats__label">Reputation</dt>
          <dd className="profile-stats__value profile-stats__value--reputation">
            {contributor.reputation.toLocaleString()}
          </dd>
        </div>

        <div className="profile-stats__item">
          <dt className="profile-stats__label">Completed bounties</dt>
          <dd className="profile-stats__value profile-stats__value--completed">
            {contributor.completedBounties}
          </dd>
        </div>

        <div className="profile-stats__item">
          <dt className="profile-stats__label">Peak reputation</dt>
          <dd className="profile-stats__value profile-stats__value--peak">
            {peak.toLocaleString()}
          </dd>
        </div>
      </dl>

      <div className="profile-stats__chart">
        <ReputationChart history={chartEntries} />
      </div>
    </section>
  );
}
