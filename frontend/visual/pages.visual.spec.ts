import { expect, test } from "@playwright/test";

/**
 * Page-level visual regression (#1432). Baselines for BountyList,
 * BountyDetail, Leaderboard and the CreateBounty wizard. The diff budget is
 * configured per page below (0.5% max, enforced via maxDiffPixelRatio).
 *
 * Run against the Vite dev/preview server: set VISUAL_BASE_URL (default
 * http://localhost:3000). Refresh baselines with `npm run test:visual:update`.
 */
const BASE = process.env.VISUAL_BASE_URL ?? "http://localhost:3000";
const FIXED_NOW = new Date("2026-10-20T12:00:00Z");

const PAGES = [
  { name: "bounty-list", path: "/bounties", ratio: 0.005 },
  { name: "bounty-detail", path: "/bounties/1", ratio: 0.005 },
  { name: "leaderboard", path: "/leaderboard", ratio: 0.005 },
  { name: "create-bounty", path: "/bounties/new", ratio: 0.005 },
];

for (const p of PAGES) {
  test(`page ${p.name}`, async ({ page }) => {
    await page.clock.install({ time: FIXED_NOW });
    await page.goto(`${BASE}${p.path}`);
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot(`page-${p.name}.png`, {
      fullPage: true,
      maxDiffPixelRatio: p.ratio,
    });
  });
}
