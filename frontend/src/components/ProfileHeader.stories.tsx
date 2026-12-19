import type { Meta, StoryObj } from '@storybook/react';
import { ProfileHeader } from './ProfileHeader';

const meta = {
  title: 'Components/ProfileHeader',
  component: ProfileHeader,
  args: {
    contributor: {
      address: 'GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H',
      reputation: 1250,
      completedBounties: 14,
      reputationHistory: [],
    },
    isOwn: false,
  },
} satisfies Meta<typeof ProfileHeader>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Another contributor's profile. */
export const Default: Story = {};

/** The connected wallet's own profile. */
export const OwnProfile: Story = {
  args: { isOwn: true },
};

/** Newcomer tier with a low score. */
export const Newcomer: Story = {
  args: {
    contributor: {
      address: 'GAHJJJKMOKYE4RVPZEWZTKH5FVI4PA3VL7GK2LJGVDFQ5JGZ2CZJEZHE',
      reputation: 12,
      completedBounties: 1,
      reputationHistory: [],
    },
  },
};
