import type { Meta, StoryObj } from '@storybook/react';
import { ProfileStats } from './ProfileStats';

const meta = {
  title: 'Components/ProfileStats',
  component: ProfileStats,
  args: {
    contributor: {
      address: 'GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H',
      reputation: 1500,
      completedBounties: 7,
      reputationHistory: [
        { date: '2024-01-01', reputation: 100 },
        { date: '2024-06-01', reputation: 800 },
        { date: '2024-09-15', reputation: 650 },
        { date: '2024-12-01', reputation: 1500 },
      ],
    },
  },
} satisfies Meta<typeof ProfileStats>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Stats and reputation chart for an active contributor. */
export const Default: Story = {};

/** A contributor with no reputation history yet. */
export const NoHistory: Story = {
  args: {
    contributor: {
      address: 'GAHJJJKMOKYE4RVPZEWZTKH5FVI4PA3VL7GK2LJGVDFQ5JGZ2CZJEZHE',
      reputation: 0,
      completedBounties: 0,
      reputationHistory: [],
    },
  },
};
