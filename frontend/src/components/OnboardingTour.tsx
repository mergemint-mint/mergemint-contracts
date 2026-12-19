import React, { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useOnboardingTour } from '../hooks/useOnboardingTour';

export interface OnboardingStep {
  id: string;
  title: string;
  description: string;
  /** CSS selector for the element the popover is anchored to. Omit or leave unmatched to centre the card. */
  targetSelector?: string;
}

export const ONBOARDING_STEPS: OnboardingStep[] = [
  {
    id: 'connect-wallet',
    title: 'Connect your wallet',
    description: 'Connect a Stellar wallet so you can claim bounties and receive payment.',
    targetSelector: '[data-tour="connect-wallet"]',
  },
  {
    id: 'browse-bounties',
    title: 'Browse bounties',
    description: 'Open bounties are listed here. Pick one that matches your skills.',
    targetSelector: '[data-tour="browse-bounties"]',
  },
  {
    id: 'claim-bounty',
    title: 'Claim a bounty',
    description: 'Open a bounty and click "Claim" to reserve it while you work.',
    targetSelector: '[data-tour="claim-bounty"]',
  },
  {
    id: 'submit-work',
    title: 'Submit your work',
    description: 'When you are done, submit a link to your deliverable for review.',
    targetSelector: '[data-tour="submit-work"]',
  },
];

interface Position {
  top: number;
  left: number;
}

const POPOVER_WIDTH = 320;
const GAP = 12;

function computePosition(target: Element | null, popoverHeight: number): Position | null {
  if (!target) return null;
  const rect = target.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return null;

  const vw = window.innerWidth;
  const vh = window.innerHeight;

  // Prefer below the target; flip above if there is no room.
  let top = rect.bottom + GAP;
  if (top + popoverHeight > vh && rect.top - GAP - popoverHeight > 0) {
    top = rect.top - GAP - popoverHeight;
  }
  const left = Math.min(Math.max(rect.left, GAP), vw - POPOVER_WIDTH - GAP);
  return { top: Math.max(top, GAP), left };
}

export interface OnboardingTourProps {
  /** Override the step list (used by stories and tests). Defaults to ONBOARDING_STEPS. */
  steps?: OnboardingStep[];
  /** Start on a specific step instead of the first one. Mainly for stories. */
  initialStep?: number;
  /** Force-open the tour regardless of the seen flag. Mainly for stories. */
  forceOpen?: boolean;
}

/**
 * Step-by-step onboarding tour for new users.
 * Rendered in a portal as a non-blocking popover anchored to `data-tour` elements,
 * so the underlying UI stays clickable while the tour is open.
 */
export function OnboardingTour({
  steps = ONBOARDING_STEPS,
  initialStep = 0,
  forceOpen = false,
}: OnboardingTourProps) {
  const tour = useOnboardingTour(steps.length, { initialStep, forceOpen });
  const { isOpen, stepIndex, isLastStep, next, skip, dontShowAgain } = tour;
  const [position, setPosition] = useState<Position | null>(null);
  const [popoverEl, setPopoverEl] = useState<HTMLDivElement | null>(null);

  const step = steps[Math.min(stepIndex, steps.length - 1)];

  const updatePosition = useCallback(() => {
    if (!step?.targetSelector) {
      setPosition(null);
      return;
    }
    const target = document.querySelector(step.targetSelector);
    setPosition(computePosition(target, popoverEl?.offsetHeight ?? 160));
  }, [step, popoverEl]);

  // Re-anchor on step change, layout change, and scroll/resize.
  useLayoutEffect(() => {
    if (!isOpen) return;
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [isOpen, updatePosition]);

  // Keyboard: Escape skips for this session.
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') skip();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, skip]);

  if (!isOpen || !step) return null;

  const style: React.CSSProperties = position
    ? { position: 'fixed', top: position.top, left: position.left, width: POPOVER_WIDTH }
    : { position: 'fixed', left: '50%', bottom: 24, transform: 'translateX(-50%)', width: POPOVER_WIDTH };

  return createPortal(
    <div
      ref={setPopoverEl}
      role="dialog"
      aria-modal="false"
      aria-labelledby="onboarding-tour-title"
      aria-describedby="onboarding-tour-description"
      className="z-50 bg-white rounded-lg shadow-xl p-6 animate-slide-up"
      style={style}
    >
      <div className="flex items-start justify-between mb-4">
        <h3 id="onboarding-tour-title" className="text-lg font-bold text-gray-900">
          {step.title}
        </h3>
        <button
          type="button"
          onClick={skip}
          className="text-gray-500 hover:text-gray-700 ml-2"
          aria-label="Close tour"
        >
          ✕
        </button>
      </div>

      <p id="onboarding-tour-description" className="text-gray-600 mb-4">
        {step.description}
      </p>

      <div className="flex items-center justify-between mb-4">
        <span className="text-xs text-gray-500" aria-live="polite">
          Step {stepIndex + 1} of {steps.length}
        </span>
        <div className="flex gap-1" aria-hidden="true">
          {steps.map((s, i) => (
            <span
              key={s.id}
              className={`h-2 w-2 rounded-full ${i <= stepIndex ? 'bg-blue-600' : 'bg-gray-300'}`}
            />
          ))}
        </div>
      </div>

      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={dontShowAgain}
          className="px-3 py-1 text-sm text-gray-600 hover:text-gray-900 font-medium"
        >
          Don&apos;t show again
        </button>
        <button
          type="button"
          onClick={skip}
          className="px-3 py-1 text-sm text-gray-600 hover:text-gray-900 font-medium"
        >
          Skip
        </button>
        <button
          type="button"
          onClick={next}
          className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 text-sm font-medium"
        >
          {isLastStep ? 'Done' : 'Next'}
        </button>
      </div>

      <style>{`
        @keyframes slide-up {
          from {
            opacity: 0;
            transform: translateY(20px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }
        .animate-slide-up {
          animation: slide-up 0.3s ease-out;
        }
        @media (prefers-reduced-motion: reduce) {
          .animate-slide-up {
            animation: none;
            transform: none;
            opacity: 1;
          }
        }
      `}</style>
    </div>,
    document.body
  );
}
