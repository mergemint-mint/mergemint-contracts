/**
 * WalletConnect adapter.
 *
 * Pairing (QR modal + session) requires the WalletConnect SDK and a project ID.
 * Neither is wired into this build yet, so connect() fails with a visible error
 * instead of pretending to pair. Replace the bodies below once the SDK is added.
 */

export async function connectWalletConnect(): Promise<string> {
  throw new Error('WalletConnect is not configured in this build');
}

/** Returns the address of a previously paired session, or null if none exists. */
export async function restoreWalletConnect(): Promise<string | null> {
  return null;
}

/** Ends any active WalletConnect session. Safe to call when none exists. */
export async function disconnectWalletConnect(): Promise<void> {
  return;
}
