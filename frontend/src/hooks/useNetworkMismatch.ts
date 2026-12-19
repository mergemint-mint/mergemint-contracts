import { useCallback, useEffect, useState } from 'react';
import { canSwitchWalletNetwork, getWalletNetwork, switchWalletNetwork } from '../lib/wallet';
import { CONFIGURED_NETWORK, checkNetworkMismatch, NetworkMismatch } from '../lib/network';

const POLL_INTERVAL_MS = 5000;

const INITIAL: NetworkMismatch = {
  mismatched: false,
  walletNetwork: null,
  configuredNetwork: checkNetworkMismatch(null).configuredNetwork,
};

export interface NetworkMismatchState extends NetworkMismatch {
  /** True when the wallet exposes programmatic network switching. */
  canSwitchNetwork: boolean;
  /** Asks the wallet to switch to the configured network, then re-validates. Resolves false if unsupported or rejected. */
  switchNetwork: () => Promise<boolean>;
}

/**
 * Polls the connected wallet's network and compares it against the SDK's
 * configured NetworkConfig, so the UI can warn before a transaction is
 * attempted on the wrong network (testnet vs mainnet).
 */
export function useNetworkMismatch(address: string | null): NetworkMismatchState {
  const [state, setState] = useState<NetworkMismatch>(INITIAL);
  // Bumped after a successful switch to re-run the poll immediately.
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!address) {
      setState(INITIAL);
      return;
    }

    let cancelled = false;

    async function poll() {
      const walletNetwork = await getWalletNetwork();
      if (!cancelled) {
        setState(checkNetworkMismatch(walletNetwork));
      }
    }

    poll();
    const intervalId = window.setInterval(poll, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [address, revision]);

  const switchNetwork = useCallback(async () => {
    const switched = await switchWalletNetwork(CONFIGURED_NETWORK);
    if (switched) {
      setRevision((r) => r + 1);
    }
    return switched;
  }, []);

  return { ...state, canSwitchNetwork: canSwitchWalletNetwork(), switchNetwork };
}
