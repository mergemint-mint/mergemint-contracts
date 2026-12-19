import { MergeMintSDK, MergeMintSdkError, TESTNET, createNetworkConfig } from '../src';

/**
 * Recipe 13: Arbitrator resolves a dispute in favour of the contributor.
 */
async function main() {
  const contractId = process.env.CONTRACT_ID || 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM';
  const caller = process.env.CALLER_ADDRESS || 'GD6W557C36X646QODPGFJVHDFGZ76A22CS5PB37X2G66Z3L56W557C36';
  const bountyId = process.argv[2] || '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  const sdk = new MergeMintSDK(createNetworkConfig(TESTNET, contractId));

  try {
    const txXdr = await sdk.resolveDispute(caller, bountyId, 'complete', caller);
    console.log(txXdr);
  } catch (err) {
    if (err instanceof MergeMintSdkError) {
      console.error(`Failed [${err.code}]: ${err.message}`);
    } else {
      throw err;
    }
  }
}

main().catch(console.error);
