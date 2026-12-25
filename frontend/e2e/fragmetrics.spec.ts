import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test } from "@playwright/test";

function computeRfc6238Totp(base32Secret: string): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const cleaned = base32Secret.replace(/=+$/, "").toUpperCase();
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of cleaned) {
    const idx = alphabet.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  const counter = Math.floor(Date.now() / 1000 / 30);
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac("sha1", Buffer.from(bytes)).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    (((hmac[offset] & 0x7f) << 24) |
      ((hmac[offset + 1] & 0xff) << 16) |
      ((hmac[offset + 2] & 0xff) << 8) |
      (hmac[offset + 3] & 0xff)) %
    1_000_000;
  return String(code).padStart(6, "0");
}

test.describe("FRAGMETRICS Landing Layout, Navigation Balance, Tab Title & Enhanced Settings E2E", () => {
  test("1. Browser Title 'FRAGMETRICS', Left Hero + Right Clove Cutout, Balanced Navigation & Reload Scroll-Top", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    await page.goto("/");
    await expect(page).toHaveTitle("Home · FRAGMETRICS");
    await expect(page.locator('link[rel="shortcut icon"]')).toHaveAttribute("href", "/favicon.ico?v=3");
    await expect(page.locator('link[rel="icon"][sizes="32x32"]')).toHaveAttribute("href", "/favicon-32x32.png?v=3");
    await expect(page.locator('link[rel="icon"][sizes="16x16"]')).toHaveAttribute("href", "/favicon-16x16.png?v=3");
    await expect(page.locator('link[rel="icon"][sizes="128x128"]')).toHaveAttribute("href", "/kuro-favicon.png?v=3");
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute("href", "/apple-touch-icon.png?v=3");
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/manifest.webmanifest?v=3");

    // Verify icon assets and manifest load cleanly with edge-to-edge rendered proportions
    const iconCheck = await page.evaluate(async () => {
      const mRes = await fetch("/manifest.webmanifest?v=3");
      const manifest = await mRes.json();
      const urls = ["/favicon.ico?v=3", "/favicon-32x32.png?v=3", "/kuro-favicon.png?v=3", "/icon-192.png?v=3", "/icon-512.png?v=3"];
      const statuses = await Promise.all(urls.map(async (u) => (await fetch(u)).status));
      return { manifestName: manifest.name, iconCount: manifest.icons?.length ?? 0, statuses };
    });
    expect(iconCheck.manifestName).toBe("FRAGMETRICS");
    expect(iconCheck.iconCount).toBe(3);
    expect(iconCheck.statuses).toEqual([200, 200, 200, 200, 200]);

    await expect(page.getByText("VALORANT // HOME")).toBeVisible();

    // Left hero group + right Clove transparent cutout cleanly balanced without overlap
    const heroCopy = page.locator(".landing-hero-copy");
    const cloveImg = page.locator('img[alt="Clove — VALORANT"]');
    const landingLogo = page.locator('header.landing-nav img[alt="FRAGMETRICS Kuro logo"]');
    await expect(landingLogo).toBeVisible();
    const logoStats = await landingLogo.evaluate((img: HTMLImageElement) => {
      const r = img.getBoundingClientRect();
      return {
        complete: img.complete,
        nw: img.naturalWidth,
        nh: img.naturalHeight,
        w: r.width,
        h: r.height,
      };
    });
    expect(logoStats.complete).toBe(true);
    expect(logoStats.nw).toBe(951);
    expect(logoStats.nh).toBe(625);
    expect(Math.abs(logoStats.w / logoStats.h - logoStats.nw / logoStats.nh)).toBeLessThan(0.05);
    await expect(heroCopy).toBeVisible();
    await expect(cloveImg).toBeVisible();

    const copyBox = await heroCopy.boundingBox();
    const cloveBox = await cloveImg.boundingBox();
    expect(copyBox).toBeTruthy();
    expect(cloveBox).toBeTruthy();
    expect(copyBox!.x).toBeLessThan(cloveBox!.x);
    expect(copyBox!.x + copyBox!.width).toBeLessThanOrEqual(cloveBox!.x + 12);

    const cloveMetrics = await cloveImg.evaluate((img: HTMLImageElement) => ({
      complete: img.complete,
      naturalWidth: img.naturalWidth,
      naturalHeight: img.naturalHeight,
    }));
    expect(cloveMetrics.complete).toBe(true);
    expect(cloveMetrics.naturalWidth).toBeGreaterThan(300);

    // Landing header and full page must NOT contain Log In / Guest or Launch Personal Analytics buttons
    const landingHeader = page.locator("header.landing-nav");
    await expect(landingHeader.getByText(/Log In \/ Guest/i)).toHaveCount(0);
    await expect(page.getByText(/LAUNCH PERSONAL ANALYTICS/i)).toHaveCount(0);
    for (const navText of ["Analytics", "Platform", "ETL Pipeline", "VCT Esports"]) {
      await expect(landingHeader.getByRole("link", { name: navText })).toBeVisible();
    }

    // Hero CTA row must have ONLY two side-by-side buttons: EXPLORE ANALYTICS + DISCOVER THE PLATFORM
    const ctaControls = page.locator(".landing-cta-row a, .landing-cta-row button");
    await expect(ctaControls).toHaveCount(2);
    const exploreBtn = page.getByRole("link", { name: /EXPLORE ANALYTICS/i });
    const discoverBtn = page.getByRole("button", { name: /DISCOVER THE PLATFORM/i });
    await expect(exploreBtn).toBeVisible();
    await expect(discoverBtn).toBeVisible();
    const bg = await exploreBtn.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(bg).toBe("rgb(209, 43, 55)");
    const exploreBoxDesktop = await exploreBtn.boundingBox();
    const discoverBoxDesktop = await discoverBtn.boundingBox();
    expect(exploreBoxDesktop).toBeTruthy();
    expect(discoverBoxDesktop).toBeTruthy();
    expect(exploreBoxDesktop!.x).toBeLessThan(discoverBoxDesktop!.x);
    expect(Math.abs(exploreBoxDesktop!.y - discoverBoxDesktop!.y)).toBeLessThan(4);

    // Tablet & Mobile responsive verification: never reappears, no horizontal overflow
    for (const vp of [
      { width: 768, height: 1024 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(vp);
      await expect(page.getByText(/LAUNCH PERSONAL ANALYTICS/i)).toHaveCount(0);
      await expect(ctaControls).toHaveCount(2);
      const overflowPx = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflowPx).toBeLessThanOrEqual(2);
    }
    await page.setViewportSize({ width: 1366, height: 820 });

    await page.waitForTimeout(250);
    await page.screenshot({ path: "../docs/screenshots/v6_landing.png" });

    // DISCOVER THE PLATFORM scrolls to Platform section (#what-is-fragmetrics)
    await discoverBtn.click();
    await page.waitForTimeout(350);
    const scrollAfterDiscover = await page.evaluate(() => window.scrollY);
    expect(scrollAfterDiscover).toBeGreaterThan(200);
    await page.evaluate(() => window.scrollTo(0, 0));

    // Direct unauthenticated access to protected routes is blocked & preserves intended URL
    await page.goto("/app/pipeline");
    await expect(page).toHaveURL(/\/login\?next=%2Fapp%2Fpipeline/);
    await page.goto("/app/regions");
    await expect(page).toHaveURL(/\/login\?next=%2Fapp%2Fregions/);
    await page.goto("/app/championships");
    await expect(page).toHaveURL(/\/login\?next=%2Fapp%2Fchampionships/);

    // Clicking Open VCT Regions & Championship History while unauthenticated routes to /login with next destination
    await page.goto("/");
    await page.getByRole("link", { name: /Open VCT Regions/i }).click();
    await expect(page).toHaveURL(/\/login\?next=%2Fapp%2Fregions/);

    await page.goto("/");
    await page.locator("#pro-showcase").getByRole("link", { name: /Championship History/i }).click();
    await expect(page).toHaveURL(/\/login\?next=%2Fapp%2Fchampionships/);
    await page.getByRole("button", { name: /CONTINUE AS GUEST/i }).click();
    await expect(page).toHaveURL(/\/app\/championships/);
    await expect(page.getByTestId("header-context-label")).toHaveText("VALORANT // CHAMPIONSHIP HISTORY");

    // Verify EXPLORE ANALYTICS preserves /app/personal-analytics destination cleanly (clear guest cookie first)
    await page.context().clearCookies();
    await page.goto("/");
    await page.getByRole("link", { name: /EXPLORE ANALYTICS/i }).click();
    await expect(page).toHaveURL(/\/login\?next=%2Fapp%2Fpersonal-analytics/);
    await expect(page).toHaveTitle("Sign In · FRAGMETRICS");
    await expect(page.getByText(/Email accounts use PBKDF2 password hashing/i)).toHaveCount(0);
    await page.getByRole("button", { name: /Forgot password\?/i }).click();
    await expect(page.getByText(/RESET PASSWORD VIA EMAIL CODE/i)).toBeVisible();
    await page.getByRole("button", { name: /Back to Sign In/i }).click();

    await page.getByRole("button", { name: /CONTINUE AS GUEST/i }).click();
    await expect(page).toHaveURL(/\/app\/personal-analytics/);
    const legacyStoredToken = await page.evaluate(() => localStorage.getItem("fragmetrics_auth_token"));
    expect(legacyStoredToken).toBeNull();
    const guestCookies = await page.context().cookies();
    const guestSessionCookie = guestCookies.find((c) => c.name === "fm_session");
    expect(guestSessionCookie?.httpOnly).toBe(true);

    const routes: Array<{ nav: string; url: RegExp; header: string; title: string }> = [
      { nav: "Personal Analytics", url: /\/app\/personal-analytics/, header: "VALORANT // PERSONAL ANALYTICS", title: "Personal Analytics · FRAGMETRICS" },
      { nav: "Data Engineering Pipeline", url: /\/app\/pipeline/, header: "VALORANT // DATA PIPELINE", title: "Data Engineering Pipeline · FRAGMETRICS" },
      { nav: "Performance Intelligence", url: /\/app\/intelligence/, header: "VALORANT // PERFORMANCE INTELLIGENCE", title: "Performance Intelligence · FRAGMETRICS" },
      { nav: "VCT Regions", url: /\/app\/regions/, header: "VALORANT // VCT REGIONS", title: "VCT Regions · FRAGMETRICS" },
      { nav: "Championship History", url: /\/app\/championships/, header: "VALORANT // CHAMPIONSHIP HISTORY", title: "Championship History · FRAGMETRICS" },
      { nav: "Settings", url: /\/app\/settings/, header: "VALORANT // SETTINGS", title: "Settings · FRAGMETRICS" },
    ];

    for (const item of routes) {
      await page.getByRole("link", { name: item.nav }).click();
      await expect(page).toHaveURL(item.url);
      await expect(page).toHaveTitle(item.title);
      await expect(page.getByTestId("header-context-label")).toHaveText(item.header);
      await expect(page.locator('a[title="Ruthu\'s cat Kuro!!"]')).toBeVisible();

      const navMetrics = await page
        .locator('nav[aria-label="Primary application navigation"]')
        .evaluate((nav) => {
          const links = Array.from(nav.querySelectorAll("a"));
          const gaps = links.slice(1).map((el, i) => {
            const prev = links[i].getBoundingClientRect();
            const cur = el.getBoundingClientRect();
            return cur.left - prev.right;
          });
          return {
            scrollWidth: nav.scrollWidth,
            clientWidth: nav.clientWidth,
            minGap: Math.min(...gaps),
          };
        });
      expect(navMetrics.scrollWidth).toBeLessThanOrEqual(navMetrics.clientWidth + 2);
      expect(navMetrics.minGap).toBeGreaterThanOrEqual(4);
    }

    // Scroll down on Championship History -> full reload MUST stay on Championship History AND return to top (scrollY === 0)
    await page.getByRole("link", { name: "Championship History" }).click();
    await expect(page).toHaveURL(/\/app\/championships/);
    await expect(page.locator("section.loud-hero")).toBeVisible();
    await expect(page.getByText("Championship Winner Ledger")).toBeVisible();
    await page.waitForTimeout(300);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(150);
    const scrolledY = await page.evaluate(() => window.scrollY || document.documentElement.scrollTop);
    expect(scrolledY).toBeGreaterThan(150);

    await page.reload();
    await expect(page).toHaveURL(/\/app\/championships/);
    await expect(page.locator("section.loud-hero")).toBeVisible();
    await page.waitForTimeout(200);
    const reloadedY = await page.evaluate(() => window.scrollY || document.documentElement.scrollTop);
    expect(reloadedY).toBeLessThanOrEqual(2);
    await expect(page).toHaveTitle("Championship History · FRAGMETRICS");
    const cookiesAfterReload = await page.context().cookies();
    expect(cookiesAfterReload.some((c) => c.name === "fm_session" && c.value === guestSessionCookie?.value)).toBe(true);

    // Same reload scroll-to-top behavior on Settings
    await page.getByRole("link", { name: "Settings" }).click();
    await expect(page).toHaveURL(/\/app\/settings/);
    await expect(page.getByText("5.5 // ABOUT & SUPPORT")).toBeVisible();
    await page.waitForTimeout(200);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => window.scrollY || document.documentElement.scrollTop)).toBeGreaterThan(150);
    await page.reload();
    await expect(page).toHaveURL(/\/app\/settings/);
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => window.scrollY || document.documentElement.scrollTop)).toBeLessThanOrEqual(2);
    await expect(page.getByText("CHANGE PASSWORD")).toHaveCount(0);

    expect(consoleErrors).toEqual([]);
  });

  test("2. Enhanced Settings (All 5 Sections), Dataset Deletion, Preferences Persistence, Docs & Mobile Collapsible Menu", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    await page.goto("/login");
    await page.getByRole("button", { name: /CONTINUE AS GUEST/i }).click();
    await expect(page).toHaveURL(/\/app\/personal-analytics/);

    // Upload CSV so Data Management in Settings lists & can delete a genuine dataset
    await page.locator('input[type="file"]').setInputFiles("e2e/fixtures/valorant_matches.csv");
    await expect(page.getByText(/DATASET INSPECTION \/\/ valorant_matches\.csv/i)).toBeVisible({ timeout: 15000 });
    await page.getByRole("button", { name: /Confirm Mappings & Run Analytics/i }).click();
    await expect(page.getByText("AVERAGE K/D", { exact: true })).toBeVisible({ timeout: 15000 });

    // Navigate to Settings
    await page.getByRole("link", { name: "Settings" }).click();
    await expect(page).toHaveURL(/\/app\/settings/);
    await expect(page).toHaveTitle("Settings · FRAGMETRICS");

    // Existing Appearance & Account Environment preserved cleanly
    await expect(page.getByRole("heading", { name: /Appearance & Account Environment/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Dark$/i })).toBeVisible();
    await expect(page.getByRole("link", { name: /Manage Sign In \/ Guest Session/i })).toBeVisible();

    // All 5 new Settings headings visible
    await expect(page.getByText("5.1 // ACCOUNT & SECURITY")).toBeVisible();
    await expect(page.getByText("5.2 // ANALYTICS PREFERENCES")).toBeVisible();
    await expect(page.getByText("5.3 // DATA MANAGEMENT")).toBeVisible();
    await expect(page.getByText("5.4 // NOTIFICATIONS")).toBeVisible();
    await expect(page.getByText("5.5 // ABOUT & SUPPORT")).toBeVisible();

    // Save Analytics Preferences & Export Format (persisted temporarily for guest)
    await page.locator("#default-dash-select").selectOption("/app/intelligence");
    await page.locator("#default-range-select").selectOption("30d");
    await page.getByRole("button", { name: /Save Dashboard Preferences/i }).click();
    await expect(page.getByRole("status")).toContainText(/Analytics preferences saved/i);

    await page.locator("#default-export-select").selectOption("pdf");
    await page.getByRole("button", { name: /Save Export Format/i }).click();
    await expect(page.getByRole("status")).toContainText(/Export format preference saved/i);

    // Clear Cached Data without deleting dataset or auth session
    await page.getByRole("button", { name: /Clear Cached Data/i }).click();
    await expect(page.getByRole("status")).toContainText(/Saved datasets and account preferences remain untouched/i);

    // Data Management shows uploaded valorant_matches.csv & deletes after confirmation
    await expect(page.getByText("valorant_matches.csv")).toBeVisible();
    await page.getByRole("button", { name: /Delete Dataset/i }).click();
    await page.getByRole("button", { name: /Confirm Delete/i }).click();
    await expect(page.getByRole("status")).toContainText(/Dataset permanently deleted/i);
    await expect(page.getByText("valorant_matches.csv")).toHaveCount(0);

    // Open in-app Documentation cleanly
    await page.getByRole("button", { name: /Open Documentation/i }).click();
    await expect(page.getByText("FRAGMETRICS PLATFORM DOCUMENTATION")).toBeVisible();

    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(250);
    await page.screenshot({ path: "../docs/screenshots/v6_settings.png", fullPage: true });

    // Mobile 390px: check Clove stacks cleanly below Landing copy & mobile nav drawer works
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await page.waitForTimeout(200);
    const landingMobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(landingMobileOverflow).toBeLessThanOrEqual(4);

    await page.goto("/app/settings");
    await page.waitForTimeout(200);
    await expect(page.getByRole("button", { name: /Open navigation menu/i })).toBeVisible();
    await page.getByRole("button", { name: /Open navigation menu/i }).click();
    await expect(page.locator('nav[aria-label="Mobile navigation"]')).toBeVisible();
    await page.waitForTimeout(150);
    await page.screenshot({ path: "../docs/screenshots/v6_mobile_nav.png" });
    const settingsMobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(settingsMobileOverflow).toBeLessThanOrEqual(4);

    // 320px narrow phone check on Settings, Personal Analytics & Login (no horizontal overflow)
    await page.setViewportSize({ width: 320, height: 640 });
    for (const p of ["/app/settings", "/app/personal-analytics", "/login"]) {
      await page.goto(p);
      await page.waitForTimeout(150);
      const narrowOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth
      );
      expect(narrowOverflow, `320px overflow on ${p}`).toBeLessThanOrEqual(4);
    }

    expect(consoleErrors).toEqual([]);
  });

  test("3. Full-Width 1680px Desktop Utilization & Balanced Grids Across All Six Pages", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    await page.setViewportSize({ width: 1680, height: 960 });
    await page.goto("/login");
    await page.getByRole("button", { name: /CONTINUE AS GUEST/i }).click();
    await expect(page).toHaveURL(/\/app\/personal-analytics/);

    // Upload CSV so analytics & pipeline & intelligence show live populated full-width boards
    await page.locator('input[type="file"]').setInputFiles("e2e/fixtures/valorant_matches.csv");
    await expect(page.getByText(/DATASET INSPECTION \/\/ valorant_matches\.csv/i)).toBeVisible({ timeout: 15000 });
    await page.getByRole("button", { name: /Confirm Mappings & Run Analytics/i }).click();
    await expect(page.getByText("AVERAGE K/D", { exact: true })).toBeVisible({ timeout: 15000 });

    const pagesToCheck: Array<{ nav: string; shot: string; extraCheck?: () => Promise<void> }> = [
      { nav: "Personal Analytics", shot: "../docs/screenshots/v7_personal_analytics.png" },
      { nav: "Data Engineering Pipeline", shot: "../docs/screenshots/v7_pipeline.png" },
      { nav: "Performance Intelligence", shot: "../docs/screenshots/v7_intelligence.png" },
      { nav: "VCT Regions", shot: "../docs/screenshots/v7_regions.png" },
      {
        nav: "Championship History",
        shot: "../docs/screenshots/v7_championships.png",
        extraCheck: async () => {
          const heroBox = await page.locator("section.loud-hero").boundingBox();
          const filterBox = await page.locator(".champ-filters").boundingBox();
          expect(heroBox?.width ?? 0).toBeGreaterThan(1550);
          expect(filterBox?.width ?? 0).toBeGreaterThan(1550);
        },
      },
      { nav: "Settings", shot: "../docs/screenshots/v7_settings.png" },
    ];

    for (const item of pagesToCheck) {
      await page.getByRole("link", { name: item.nav }).click();
      await page.waitForTimeout(250);
      if (item.extraCheck) await item.extraCheck();

      const pageBox = await page.locator("main.shell-main > .fm-page").boundingBox();
      expect(pageBox).toBeTruthy();
      // Every page fills >= 95% of 1680px viewport cleanly with zero right-side dead void or overflow
      expect(pageBox!.width).toBeGreaterThan(1580);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth
      );
      expect(overflow).toBeLessThanOrEqual(4);

      await page.screenshot({ path: item.shot });
    }

    await page.screenshot({ path: "../docs/screenshots/v8_championships_top.png" });
    await page.goto("/login");
    await expect(page.getByRole("button", { name: /CONTINUE AS GUEST/i })).toBeVisible();
    await page.screenshot({ path: "../docs/screenshots/v8_login.png" });

    expect(consoleErrors).toEqual([]);
  });

  test("4. Full-Width Graphs-First Dashboard, Integrated Agent Performance Analysis, Verified-Agent Registry Guard, Window Filters & Collapsible Outliers", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    await page.setViewportSize({ width: 1520, height: 920 });
    await page.goto("/login");
    await page.getByRole("button", { name: /CONTINUE AS GUEST/i }).click();
    await expect(page).toHaveURL(/\/app\/personal-analytics/);

    // Upload CSV containing tournament names in BOTH a tournament column & 1 corrupted agent cell + repeated match_id 542195 outliers
    await page.locator('input[type="file"]').setInputFiles("e2e/fixtures/valorant_large_outliers.csv");
    await expect(page.getByText(/DATASET INSPECTION \/\/ valorant_large_outliers\.csv/i)).toBeVisible({ timeout: 15000 });
    await page.getByRole("button", { name: /Confirm Mappings & Run Analytics/i }).click();
    await expect(page.getByText("AVERAGE K/D", { exact: true })).toBeVisible({ timeout: 15000 });

    // Confirm zero decorative progress bars and zero right-side Agent Telemetry sidebar / resize handle
    expect(await page.locator(".char-bar-track, .fm-progress-track").count()).toBe(0);
    await expect(page.getByTestId("agent-telemetry-panel")).toHaveCount(0);
    await expect(page.getByTestId("agent-telemetry-resizer")).toHaveCount(0);

    // Dashboard uses full available width (> 1300px on 1520px viewport)
    const dashboard = page.getByTestId("personal-analytics-dashboard");
    const dashBox = await dashboard.boundingBox();
    expect(dashBox).toBeTruthy();
    expect(dashBox!.width).toBeGreaterThan(1300);

    // Verify exact vertical order: Filters -> Graphs (each full-width stacked 1 per row) -> Summary Cards -> Agent Performance Analysis -> Remaining Analytics -> Match History
    const filtersBox = await page.getByTestId("analytics-filters-bar").boundingBox();
    const graphsBox = await page.getByTestId("personal-analytics-graphs").boundingBox();
    const summaryBox = await page.getByTestId("analytics-summary-cards").boundingBox();
    const agentSection = page.getByTestId("agent-performance-analysis");
    const agentBox = await agentSection.boundingBox();
    const remainingBox = await page.getByTestId("remaining-analytics-section").boundingBox();
    const matchBox = await page.getByTestId("match-history-section").boundingBox();

    expect(filtersBox!.y).toBeLessThan(graphsBox!.y);
    expect(graphsBox!.y).toBeLessThan(summaryBox!.y);
    expect(summaryBox!.y).toBeLessThan(agentBox!.y);
    expect(agentBox!.y).toBeLessThan(remainingBox!.y);
    expect(remainingBox!.y).toBeLessThan(matchBox!.y);

    // Every graph occupies its own full-width row (no side-by-side graphs)
    const chartRows = page.locator('[data-testid="fullwidth-chart-row"]');
    const chartCount = await chartRows.count();
    expect(chartCount).toBeGreaterThanOrEqual(3);
    for (let i = 0; i < chartCount; i++) {
      const box = await chartRows.nth(i).boundingBox();
      expect(box!.width).toBeGreaterThan(dashBox!.width * 0.92);
      if (i > 0) {
        const prev = await chartRows.nth(i - 1).boundingBox();
        expect(box!.y).toBeGreaterThan(prev!.y + prev!.height - 2);
      }
    }

    // Integrated Agent Performance Analysis shows verified agents & flags excluded tournament entry
    await expect(agentSection).toBeVisible();
    await expect(page.getByTestId("agent-telemetry-warning")).toContainText(/Excluded 1 non-agent entry/i);
    await expect(agentSection).not.toContainText("MOST PLAYED AGENTVCT Kickoff");

    // Chart window selector filters match trend counts dynamically
    await page.getByRole("button", { name: "Last 10", exact: true }).click();
    await expect(page.getByText(/TREND WINDOW \(10\/14 MATCHES\)/i)).toBeVisible();
    await page.getByRole("button", { name: "All Matches", exact: true }).click();
    await expect(page.getByText(/TREND WINDOW \(14\/14 MATCHES\)/i)).toBeVisible();

    // Match History table starts collapsed cleanly & expands on click with Search & Pagination
    const matchSection = page.locator("section.fm-collapsible-card", { hasText: "MATCH HISTORY" });
    await expect(matchSection.getByRole("button", { name: /VIEW ALL RECORDS/i })).toBeVisible();
    await matchSection.getByRole("button", { name: /VIEW ALL RECORDS/i }).click();
    await expect(matchSection.getByRole("button", { name: /COLLAPSE/i })).toBeVisible();
    await matchSection.getByRole("searchbox").fill("542195");
    await expect(matchSection.locator("tbody tr")).toHaveCount(2);

    await page.screenshot({ path: "../docs/screenshots/v9_personal_analytics.png" });

    // Responsive check on tablet (768px) and mobile (390px) -> zero horizontal overflow
    for (const vp of [
      { width: 768, height: 1024 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(vp);
      const overflowPx = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflowPx).toBeLessThanOrEqual(2);
    }
    await page.setViewportSize({ width: 1520, height: 920 });

    // Performance Intelligence: Statistical Outliers starts collapsed, groups match 542195 cleanly
    await page.getByRole("link", { name: "Performance Intelligence", exact: true }).click();
    await expect(page).toHaveURL(/\/app\/intelligence/);
    await expect(page.getByText("K/D STATISTICAL DISTRIBUTION CURVE")).toBeVisible({ timeout: 15000 });
    const outlierSection = page.getByTestId("statistical-outliers-section");
    await expect(outlierSection).toBeVisible();
    await expect(outlierSection.getByRole("button", { name: /VIEW ALL RECORDS/i })).toBeVisible();
    await outlierSection.getByRole("button", { name: /VIEW ALL RECORDS/i }).click();
    await expect(outlierSection.getByText(/Match 542195/i)).toBeVisible();
    await outlierSection.getByRole("button", { name: /All Records Table/i }).click();
    await expect(outlierSection.getByRole("searchbox")).toBeVisible();

    await page.screenshot({ path: "../docs/screenshots/v9_intelligence.png" });

    expect(consoleErrors).toEqual([]);
  });

  test("5. Full Auth Session Persistence, Password Toggles, 2FA Lifecycle & Explicit Settings Logout", async ({
    page,
    browser,
  }) => {
    const testEmail = `e2e_2fa_${Date.now()}@example.com`;
    const testPwd = "Valorant2FA!";
    const backendDir = path.resolve(process.cwd(), "../backend");

    // Seed verified test account directly in local backend AuthStore (bypasses real SMTP inbox dependency cleanly)
    execFileSync(
      "python",
      [
        "-c",
        `from app.core.auth_store import auth_store, hash_password, _now; from app.config import get_settings; cfg=get_settings(); h,s=hash_password("${testPwd}");\nwith auth_store._conn(cfg) as c:\n  c.execute("INSERT OR REPLACE INTO users (email,password_hash,password_salt,is_verified,created_at,verified_at,totp_enabled) VALUES (?,?,?,1,?,?,0)", ("${testEmail}",h,s,_now().isoformat(),_now().isoformat()))\n  c.commit()`,
      ],
      { cwd: backendDir }
    );

    try {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto("/");
      // Registered-user redirect test via Open VCT Regions -> /login?next=%2Fapp%2Fregions -> /app/regions
      await page.getByRole("link", { name: /Open VCT Regions/i }).click();
      await expect(page).toHaveURL(/\/login\?next=%2Fapp%2Fregions/);

      // Password visibility toggle on Create Account form (both password & confirm password)
      await page.getByRole("button", { name: /CREATE ACCOUNT/i }).click();
      const signupPwd = page.getByPlaceholder("Create a strong password");
      const signupConfirm = page.getByPlaceholder("Confirm password");
      await signupPwd.fill("TestPass123");
      await signupConfirm.fill("TestPass123");
      await expect(signupPwd).toHaveAttribute("type", "password");
      await expect(signupConfirm).toHaveAttribute("type", "password");
      await page.getByRole("button", { name: "Show password" }).first().click();
      await expect(signupPwd).toHaveAttribute("type", "text");
      await expect(signupConfirm).toHaveAttribute("type", "password");
      await page.getByRole("button", { name: "Show password" }).first().click();
      await expect(signupConfirm).toHaveAttribute("type", "text");
      expect(await signupPwd.inputValue()).toBe("TestPass123");
      await page.getByRole("button", { name: "Hide password" }).first().click();
      await expect(signupPwd).toHaveAttribute("type", "password");

      // Switch back to Sign In -> test visibility toggle & verify wrong credentials rejected
      await page.getByRole("button", { name: /SIGN IN/i }).first().click();
      await page.getByPlaceholder("player@domain.com").fill(testEmail);
      const loginPwdInput = page.getByPlaceholder("Enter your password");
      await loginPwdInput.fill("WrongPass99!");
      await page.getByRole("button", { name: "Show password" }).click();
      await expect(loginPwdInput).toHaveAttribute("type", "text");
      expect(await loginPwdInput.inputValue()).toBe("WrongPass99!");
      await page.getByRole("button", { name: "Hide password" }).click();
      await expect(loginPwdInput).toHaveAttribute("type", "password");
      await page.locator('button[type="submit"]').click();
      await expect(page.getByRole("alert")).toContainText(/Invalid email or password/i);

      // Sign in via real UI with valid credentials -> redirects to originally requested /app/regions & zero tokens in localStorage
      await loginPwdInput.fill(testPwd);
      await page.locator('button[type="submit"]').click();
      await expect(page).toHaveURL(/\/app\/regions/, { timeout: 15000 });
      await expect(page.getByTestId("header-context-label")).toHaveText("VALORANT // VCT REGIONS");
      expect(await page.evaluate(() => localStorage.getItem("fragmetrics_auth_token"))).toBeNull();

      // Browser refresh on VCT Regions preserves authenticated session
      await page.reload();
      await expect(page).toHaveURL(/\/app\/regions/, { timeout: 10000 });
      await expect(page.getByRole("link", { name: new RegExp(testEmail.split("@")[0], "i") })).toBeVisible();

      // Navigate across all major routes & reload -> remains authenticated seamlessly
      for (const routeLabel of ["Personal Analytics", "Data Engineering Pipeline", "Performance Intelligence", "Championship History", "Settings"]) {
        await page.getByRole("link", { name: routeLabel, exact: true }).click();
        await expect(page.getByRole("link", { name: new RegExp(testEmail.split("@")[0], "i") })).toBeVisible();
      }
      await page.reload();
      await expect(page).toHaveURL(/\/app\/settings/);
      await expect(page.getByTestId("twofa-status-label")).toHaveText("DISABLED", { timeout: 10000 });
      await expect(page.getByText(/ACTIVE SESSIONS \(1\)/i)).toBeVisible();
      await expect(page.getByTestId("active-sessions-error")).toHaveCount(0);

      // Reopen a fresh browser context using saved cookies (simulating browser restart) -> stays logged in
      const storage = await page.context().storageState();
      const reopenedContext = await browser.newContext({ storageState: storage });
      const reopenedPage = await reopenedContext.newPage();
      await reopenedPage.goto("http://127.0.0.1:5173/app/settings");
      await expect(reopenedPage.getByTestId("twofa-status-label")).toHaveText("DISABLED", { timeout: 10000 });
      await expect(reopenedPage.getByRole("link", { name: new RegExp(testEmail.split("@")[0], "i") })).toBeVisible();
      await reopenedContext.close();

      // Click Enable 2FA -> SETUP REQUIRED -> QR code & manual secret key displayed
      await page.getByRole("button", { name: /Enable 2FA/i }).click();
      await expect(page.getByTestId("twofa-status-label")).toHaveText("SETUP REQUIRED");
      await expect(page.getByTestId("totp-qr-image")).toBeVisible();
      const secretKey = ((await page.getByTestId("totp-secret-key").textContent()) ?? "").trim();
      expect(secretKey.length).toBeGreaterThanOrEqual(16);

      // Typing code shows PENDING VERIFICATION; wrong code shows VERIFICATION FAILED
      const totpInput = page.getByPlaceholder("6-digit authenticator code");
      await totpInput.fill("000000");
      await expect(page.getByTestId("twofa-status-label")).toHaveText("PENDING VERIFICATION");
      await page.getByRole("button", { name: /Verify & Enable 2FA/i }).click();
      await expect(page.getByTestId("twofa-status-label")).toHaveText("VERIFICATION FAILED");
      await expect(page.getByRole("alert").first()).toContainText(/Invalid 6-digit authenticator code/i);

      // Enter valid RFC 6238 code -> ENABLED + 8 recovery codes shown
      const validCode = computeRfc6238Totp(secretKey);
      await totpInput.fill(validCode);
      await page.getByRole("button", { name: /Verify & Enable 2FA/i }).click();
      await expect(page.getByTestId("twofa-status-label")).toHaveText("ENABLED", { timeout: 10000 });
      await expect(page.getByTestId("recovery-codes-panel")).toBeVisible();

      const recoveryCodeElements = page.locator('[data-testid="recovery-codes-panel"] code');
      expect(await recoveryCodeElements.count()).toBe(8);
      const firstRecovery = ((await recoveryCodeElements.first().textContent()) ?? "").trim();

      // Reload page -> still on Settings & 2FA status remains ENABLED cleanly
      await page.reload();
      await expect(page.getByTestId("twofa-status-label")).toHaveText("ENABLED", { timeout: 10000 });

      // Test password toggle inside Settings Disable 2FA form
      await page.getByRole("button", { name: /Disable 2FA/i }).click();
      const settingsPwd = page.getByPlaceholder("Account password");
      await settingsPwd.fill(testPwd);
      await expect(settingsPwd).toHaveAttribute("type", "password");
      await page.getByRole("button", { name: "Show password" }).click();
      await expect(settingsPwd).toHaveAttribute("type", "text");
      await page.getByRole("button", { name: /Cancel/i }).first().click();

      // Explicit Log Out from Settings -> redirects to landing "/" -> protected routes redirect to /login
      await page.getByTestId("settings-logout-btn").click();
      await expect(page).toHaveURL(/\/$/, { timeout: 10000 });
      await page.goto("/app/settings");
      await expect(page).toHaveURL(/\/login\?next=%2Fapp%2Fsettings/, { timeout: 10000 });
      await page.goto("/app/personal-analytics");
      await expect(page).toHaveURL(/\/login\?next=%2Fapp%2Fpersonal-analytics/, { timeout: 10000 });

      // Guest cannot access authenticated 2FA or active sessions endpoints
      const guestSetupStatus = await page.evaluate(async () => {
        const res = await fetch("/api/auth/2fa/setup", { method: "POST", credentials: "include" });
        return res.status;
      });
      expect(guestSetupStatus).toBe(401);

      // Sign back in with the same credentials -> 2FA required -> recovery code works once
      await page.goto("/login");
      await page.getByPlaceholder("player@domain.com").fill(testEmail);
      await page.getByPlaceholder("Enter your password").fill(testPwd);
      await page.locator('button[type="submit"]').click();
      await expect(page.getByText(/2FA VERIFICATION/i)).toBeVisible({ timeout: 10000 });

      await page.getByPlaceholder("123456 or XXXX-XXXX").fill(firstRecovery);
      await page.getByRole("button", { name: /VERIFY 2FA & SIGN IN/i }).click();
      await expect(page).toHaveURL(/\/app\/personal-analytics/, { timeout: 10000 });

      await page.getByRole("link", { name: "Settings", exact: true }).click();
      await expect(page.getByText(/Recovery codes remaining: 7/i)).toBeVisible({ timeout: 10000 });

      // Open a second tab in the same browser context -> restores active session & Active Sessions count cleanly
      const secondTab = await page.context().newPage();
      await secondTab.goto("/app/settings");
      await expect(secondTab.getByTestId("twofa-status-label")).toHaveText("ENABLED", { timeout: 10000 });
      await expect(secondTab.getByText(/ACTIVE SESSIONS \(1\)/i)).toBeVisible({ timeout: 10000 });

      // Revoking the current session inside Settings logs that user out & redirects to /login
      const currentRow = secondTab.locator("div", { hasText: "[CURRENT SESSION]" }).filter({ hasText: "Session " }).first();
      await currentRow.getByRole("button", { name: "Revoke", exact: true }).click();
      await currentRow.getByRole("button", { name: "Confirm Revoke", exact: true }).click();
      await expect(secondTab).toHaveURL(/\/login\?next=%2Fapp%2Fsettings/, { timeout: 10000 });
      await secondTab.close();
    } finally {
      execFileSync(
        "python",
        [
          "-c",
          `from app.core.auth_store import auth_store; from app.config import get_settings; cfg=get_settings();\nwith auth_store._conn(cfg) as c:\n  c.execute("DELETE FROM sessions WHERE email=?", ("${testEmail}",))\n  c.execute("DELETE FROM recovery_codes WHERE email=?", ("${testEmail}",))\n  c.execute("DELETE FROM two_factor_challenges WHERE email=?", ("${testEmail}",))\n  c.execute("DELETE FROM users WHERE email=?", ("${testEmail}",))\n  c.commit()`,
        ],
        { cwd: backendDir }
      );
    }
  });

  test("6. Interactive Demo Mode: Synthetic ETL Execution, Analytics, Match Inspector, Reload Isolation & Real CSV Transition", async ({
    page,
  }) => {
    await page.goto("/login");
    await page.getByRole("button", { name: /CONTINUE AS GUEST/i }).click();
    await expect(page).toHaveURL(/\/app\/personal-analytics/);

    // 1 & 2. Removed bottom demo prompt sentence must NOT be rendered, while ONE sparkle-free EXPLORE DEMO DATA button sits beside Browse CSV / XLSX
    await expect(page.getByText(/Don't have a dataset\? Explore with Demo Data\./i)).toHaveCount(0);
    await expect(page.getByRole("button", { name: /EXPLORE DEMO DATA/i })).toHaveCount(1);
    const demoBtn = page.getByTestId("explore-demo-btn");
    expect(await demoBtn.locator("svg").count()).toBe(0);
    await demoBtn.click();

    // 3, 4 & 5. Demo loads via backend ETL -> label visible without sparkle icon, Overview KPIs, Match History, Agent & Map Analytics populate
    const badge = page.getByTestId("demo-mode-badge");
    await expect(badge).toHaveText(/DEMO MODE — SYNTHETIC DATA/i, { timeout: 15000 });
    expect(await badge.locator("span svg").count()).toBe(0);
    expect(await badge.textContent()).not.toMatch(/[✨✧]/);
    await expect(page.getByText(/AVERAGE ACS/i)).toBeVisible();
    await expect(page.getByText("AVERAGE K/D", { exact: true })).toBeVisible();
    await expect(page.getByTestId("agent-performance-analysis")).toBeVisible();
    await expect(page.getByText(/AGENT ANALYTICS/i)).toBeVisible();
    await expect(page.getByText(/MAP ANALYTICS/i)).toBeVisible();

    // Inspect an individual agent in AGENT PERFORMANCE ANALYSIS
    const agentPanel = page.getByTestId("agent-performance-analysis");
    await agentPanel.getByRole("button", { name: /^Jett \(/i }).click();
    await expect(agentPanel).toContainText(/JETT — PERFORMANCE & ACS PROGRESSION ACROSS MATCHES/i);

    // Open Match History & click first match row -> individual Match Inspector opens
    const matchHistorySection = page.locator("section.fm-collapsible-card", { hasText: "MATCH HISTORY" });
    await matchHistorySection.getByRole("button", { name: /VIEW ALL RECORDS/i }).click();
    await matchHistorySection.locator("tbody tr").first().click();
    await expect(page.getByTestId("match-inspector-panel")).toBeVisible();
    await expect(page.getByTestId("match-inspector-panel")).toContainText("FM-DEMO-");

    // 7. Navigate to Data Engineering Pipeline -> all 9 ETL stages populated with Demo source
    await page.getByRole("link", { name: "Data Engineering Pipeline", exact: true }).click();
    await expect(page).toHaveURL(/\/app\/pipeline/);
    await expect(page.getByTestId("demo-mode-badge")).toBeVisible();
    await expect(page.getByText(/Demo Data \(Synthetic · Non-Persistent\)/i)).toBeVisible();
    for (const stage of ["UPLOAD", "EXTRACT", "PROFILE", "VALIDATE", "CLEAN", "TRANSFORM", "STANDARDISE", "LOAD", "ANALYSE"]) {
      await expect(page.getByRole("button", { name: new RegExp(`\\b${stage}\\b.*completed`, "i") })).toBeVisible();
    }

    // 6. Navigate to Performance Intelligence -> charts, Agent/Map stats, & Statistical Outliers render cleanly
    await page.getByRole("link", { name: "Performance Intelligence", exact: true }).click();
    await expect(page).toHaveURL(/\/app\/intelligence/);
    await expect(page.getByTestId("demo-mode-badge")).toBeVisible();
    await expect(page.getByTestId("statistical-outliers-section")).toBeVisible();

    // 10. Refreshing browser never converts demo data into a personal dataset
    await page.reload();
    await expect(page.getByTestId("demo-mode-badge")).toHaveCount(0);
    await page.getByRole("link", { name: "Personal Analytics", exact: true }).click();
    await expect(page.getByText(/SESSION DATASETS/i)).toHaveCount(0);

    // 8. Enter Demo Mode via upload-bar button then click EXIT DEMO MODE -> returns cleanly to empty upload state without bottom prompt
    await page.getByTestId("explore-demo-btn").click();
    await expect(page.getByTestId("demo-mode-badge")).toBeVisible({ timeout: 15000 });
    await page.getByTestId("exit-demo-mode-btn").click();
    await expect(page.getByTestId("demo-mode-badge")).toHaveCount(0);
    await expect(page.getByText(/Don't have a dataset\? Explore with Demo Data\./i)).toHaveCount(0);
    await expect(page.getByRole("button", { name: /EXPLORE DEMO DATA/i })).toHaveCount(1);

    // 9. Enter Demo Mode then upload real CSV -> transitions to real data without mixing FM-DEMO records
    await page.getByTestId("explore-demo-btn").click();
    await expect(page.getByTestId("demo-mode-badge")).toBeVisible({ timeout: 15000 });

    const realCsv = [
      "match_id,match_date,map,agent,match_result,kills,deaths,assists,damage_dealt,headshots,shots_hit,acs,match_duration",
      "REAL-101,2026-12-20,Ascent,Omen,Win,24,11,9,3210,12,48,295,38",
      "REAL-102,2026-12-21,Bind,Clove,Loss,16,15,6,2280,8,34,210,35",
    ].join("\n");
    const fileInput = page.locator('input[type="file"]');
    await fileInput.setInputFiles({
      name: "real_matches.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(realCsv, "utf-8"),
    });
    await expect(page.getByTestId("demo-mode-badge")).toHaveCount(0, { timeout: 10000 });
    await expect(page.getByText(/DATASET INSPECTION \/\/ real_matches\.csv/i)).toBeVisible();
    await page.getByRole("button", { name: /Confirm Mappings & Run Analytics/i }).click();
    await expect(page.getByText(/2 matches \(1W \/ 1L\)/i)).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("FM-DEMO-001")).toHaveCount(0);
  });
});
