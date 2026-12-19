import type { Meta, StoryObj } from "@storybook/react";
import { VerifierPanelView } from "./VerifierPanel";

const VERIFIERS = [
  "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7",
  "GBDQWU6Z3JTYJOMVHC7SZC4SJ7ZYHUVN3AYTV4PIJA5ZPMNVHU5YLRDA",
  "GCFXHS4GXL6BVUCXBWXGTITROWLVYXQKQLF4YH5O5JT3YZXCYPAFBJZB",
  "GDRXE2BQUC3AZNPVFSCEZ76NJ3WWL3QTUZ4MPF2KLRXKPXHUQKW4MHSB",
  "GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ",
];

const OUTSIDER = "GZZZNOTAVERIFIERADDRESSXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX";

const meta = {
  title: "Components/VerifierPanelView",
  component: VerifierPanelView,
  args: {
    verifiers: VERIFIERS,
    threshold: 3,
    approvals: [],
    connectedAddress: null,
    onApprove: () => {},
  },
} satisfies Meta<typeof VerifierPanelView>;

export default meta;
type Story = StoryObj<typeof meta>;

/** No approvals yet and no wallet connected: approve button disabled. */
export const NoApprovals: Story = {};

/** 1 of 3 approved; connected wallet is a verifier who has not approved, so approve is enabled. */
export const PartialApprovalsVerifierCanApprove: Story = {
  args: {
    approvals: [VERIFIERS[0]],
    connectedAddress: VERIFIERS[1],
  },
};

/** 2 of 3 approved; connected wallet already approved, so the button reads "Already Approved". */
export const ConnectedVerifierAlreadyApproved: Story = {
  args: {
    approvals: [VERIFIERS[0], VERIFIERS[2]],
    connectedAddress: VERIFIERS[2],
  },
};

/** Threshold met: progress bar is full and the button reads "Threshold Reached". */
export const ThresholdReached: Story = {
  args: {
    approvals: [VERIFIERS[0], VERIFIERS[1], VERIFIERS[2]],
    connectedAddress: VERIFIERS[3],
  },
};

/** Connected wallet is not in the verifier set: approve disabled with explanation. */
export const NonVerifierConnected: Story = {
  args: {
    approvals: [VERIFIERS[0]],
    connectedAddress: OUTSIDER,
  },
};

/** Approvals from addresses outside the verifier set do not count toward the threshold. */
export const OutsiderApprovalsIgnored: Story = {
  args: {
    approvals: [OUTSIDER],
    connectedAddress: VERIFIERS[0],
  },
};

/** Approval transaction in flight. */
export const Submitting: Story = {
  args: {
    approvals: [VERIFIERS[0]],
    connectedAddress: VERIFIERS[1],
    submitting: true,
  },
};

/** Approval failed; error shown above the button. */
export const SubmitError: Story = {
  args: {
    approvals: [VERIFIERS[0]],
    connectedAddress: VERIFIERS[1],
    submitError: "User rejected the transaction",
  },
};

/** Approvals still loading. */
export const Loading: Story = {
  args: { loading: true },
};

/** Approvals failed to load. */
export const LoadError: Story = {
  args: { error: "Network error" },
};
