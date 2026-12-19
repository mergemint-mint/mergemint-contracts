import { useCallback, useEffect, useRef, useState } from "react";
import { api, ListBountiesParams } from "../lib/api";
import { Bounty, BountyPage, BountyStatus } from "../types";
import { mapErrorMessage } from "../utils/format";
import { useIntersectionObserver } from "./useIntersectionObserver";

export type OwnershipFilter = "all" | "created" | "assigned";

/** Appends bounties not already present (by `id`), preserving order. */
export function mergeBountiesById(prev: Bounty[], next: Bounty[]): Bounty[] {
  const seen = new Set(prev.map((bounty) => bounty.id));
  const merged = [...prev];
  for (const bounty of next) {
    if (!seen.has(bounty.id)) {
      seen.add(bounty.id);
      merged.push(bounty);
    }
  }
  return merged;
}

export interface UseInfiniteBountiesOptions {
  status?: BountyStatus | "all";
  ownership?: OwnershipFilter;
  address?: string | null;
  query?: string;
  limit?: number;
  fetchFn?: (params: ListBountiesParams) => Promise<BountyPage>;
  rootMargin?: string;
  threshold?: number | number[];
}

export interface UseInfiniteBountiesResult {
  bounties: Bounty[];
  loading: boolean;
  isFetchingNextPage: boolean;
  error: string | null;
  hasMore: boolean;
  nextCursor: string | null;
  loadMore: () => Promise<void>;
  fetchNextPage: () => Promise<void>;
  refetch: () => Promise<void>;
  sentinelRef: (node: HTMLElement | null) => void;
}

/**
 * Manages cursor-based infinite pagination for bounties with IntersectionObserver support.
 *
 * @param options Configuration options including filters, wallet address, and observer thresholds.
 * @returns State and controls for rendering paginated bounties, skeleton loaders, and sentinel observer.
 */
export function useInfiniteBounties({
  status = "all",
  ownership = "all",
  address,
  query,
  limit,
  fetchFn,
  rootMargin = "100px",
  threshold = 0,
}: UseInfiniteBountiesOptions = {}): UseInfiniteBountiesResult {
  const [bounties, setBounties] = useState<Bounty[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [isFetchingNextPage, setIsFetchingNextPage] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadingRef = useRef(loading);
  loadingRef.current = loading;

  const nextCursorRef = useRef(nextCursor);
  nextCursorRef.current = nextCursor;

  const requestIdRef = useRef(0);

  const normalizedQuery = query?.trim() ? query.trim() : undefined;

  const fetchPage = useCallback(
    async (cursor?: string, isInitial = false) => {
      const currentRequestId = ++requestIdRef.current;
      setLoading(true);
      if (cursor) {
        setIsFetchingNextPage(true);
      }
      if (isInitial) {
        setError(null);
      }

      try {
        const params: ListBountiesParams = {
          status: status === "all" ? undefined : status,
          q: normalizedQuery,
          cursor,
          limit,
        };

        let page: BountyPage;
        if (fetchFn) {
          page = await fetchFn(params);
        } else if (ownership === "created" && address) {
          page = await api.getBountiesByCreator(address, params);
        } else if (ownership === "assigned" && address) {
          page = await api.getBountiesByAssignee(address, params);
        } else {
          page = await api.getBounties(params);
        }

        if (requestIdRef.current !== currentRequestId) {
          return;
        }

        setBounties((prev) => mergeBountiesById(cursor ? prev : [], page.bounties));
        setNextCursor(page.nextCursor);
      } catch (err) {
        if (requestIdRef.current !== currentRequestId) {
          return;
        }
        setError(mapErrorMessage(err instanceof Error ? err.message : String(err)));
      } finally {
        if (requestIdRef.current === currentRequestId) {
          setLoading(false);
          setIsFetchingNextPage(false);
        }
      }
    },
    [status, ownership, address, normalizedQuery, limit, fetchFn],
  );

  const loadMore = useCallback(async () => {
    if (loadingRef.current || !nextCursorRef.current) {
      return;
    }
    await fetchPage(nextCursorRef.current, false);
  }, [fetchPage]);

  const refetch = useCallback(async () => {
    await fetchPage(undefined, true);
  }, [fetchPage]);

  useEffect(() => {
    // Reset pagination whenever the query (or other filters) change.
    setNextCursor(null);
    nextCursorRef.current = null;
    fetchPage(undefined, true);
  }, [fetchPage]);

  const sentinelRef = useIntersectionObserver(
    () => {
      void loadMore();
    },
    { rootMargin, threshold },
  );

  return {
    bounties,
    loading,
    isFetchingNextPage,
    error,
    hasMore: Boolean(nextCursor),
    nextCursor,
    loadMore,
    fetchNextPage: loadMore,
    refetch,
    sentinelRef,
  };
}
