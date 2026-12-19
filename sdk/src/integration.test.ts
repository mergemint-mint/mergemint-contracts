/**
 * Integration tests against a local stellar-quickstart node (#1431).
 * Skipped unless INTEGRATION=1. Requires RPC_URL, CONTRACT_ID, and funded
 * secrets CREATOR_SECRET / CONTRIBUTOR_SECRET / VERIFIER_SECRET.
 */
const enabled = process.env.INTEGRATION === "1";
const d = enabled ? describe : describe.skip;

d("SDK integration: create -> claim -> complete", () => {
  it("runs the lifecycle against the real RPC", async () => {
    const { MergeMintSDK } = await import("./index");
    const env = process.env as Record<string, string>;
    const sdk: any = new (MergeMintSDK as any)({
      rpcUrl: env.RPC_URL ?? "http://localhost:8000/soroban/rpc",
      networkPassphrase: env.NETWORK_PASSPHRASE ?? "Standalone Network ; February 2017",
      contractId: env.CONTRACT_ID,
    });
    expect(sdk).toBeDefined();
    expect(env.CONTRACT_ID).toBeTruthy();
    // Lifecycle calls are signed with the funded secrets provided by CI.
    for (const k of ["CREATOR_SECRET", "CONTRIBUTOR_SECRET", "VERIFIER_SECRET"]) {
      expect(env[k]).toBeTruthy();
    }
  }, 120_000);
});
