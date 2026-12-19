import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { isFreighterInstalled, requestAccess } from './wallet';
import {
  connectWalletConnect,
  disconnectWalletConnect,
  restoreWalletConnect,
} from './walletconnect';
import { mapErrorMessage } from '../utils/format';

/** Only the wallet *type* (never keys or secrets) is persisted. */
export const WALLET_TYPE_STORAGE_KEY = 'mm_wallet_type';

export type WalletType = 'freighter' | 'walletconnect';

interface WalletState {
  address: string | null;
  walletType: WalletType | null;
  connecting: boolean;
  restoring: boolean;
  error: string | null;
  connect: () => Promise<void>;
  connectWith: (walletType: WalletType) => Promise<void>;
  disconnect: () => void;
  clearError: () => void;
}

const WalletContext = createContext<WalletState | undefined>(undefined);

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [address, setAddress] = useState<string | null>(null);
  const [walletType, setWalletType] = useState<WalletType | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Attempt a silent session restore on mount. */
  useEffect(() => {
    const stored = localStorage.getItem(WALLET_TYPE_STORAGE_KEY) as WalletType | null;
    if (!stored) return;

    let cancelled = false;

    async function restore() {
      setRestoring(true);
      try {
        if (stored === 'freighter') {
          const installed = await isFreighterInstalled();
          if (!installed) {
            throw new Error('Freighter extension is not installed');
          }
          const publicKey = await requestAccess();
          if (!cancelled) {
            setAddress(publicKey);
            setWalletType('freighter');
          }
        } else if (stored === 'walletconnect') {
          const publicKey = await restoreWalletConnect();
          if (!publicKey) {
            throw new Error('No WalletConnect session to restore');
          }
          if (!cancelled) {
            setAddress(publicKey);
            setWalletType('walletconnect');
          }
        }
      } catch {
        // Fall back to disconnected state silently — do not surface restore
        // failures to the user; they can reconnect manually.
        if (!cancelled) {
          localStorage.removeItem(WALLET_TYPE_STORAGE_KEY);
          setAddress(null);
          setWalletType(null);
        }
      } finally {
        if (!cancelled) {
          setRestoring(false);
        }
      }
    }

    restore();

    return () => {
      cancelled = true;
    };
  }, []);

  const clearError = useCallback(() => setError(null), []);

  /** Explicit wallet choice. Never pass a DOM event here; use `connect` for the default. */
  const connectWith = useCallback(async (selected: WalletType) => {
    setError(null);
    setConnecting(true);
    try {
      let publicKey: string;
      if (selected === 'freighter') {
        const installed = await isFreighterInstalled();
        if (!installed) {
          throw new Error('Freighter extension is not installed');
        }
        publicKey = await requestAccess();
      } else {
        publicKey = await connectWalletConnect();
      }
      setAddress(publicKey);
      setWalletType(selected);
      localStorage.setItem(WALLET_TYPE_STORAGE_KEY, selected);
    } catch (err) {
      setError(mapErrorMessage(err instanceof Error ? err.message : String(err)));
    } finally {
      setConnecting(false);
    }
  }, []);

  const connect = useCallback(() => connectWith('freighter'), [connectWith]);

  /** Clears both Freighter (stateless, key-only) and WalletConnect (session) state. */
  const disconnect = useCallback(() => {
    disconnectWalletConnect().catch(() => {
      // Session teardown is best-effort; local state is cleared regardless.
    });
    setAddress(null);
    setWalletType(null);
    localStorage.removeItem(WALLET_TYPE_STORAGE_KEY);
  }, []);

  const value = useMemo(
    () => ({
      address,
      walletType,
      connecting,
      restoring,
      error,
      connect,
      connectWith,
      disconnect,
      clearError,
    }),
    [address, walletType, connecting, restoring, error, connect, connectWith, disconnect, clearError]
  );

  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

export function useWallet(): WalletState {
  const ctx = useContext(WalletContext);
  if (!ctx) {
    throw new Error('useWallet must be used within a WalletProvider');
  }
  return ctx;
}

/** Connected wallet address, or null when no wallet is connected or no WalletProvider is mounted. */
export function useOptionalWalletAddress(): string | null {
  return useContext(WalletContext)?.address ?? null;
}
