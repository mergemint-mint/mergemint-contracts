import type { Browser } from "@playwright/test";
import { MockApi, MockWallet } from "./index";

/** Isolate wallet state while sharing the mock backend's bounty state. */
export async function createWalletPage(browser: Browser, address: string, api: MockApi) {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const wallet = new MockWallet(page, address);
    await api.install(page);
    await wallet.install();
    return { context, page, wallet };
  } catch (error) {
    await context.close();
    throw error;
  }
}
