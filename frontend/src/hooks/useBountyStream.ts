import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api, API_BASE } from '../lib/api';
import { Bounty, BountyStatus } from '../types';

/** Maximum number of wallet-scoped stream events retained in memory. */
const MAX_STREAM_EVENTS = 50;

/**
 * A bounty status change observed on the stream that concerns the connected wallet.
 */
export interface BountyStreamEvent {
  /** Unique identifier for this event instance. */
  id: string;
  /** ID of the bounty that changed. */
  bountyId: string;
  /** The bounty's status after the change. */
  status: BountyStatus;
  /** Full bounty snapshot at the time of the change. */
  bounty: Bounty;
  /** Local timestamp (ms since epoch) when the event was received. */
  receivedAt: number;
}

/**
 * Options configuring the useBountyStream hook.
 */
export interface UseBountyStreamOptions {
  /** Callback fired whenever a bounty update is processed. */
  onBountyUpdated?: (bountyId: string, bounty?: Bounty) => void;
  /**
   * Connected wallet address. When set, status changes are recorded in `events`
   * only for bounties this wallet created or is assigned to.
   */
  walletAddress?: string | null;
  /** State dispatcher for updating the local bounty list. */
  setBounties?: React.Dispatch<React.SetStateAction<Bounty[]>>;
  /** Active status filter applied to incoming bounties. */
  filterStatus?: BountyStatus | 'all';
  /** Whether the SSE stream connection is active. */
  enabled?: boolean;
  /** Initial reconnection delay in milliseconds. */
  initialDelayMs?: number;
  /** Maximum reconnection delay under exponential backoff. */
  maxDelayMs?: number;
  /** Multiplier for exponential backoff progression. */
  backoffFactor?: number;
  /** Duration in milliseconds that a card remains highlighted after an update. */
  highlightDurationMs?: number;
  /** Endpoint URL for the SSE stream. */
  url?: string;
  /** Custom data fetcher for retrieving full bounty details. */
  fetchBounty?: (id: string) => Promise<Bounty>;
  /** Optional factory for injecting custom EventSource instances. */
  eventSourceFactory?: (url: string) => EventSource;
}

/**
 * Return type representing active stream state and highlighted bounties.
 */
export interface UseBountyStreamResult {
  /** Set of bounty IDs currently highlighted. */
  highlightedIds: Set<string>;
  /** Predicate checking whether a specific bounty ID is highlighted. */
  isHighlighted: (id: string) => boolean;
  /** Whether the stream connection is currently open. */
  isConnected: boolean;
  /** Error encountered during connection or event handling. */
  error: Event | Error | null;
  /** Same as `error`; surfaced under a stable name for consumer banners. */
  streamError: Event | Error | null;
  /** Current reconnection attempt index. */
  reconnectAttempt: number;
  /** Recent wallet-scoped status changes, newest first. Empty unless `walletAddress` is set. */
  events: BountyStreamEvent[];
}

const normalizeAddress = (value?: string | null): string => (value ? value.toLowerCase() : '');

/**
 * Computes the backoff delay duration in milliseconds for a given attempt.
 *
 * @param attempt - The zero-indexed reconnection attempt count.
 * @param initialDelayMs - The baseline initial delay.
 * @param backoffFactor - Multiplier applied on each subsequent attempt.
 * @param maxDelayMs - Upper ceiling for backoff delay.
 * @returns Bounded delay duration in milliseconds.
 */
export function calculateBackoffDelay(
  attempt: number,
  initialDelayMs: number = 1000,
  backoffFactor: number = 2,
  maxDelayMs: number = 30000
): number {
  const computed = initialDelayMs * Math.pow(backoffFactor, attempt);
  return Math.min(computed, maxDelayMs);
}

/**
 * Hook for consuming the SSE bounty stream with automatic backoff reconnect and card highlighting.
 *
 * @param optionsOrSetBounties - Configuration options or a setBounties state dispatcher.
 * @param secondaryOptions - Optional configuration options when the first argument is a state dispatcher.
 * @returns Stream connection state and highlighted card indicators.
 */
export function useBountyStream(
  optionsOrSetBounties?: UseBountyStreamOptions | React.Dispatch<React.SetStateAction<Bounty[]>>,
  secondaryOptions?: UseBountyStreamOptions
): UseBountyStreamResult {
  const options: UseBountyStreamOptions =
    typeof optionsOrSetBounties === 'function'
      ? { ...secondaryOptions, setBounties: optionsOrSetBounties }
      : optionsOrSetBounties ?? {};

  const {
    onBountyUpdated,
    setBounties,
    filterStatus = 'all',
    enabled = true,
    initialDelayMs = 2000,
    maxDelayMs = 30000,
    backoffFactor = 2,
    highlightDurationMs = 2500,
    url = `${API_BASE}/bounties/stream`,
    fetchBounty = api.getBounty,
    eventSourceFactory,
    walletAddress,
  } = options;

  const [highlightedIds, setHighlightedIds] = useState<Set<string>>(new Set());
  const [isConnected, setIsConnected] = useState<boolean>(false);
  const [error, setError] = useState<Event | Error | null>(null);
  const [reconnectAttempt, setReconnectAttempt] = useState<number>(0);
  const [events, setEvents] = useState<BountyStreamEvent[]>([]);

  const attemptRef = useRef<number>(0);
  const reconnectTimerRef = useRef<number | null>(null);
  const eventSourceRef = useRef<EventSource | null>(null);
  const highlightTimersRef = useRef<Map<string, number>>(new Map());
  // Refs keep the stream subscription stable when the wallet changes.
  const walletRef = useRef<string>(normalizeAddress(walletAddress));
  walletRef.current = normalizeAddress(walletAddress);
  const lastStatusRef = useRef<Map<string, BountyStatus>>(new Map());
  const eventSeqRef = useRef<number>(0);

  const triggerHighlight = useCallback(
    (bountyId: string) => {
      setHighlightedIds((prev) => {
        const next = new Set(prev);
        next.add(bountyId);
        return next;
      });

      const existingTimer = highlightTimersRef.current.get(bountyId);
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
      }

      const timerId = window.setTimeout(() => {
        setHighlightedIds((prev) => {
          const next = new Set(prev);
          next.delete(bountyId);
          return next;
        });
        highlightTimersRef.current.delete(bountyId);
      }, highlightDurationMs);

      highlightTimersRef.current.set(bountyId, timerId);
    },
    [highlightDurationMs]
  );

  const mergeBounty = useCallback(
    (updated: Bounty) => {
      if (!setBounties) return;
      setBounties((prev) => {
        const index = prev.findIndex((b) => b.id === updated.id);
        if (index !== -1) {
          const next = [...prev];
          next[index] = updated;
          return next;
        }
        if (filterStatus === 'all' || updated.status === filterStatus) {
          return [updated, ...prev];
        }
        return prev;
      });
    },
    [setBounties, filterStatus]
  );

  const recordWalletEvent = useCallback((bounty: Bounty) => {
    const wallet = walletRef.current;
    if (!wallet) return;

    const isRelevant =
      normalizeAddress(bounty.creator) === wallet || normalizeAddress(bounty.assignee) === wallet;
    if (!isRelevant) return;

    // Skip repeated updates that do not change the status (e.g. metadata edits).
    const previousStatus = lastStatusRef.current.get(bounty.id);
    lastStatusRef.current.set(bounty.id, bounty.status);
    if (previousStatus === bounty.status) return;

    const receivedAt = Date.now();
    eventSeqRef.current += 1;
    const event: BountyStreamEvent = {
      id: `${bounty.id}-${bounty.status}-${receivedAt}-${eventSeqRef.current}`,
      bountyId: bounty.id,
      status: bounty.status,
      bounty,
      receivedAt,
    };
    setEvents((prev) => [event, ...prev].slice(0, MAX_STREAM_EVENTS));
  }, []);

  const handleMessagePayload = useCallback(
    async (raw: string) => {
      try {
        const parsed = JSON.parse(raw);
        const bountyId = parsed.bountyId ?? parsed.id;
        if (!bountyId || typeof bountyId !== 'string') {
          return;
        }

        triggerHighlight(bountyId);

        let bountyData: Bounty | undefined;
        if (parsed.title && parsed.status && parsed.reward) {
          bountyData = parsed as Bounty;
        } else {
          try {
            bountyData = await fetchBounty(bountyId);
          } catch {
            bountyData = undefined;
          }
        }

        if (bountyData) {
          mergeBounty(bountyData);
          recordWalletEvent(bountyData);
        }

        if (onBountyUpdated) {
          onBountyUpdated(bountyId, bountyData);
        }
      } catch {
        return;
      }
    },
    [fetchBounty, mergeBounty, onBountyUpdated, recordWalletEvent, triggerHighlight]
  );

  useEffect(() => {
    if (!enabled) {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      setIsConnected(false);
      return;
    }

    let isSubscribed = true;

    const connect = () => {
      if (!isSubscribed) return;

      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }

      // Environments without EventSource (older browsers, jsdom) simply get
      // no live updates; the list still works via regular fetching.
      if (!eventSourceFactory && typeof EventSource === 'undefined') return;

      const es = eventSourceFactory ? eventSourceFactory(url) : new EventSource(url);
      eventSourceRef.current = es;

      es.onopen = () => {
        if (!isSubscribed) return;
        setIsConnected(true);
        setError(null);
        attemptRef.current = 0;
        setReconnectAttempt(0);
      };

      es.onerror = (evt) => {
        if (!isSubscribed) return;
        setIsConnected(false);
        setError(evt);
        es.close();
        eventSourceRef.current = null;

        const delay = calculateBackoffDelay(
          attemptRef.current,
          initialDelayMs,
          backoffFactor,
          maxDelayMs
        );
        attemptRef.current += 1;
        setReconnectAttempt(attemptRef.current);

        if (reconnectTimerRef.current !== null) {
          window.clearTimeout(reconnectTimerRef.current);
        }
        reconnectTimerRef.current = window.setTimeout(() => {
          reconnectTimerRef.current = null;
          connect();
        }, delay);
      };

      const onMessage = (event: MessageEvent) => {
        if (!isSubscribed) return;
        handleMessagePayload(event.data);
      };

      es.addEventListener('bounty_updated', onMessage);
      es.addEventListener('message', onMessage);
    };

    // When the tab regains visibility, skip any pending backoff wait and reconnect now.
    const handleVisibilityChange = () => {
      if (!isSubscribed || document.visibilityState !== 'visible') return;
      if (reconnectTimerRef.current === null) return;
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
      connect();
    };

    connect();
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    return () => {
      isSubscribed = false;
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
      highlightTimersRef.current.forEach((timerId) => window.clearTimeout(timerId));
      highlightTimersRef.current.clear();
    };
  }, [
    enabled,
    url,
    initialDelayMs,
    maxDelayMs,
    backoffFactor,
    eventSourceFactory,
    handleMessagePayload,
  ]);

  const isHighlighted = useCallback(
    (id: string) => highlightedIds.has(id),
    [highlightedIds]
  );

  return {
    highlightedIds,
    isHighlighted,
    isConnected,
    error,
    streamError: error,
    reconnectAttempt,
    events,
  };
}
