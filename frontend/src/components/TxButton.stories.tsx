import type { Meta, StoryObj } from "@storybook/react";
import { fn } from "@storybook/test";
import { TxButton } from "./TxButton";

const meta = {
  title: "Components/TxButton",
  component: TxButton,
  args: {
    pending: false,
    pendingLabel: "Submitting…",
    children: "Claim bounty",
    onClick: fn(),
  },
} satisfies Meta<typeof TxButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Idle: Story = {};

/** Transaction in flight: button is disabled, aria-busy, and shows `pendingLabel`. */
export const Pending: Story = {
  args: { pending: true },
};

/** Accessible name: "Claim bounty". Attributes: `disabled`, `aria-busy="false"`. */
export const Disabled: Story = {
  args: { disabled: true },
};

/** Disabled and pending together: `aria-busy="true"` with the `pendingLabel` as accessible name. */
export const PendingAndDisabled: Story = {
  args: { pending: true, disabled: true },
  parameters: {
    docs: {
      description: {
        story: 'Accessible name: "Submitting…". Attributes: `disabled`, `aria-busy="true"`. Styled with opacity 0.6 and grayscale(30%).',
      },
    },
  },
};

export const CompleteAction: Story = {
  args: { children: "Complete bounty", pendingLabel: "Completing…" },
};
