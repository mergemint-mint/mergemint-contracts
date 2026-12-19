import React from 'react';
import { Contributor } from '../types';
import { shortenAddress } from '../utils/format';
import { CopyButton } from './CopyButton';
import { ReputationBadge } from './ReputationBadge';
import './ProfileComponents.css';

interface ProfileHeaderProps {
  contributor: Contributor;
  /** True when this profile belongs to the connected wallet. */
  isOwn?: boolean;
}

/** FNV-1a 32-bit hash. Deterministic, so an address always renders the same avatar. */
function hashString(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/**
 * Derives a symmetric 5x5 identicon grid and a hue from the address.
 * Columns 0-2 come from 15 hash bits; columns 3-4 mirror columns 1-0.
 */
function identiconFor(address: string): { cells: boolean[][]; hue: number } {
  const seed = hashString(address);
  const cells: boolean[][] = [];
  for (let row = 0; row < 5; row++) {
    const left = [0, 1, 2].map((col) => ((seed >>> (row * 3 + col)) & 1) === 1);
    cells.push([...left, left[1], left[0]]);
  }
  return { cells, hue: (seed >>> 16) % 360 };
}

function Identicon({ address }: { address: string }) {
  const { cells, hue } = identiconFor(address);
  const fill = `hsl(${hue} 60% 45%)`;
  return (
    <svg
      className="profile-header__avatar-svg"
      viewBox="0 0 5 5"
      width={64}
      height={64}
      shapeRendering="crispEdges"
      aria-hidden="true"
      focusable="false"
    >
      <rect width="5" height="5" fill="#f3f4f6" />
      {cells.flatMap((row, y) =>
        row.map((on, x) => (on ? <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={fill} /> : null)),
      )}
    </svg>
  );
}

/**
 * Shows an identicon avatar, the shortened address with a copy button, the
 * reputation tier badge, and an "own profile" badge when applicable.
 * Part of the redesigned contributor profile (#896).
 */
export function ProfileHeader({ contributor, isOwn = false }: ProfileHeaderProps) {
  return (
    <header className="profile-header">
      <div className="profile-header__avatar">
        <Identicon address={contributor.address} />
      </div>

      <div className="profile-header__info">
        <h1 className="profile-header__address" title={contributor.address}>
          {shortenAddress(contributor.address, 6, 6)}
          <CopyButton value={contributor.address} />
        </h1>

        <div className="profile-header__meta">
          <ReputationBadge score={contributor.reputation} />
          {isOwn && (
            <span className="profile-header__badge profile-header__badge--own">Your profile</span>
          )}
        </div>
      </div>
    </header>
  );
}
