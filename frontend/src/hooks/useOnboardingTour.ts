import { useCallback, useEffect, useState } from 'react';

export const ONBOARDING_SEEN_KEY = 'mm_onboarding_seen';

function readSeen(): boolean {
  try {
    return window.localStorage.getItem(ONBOARDING_SEEN_KEY) === 'true';
  } catch {
    // Storage can be unavailable (privacy mode, disabled cookies). Treat as unseen.
    return false;
  }
}

function writeSeen(): void {
  try {
    window.localStorage.setItem(ONBOARDING_SEEN_KEY, 'true');
  } catch {
    // Ignore: the tour will simply show again next visit.
  }
}

export interface UseOnboardingTourResult {
  isOpen: boolean;
  stepIndex: number;
  isLastStep: boolean;
  /** Advance to the next step; finishing the last step marks the tour as seen. */
  next: () => void;
  /** Close for this session only. The tour shows again on the next visit. */
  skip: () => void;
  /** Close and never show automatically again. */
  dontShowAgain: () => void;
}

/**
 * Manages step state for the onboarding tour.
 * Opens automatically on first visit, unless `mm_onboarding_seen` is set in localStorage.
 */
export interface UseOnboardingTourOptions {
  initialStep?: number;
  /** Open regardless of the seen flag (stories). */
  forceOpen?: boolean;
}

export function useOnboardingTour(
  stepCount: number,
  { initialStep = 0, forceOpen = false }: UseOnboardingTourOptions = {}
): UseOnboardingTourResult {
  const [isOpen, setIsOpen] = useState(forceOpen);
  const [stepIndex, setStepIndex] = useState(initialStep);

  // Read storage after mount so server/first render stays deterministic.
  useEffect(() => {
    if (!forceOpen && !readSeen()) setIsOpen(true);
  }, [forceOpen]);

  const isLastStep = stepIndex >= stepCount - 1;

  const dontShowAgain = useCallback(() => {
    writeSeen();
    setIsOpen(false);
  }, []);

  const skip = useCallback(() => {
    setIsOpen(false);
  }, []);

  const next = useCallback(() => {
    if (isLastStep) {
      writeSeen();
      setIsOpen(false);
    } else {
      setStepIndex((i) => Math.min(i + 1, stepCount - 1));
    }
  }, [isLastStep, stepCount]);

  return { isOpen, stepIndex, isLastStep, next, skip, dontShowAgain };
}
