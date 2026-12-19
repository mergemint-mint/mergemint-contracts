import { useCallback, useEffect, useRef } from "react";

export interface UseIntersectionObserverOptions {
  root?: Element | null;
  rootMargin?: string;
  threshold?: number | number[];
}

/**
 * Invokes `onIntersect` whenever the attached element enters the viewport.
 *
 * @param onIntersect Callback fired on intersection. The latest callback is always used, so it may close over fresh state.
 * @param options IntersectionObserver options.
 * @returns A callback ref to attach to the element being observed.
 */
export function useIntersectionObserver(
  onIntersect: () => void,
  { root, rootMargin, threshold }: UseIntersectionObserverOptions = {},
): (node: HTMLElement | null) => void {
  const onIntersectRef = useRef(onIntersect);
  onIntersectRef.current = onIntersect;

  const observerRef = useRef<IntersectionObserver | null>(null);

  const ref = useCallback(
    (node: HTMLElement | null) => {
      observerRef.current?.disconnect();
      observerRef.current = null;

      if (!node || typeof IntersectionObserver === "undefined") {
        return;
      }

      observerRef.current = new IntersectionObserver(
        (entries) => {
          const firstEntry = entries[0];
          if (firstEntry && firstEntry.isIntersecting) {
            onIntersectRef.current();
          }
        },
        { root, rootMargin, threshold },
      );
      observerRef.current.observe(node);
    },
    [root, rootMargin, threshold],
  );

  useEffect(() => {
    return () => {
      observerRef.current?.disconnect();
      observerRef.current = null;
    };
  }, []);

  return ref;
}
