import type { Meta, StoryObj } from '@storybook/react';
import { ProfileHistory } from './ProfileHistory';

const HISTORY = [
  { date: '2024-01-01', reputation: 100 },
  { date: '2024-06-01', reputation: 800 },
  { date: '2024-12-01', reputation: 1500 },
];

const meta = {
  title: 'Components/ProfileHistory',
  component: ProfileHistory,
  args: {
    history: HISTORY,
  },
} satisfies Meta<typeof ProfileHistory>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Full history with no further pages. */
export const Default: Story = {};

/** More pages available; shows the load-more control. */
export const WithMorePages: Story = {
  args: {
    nextCursor: 'cursor-page-2',
    onLoadMore: () => {},
  },
};

/** Next page is being fetched. */
export const LoadingMore: Story = {
  args: {
    nextCursor: 'cursor-page-2',
    onLoadMore: () => {},
    isLoadingMore: true,
  },
};

/** No reputation history yet. */
export const Empty: Story = {
  args: {
    history: [],
  },
};
