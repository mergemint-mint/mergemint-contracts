import { MergeMintSDK, MergeMintSdkError, TESTNET, createNetworkConfig, watchBounty } from '../src';

/**
 * Recipe 14: Watch a bounty for state changes (SSE with polling fallback).
 */
const contractId = process.env.CONTRACT_ID || 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM';
const bountyId = process.argv[2] || '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const sdk = new MergeMintSDK(createNetworkConfig(TESTNET, contractId));

const unsubscribe = watchBounty(
  sdk,
  bountyId,
  (bounty, error) => {
    if (error) {
      const code = error instanceof MergeMintSdkError ? error.code : 'UNKNOWN';
      console.error(`Watch error [${code}]: ${error.message}`);
      return;
    }
    console.log(`Status: ${bounty?.status}`);
  },
  { pollIntervalMs: 5000, debounceMs: 500 }
);

setTimeout(unsubscribe, 60_000);
