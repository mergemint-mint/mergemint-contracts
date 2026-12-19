import type { Meta, StoryObj } from "@storybook/react";
import { OnboardingTour, ONBOARDING_STEPS } from "./OnboardingTour";

const meta = {
  title: "Components/OnboardingTour",
  component: OnboardingTour,
  args: {
    forceOpen: true,
    steps: ONBOARDING_STEPS,
  },
} satisfies Meta<typeof OnboardingTour>;

export default meta;
type Story = StoryObj<typeof meta>;

/** First-visit tour, starting at step 1 (connect wallet). Opens regardless of `mm_onboarding_seen`. */
export const Default: Story = {};

/** Step 2: browse bounties. */
export const BrowseBounties: Story = {
  args: { initialStep: 1 },
};

/** Step 3: claim a bounty. */
export const ClaimBounty: Story = {
  args: { initialStep: 2 },
};

/** Step 4 (last): submit work. "Next" shows as "Done" and closes the tour. */
export const SubmitWork: Story = {
  args: { initialStep: 3 },
};

/**
 * Skip and "Don't show again" both close the tour. Click either to verify.
 * Skip closes for this session only; "Don't show again" sets `mm_onboarding_seen`.
 */
export const SkipBehaviour: Story = {
  args: { initialStep: 0 },
};
