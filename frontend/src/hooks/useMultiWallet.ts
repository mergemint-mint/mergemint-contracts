import { useWallet, type WalletType } from '../lib/WalletContext';

export interface WalletOption {
  type: WalletType;
  label: string;
}

/** Wallets offered in the wallet-select UI, in display order. */
export const WALLET_OPTIONS: WalletOption[] = [
  { type: 'freighter', label: 'Freighter' },
  { type: 'walletconnect', label: 'WalletConnect' },
];

/**
 * Aggregates the Freighter and WalletConnect adapters behind one interface.
 * Persistence (`mm_wallet_type`) and disconnect-clears-both are owned by WalletProvider.
 */
export function useMultiWallet() {
  const { walletType, address, connecting, connectWith, disconnect } = useWallet();

  return {
    address,
    walletType,
    connecting,
    wallets: WALLET_OPTIONS,
    connectWith,
    disconnect,
  };
}
