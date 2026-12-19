import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BountyStreamEvent, useBountyStream } from '../hooks/useBountyStream';
import { useWallet } from '../lib/WalletContext';
import { BountyStatus } from '../types';

const STORAGE_KEY = 'bounty-notifications-read';
const MAX_STORED_READ_IDS = 200;

type NotificationKind = 'claimed' | 'submitted' | 'completed' | 'disputed';

interface NotificationItem {
  id: string;
  kind: NotificationKind;
  message: string;
  timestamp: number;
}

/** Only these bounty status changes produce a notification. */
const KIND_BY_STATUS: Partial<Record<BountyStatus, NotificationKind>> = {
  claimed: 'claimed',
  submitted: 'submitted',
  completed: 'completed',
  disputed: 'disputed',
};

const TITLES: Record<NotificationKind, string> = {
  claimed: 'Bounty claimed',
  submitted: 'Work submitted',
  completed: 'Bounty completed',
  disputed: 'Bounty disputed',
};

const readStoredIds = (): string[] => {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
};

const writeStoredIds = (ids: string[]) => {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(ids.slice(-MAX_STORED_READ_IDS)));
  } catch {
    // ignore storage failures (private mode, quota, etc.)
  }
};

const formatRelative = (timestamp: number): string => {
  const diff = Math.max(0, Date.now() - timestamp);
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
};

const toNotification = (event: BountyStreamEvent): NotificationItem | null => {
  const kind = KIND_BY_STATUS[event.status];
  if (!kind) return null;
  return {
    id: event.id,
    kind,
    message: `#${event.bountyId}: ${event.bounty.title}`,
    timestamp: event.receivedAt,
  };
};

export default function NotificationBell() {
  const { address } = useWallet();
  const { events } = useBountyStream({ walletAddress: address, enabled: Boolean(address) });
  const [open, setOpen] = useState(false);
  const [readIds, setReadIds] = useState<string[]>(() => readStoredIds());
  const containerRef = useRef<HTMLDivElement | null>(null);

  const notifications = useMemo<NotificationItem[]>(
    () =>
      events
        .map(toNotification)
        .filter((item): item is NotificationItem => item !== null),
    [events],
  );

  const unreadCount = useMemo(
    () => notifications.filter((item) => !readIds.includes(item.id)).length,
    [notifications, readIds],
  );

  const markAllRead = useCallback(() => {
    const merged = Array.from(new Set([...readIds, ...notifications.map((item) => item.id)]));
    setReadIds(merged);
    writeStoredIds(merged);
  }, [notifications, readIds]);

  const handleTriggerClick = useCallback(() => {
    if (!open) markAllRead();
    setOpen((prev) => !prev);
  }, [markAllRead, open]);

  useEffect(() => {
    if (!open) return;
    const handleClick = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [open]);

  if (!address) return null;

  return (
    <div className="notification-bell" ref={containerRef}>
      <button
        type="button"
        className="notification-bell__trigger"
        aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
        aria-haspopup="true"
        aria-expanded={open}
        onClick={handleTriggerClick}
      >
        <span aria-hidden="true">🔔</span>
        {unreadCount > 0 && (
          <span className="notification-bell__badge">{unreadCount > 99 ? '99+' : unreadCount}</span>
        )}
      </button>

      {open && (
        <div className="notification-bell__panel" role="menu">
          <div className="notification-bell__header">
            <span>Notifications</span>
          </div>

          {notifications.length === 0 ? (
            <p className="notification-bell__empty">No notifications yet.</p>
          ) : (
            <ul className="notification-bell__list">
              {notifications.map((item) => {
                const isUnread = !readIds.includes(item.id);
                return (
                  <li
                    key={item.id}
                    className={`notification-bell__item${isUnread ? ' notification-bell__item--unread' : ''}`}
                  >
                    <div className="notification-bell__item-content">
                      <span className="notification-bell__item-title">{TITLES[item.kind]}</span>
                      <span className="notification-bell__item-message">{item.message}</span>
                      <span className="notification-bell__item-time">{formatRelative(item.timestamp)}</span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
