import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '/app/applet/apex/node_modules/playwright-core/index.mjs';

const BASE_URL = 'http://127.0.0.1:3000/';
const OUT_DIR = path.resolve('apex-audit/phase-b/screenshots');
const RESULTS_FILE = path.resolve('apex-audit/phase-b/verification-results.json');
fs.mkdirSync(OUT_DIR, { recursive: true });

const EXEC_PATH = '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function setTheme(page, theme) {
  const isDark = await page.evaluate(() => document.documentElement.classList.contains('dark'));
  const wantDark = theme === 'dark';
  if (isDark === wantDark) return;
  const toggle = page.locator('[data-testid="theme-toggle"]');
  if (await toggle.count() && await toggle.isVisible()) {
    await toggle.click();
    await sleep(300);
  } else {
    // Mobile: persist theme in apexchart_terminal_workspace_v2 and reload so chart canvas switches too
    await page.evaluate((want) => {
      const key = 'apexchart_terminal_workspace_v2';
      let v = null;
      try { v = JSON.parse(localStorage.getItem(key) || 'null'); } catch {}
      if (!v || typeof v !== 'object') v = {};
      v.theme = want ? 'dark' : 'light';
      localStorage.setItem(key, JSON.stringify(v));
    }, wantDark);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForChartReady(page);
  }
}

async function waitForChartReady(page) {
  await page.waitForLoadState('domcontentloaded');
  await sleep(1600);
  // Wait until at least one canvas has width > 100
  for (let i = 0; i < 15; i++) {
    const ready = await page.evaluate(() => {
      const canvases = Array.from(document.querySelectorAll('canvas'));
      return canvases.some((c) => c.getBoundingClientRect().width > 120);
    });
    if (ready) break;
    await sleep(500);
  }
  await sleep(900);
}

async function measureLayout(page) {
  return page.evaluate(() => {
    const rect = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return null;
      return {
        x: Math.round(r.x),
        y: Math.round(r.y),
        w: Math.round(r.width),
        h: Math.round(r.height),
        right: Math.round(r.right),
        bottom: Math.round(r.bottom),
      };
    };
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const main = rect('main');
    const canvases = Array.from(document.querySelectorAll('main canvas')).map((c) => {
      const r = c.getBoundingClientRect();
      return {
        cssW: Math.round(r.width),
        cssH: Math.round(r.height),
        pxW: c.width,
        pxH: c.height,
        ratioX: r.width > 0 ? +(c.width / r.width).toFixed(2) : 0,
        ratioY: r.height > 0 ? +(c.height / r.height).toFixed(2) : 0,
      };
    }).filter((c) => c.cssW > 80 && c.cssH > 40);

    let savedView = null;
    try { savedView = JSON.parse(localStorage.getItem('apex.chartView.v1') || 'null'); } catch {}

    let tvLayout = null;
    try { tvLayout = JSON.parse(localStorage.getItem('apex.tvLayout.v1') || 'null'); } catch {}

    const buttonsUnder32 = Array.from(document.querySelectorAll('[data-testid="top-toolbar"] button, [data-testid="drawing-toolbar"] button'))
      .filter((b) => {
        const r = b.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && (r.width < 28 || r.height < 28);
      })
      .map((b) => {
        const r = b.getBoundingClientRect();
        return { label: b.getAttribute('aria-label') || b.textContent?.trim(), w: Math.round(r.width), h: Math.round(r.height) };
      });

    return {
      vw,
      vh,
      dpr: window.devicePixelRatio,
      isDark: document.documentElement.classList.contains('dark'),
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      scrollW: document.documentElement.scrollWidth,
      clientW: document.documentElement.clientWidth,
      topToolbar: rect('[data-testid="top-toolbar"]'),
      drawingToolbar: rect('[data-testid="drawing-toolbar"]'),
      dateRangeFooter: rect('[data-testid="date-range-footer"]'),
      rightRail: rect('[data-testid="right-rail"]'),
      rightPanel: rect('[data-testid="right-panel"]'),
      bottomDrawer: rect('[data-testid="bottom-drawer"]'),
      mobileActionBar: rect('[data-testid="mobile-action-bar"]'),
      mobileNavBar: rect('[data-testid="mobile-nav-bar"]'),
      main,
      plotWidthPct: main ? +((main.w / vw) * 100).toFixed(1) : 0,
      plotHeightPct: main ? +((main.h / vh) * 100).toFixed(1) : 0,
      canvases,
      savedView,
      tvLayout,
      buttonsUnder28: buttonsUnder32,
    };
  });
}

async function captureViewport(browser, cfg) {
  const ctx = await browser.newContext({
    viewport: { width: cfg.width, height: cfg.height },
    deviceScaleFactor: cfg.dpr || 1,
  });
  const page = await ctx.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => pageErrors.push(e.message));

  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForChartReady(page);

  // Measure dark first (default theme — check actual)
  const initialIsDark = await page.evaluate(() => document.documentElement.classList.contains('dark'));
  const firstTheme = initialIsDark ? 'dark' : 'light';
  const secondTheme = initialIsDark ? 'light' : 'dark';

  const m1 = await measureLayout(page);
  await page.screenshot({ path: path.join(OUT_DIR, `${cfg.name}-${firstTheme}.png`), fullPage: false });

  await setTheme(page, secondTheme);
  await sleep(500);
  const m2 = await measureLayout(page);
  await page.screenshot({ path: path.join(OUT_DIR, `${cfg.name}-${secondTheme}.png`), fullPage: false });

  // Return to dark for interactive checks if requested
  if (cfg.interactiveChecks) {
    await setTheme(page, 'dark');
    await sleep(400);
  }

  const out = {
    name: cfg.name,
    width: cfg.width,
    height: cfg.height,
    dpr: cfg.dpr || 1,
    [firstTheme]: m1,
    [secondTheme]: m2,
    consoleErrors: consoleErrors.slice(0, 10),
    pageErrors: pageErrors.slice(0, 10),
    interactive: {},
  };

  if (cfg.interactiveChecks === 'desktop1440') {
    // 1. Test Drawing toolbar flyout not clipped by overflow-y-auto
    const trendBtn = page.locator('[data-testid="drawing-toolbar"] button[aria-label*="Trend"]').first();
    if (await trendBtn.count()) {
      await trendBtn.click();
      await sleep(300);
      const flyoutRect = await page.evaluate(() => {
        const menus = Array.from(document.querySelectorAll('div')).filter((el) => {
          const s = getComputedStyle(el);
          return s.position === 'fixed' && el.getBoundingClientRect().left >= 40 && el.getBoundingClientRect().left <= 80 && el.getBoundingClientRect().width > 120;
        });
        if (!menus.length) return null;
        const r = menus[0].getBoundingClientRect();
        return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), bottom: Math.round(r.bottom), vw: window.innerWidth, vh: window.innerHeight };
      });
      out.interactive.drawingFlyout = flyoutRect;
      await page.keyboard.press('Escape');
      await sleep(200);
    }

    // 2. Test Bottom Drawer open + LeftRail non-overlap
    const expandBtn = page.locator('[data-testid="bottom-drawer"] button[aria-label="Expand Panel"]');
    if (await expandBtn.count()) {
      await expandBtn.click();
      await sleep(500);
      const bottomOpenM = await measureLayout(page);
      out.interactive.bottomOpen = {
        bottomDrawer: bottomOpenM.bottomDrawer,
        drawingToolbar: bottomOpenM.drawingToolbar,
        main: bottomOpenM.main,
        overlapsLeftRail: Boolean(
          bottomOpenM.bottomDrawer &&
          bottomOpenM.drawingToolbar &&
          bottomOpenM.bottomDrawer.x < bottomOpenM.drawingToolbar.right
        ),
        overlapsRightPanel: Boolean(
          bottomOpenM.bottomDrawer &&
          bottomOpenM.rightPanel &&
          bottomOpenM.bottomDrawer.right > bottomOpenM.rightPanel.x + 1
        ),
      };
      await page.screenshot({ path: path.join(OUT_DIR, 'desktop-1440-bottom-open-dark.png'), fullPage: false });
    }

    // 3. Test RightPanel drag-resize & BottomDrawer drag-resize
    const rpResizer = page.locator('[data-testid="right-panel"] [aria-label="Resize right panel"]');
    const beforeRP = await page.locator('[data-testid="right-panel"]').boundingBox();
    if (rpResizer.count && beforeRP) {
      const box = await rpResizer.boundingBox();
      if (box) {
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(box.x - 90, box.y + box.height / 2, { steps: 10 });
        await page.mouse.up();
        await sleep(400);
      }
    }
    const bpResizer = page.locator('[data-testid="bottom-drawer"] [aria-label="Resize bottom panel"]');
    const beforeBP = await page.locator('[data-testid="bottom-drawer"]').boundingBox();
    if (await bpResizer.count() && beforeBP) {
      const box = await bpResizer.boundingBox();
      if (box) {
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width / 2, box.y - 90, { steps: 10 });
        await page.mouse.up();
        await sleep(400);
      }
    }
    const resizedM = await measureLayout(page);
    out.interactive.resizeTest = {
      rightPanelBefore: beforeRP ? Math.round(beforeRP.width) : null,
      rightPanelAfter: resizedM.rightPanel ? resizedM.rightPanel.w : null,
      bottomDrawerBefore: beforeBP ? Math.round(beforeBP.height) : null,
      bottomDrawerAfter: resizedM.bottomDrawer ? resizedM.bottomDrawer.h : null,
      mainAfter: resizedM.main,
      persistedTvLayout: resizedM.tvLayout,
      canvasOverlapsRight: Boolean(resizedM.main && resizedM.rightPanel && resizedM.main.right > resizedM.rightPanel.x + 1),
      canvasOverlapsBottom: Boolean(resizedM.dateRangeFooter && resizedM.bottomDrawer && resizedM.dateRangeFooter.bottom > resizedM.bottomDrawer.y + 1),
    };
    await page.screenshot({ path: path.join(OUT_DIR, 'desktop-1440-resized-dark.png'), fullPage: false });

    // Collapse bottom drawer for clean zoom & multi-chart checks
    const collapseBtn = page.locator('[data-testid="bottom-drawer"] button[aria-label="Collapse Panel"]');
    if (await collapseBtn.count()) {
      await collapseBtn.click();
      await sleep(400);
    }

    // 4. Test manual wheel zoom persists across reload
    const mainBox = await page.locator('main').boundingBox();
    const viewBeforeZoom = await page.evaluate(() => JSON.parse(localStorage.getItem('apex.chartView.v1') || 'null'));
    if (mainBox) {
      await page.mouse.move(mainBox.x + mainBox.width * 0.5, mainBox.y + mainBox.height * 0.5);
      for (let i = 0; i < 6; i++) {
        await page.mouse.wheel(0, -180);
        await sleep(80);
      }
      await sleep(500);
    }
    const viewAfterZoom = await page.evaluate(() => JSON.parse(localStorage.getItem('apex.chartView.v1') || 'null'));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForChartReady(page);
    const viewAfterReload = await page.evaluate(() => JSON.parse(localStorage.getItem('apex.chartView.v1') || 'null'));
    out.interactive.zoomPersistence = {
      before: viewBeforeZoom,
      afterZoom: viewAfterZoom,
      afterReload: viewAfterReload,
      changedByZoom: JSON.stringify(viewBeforeZoom) !== JSON.stringify(viewAfterZoom),
      persistedAcrossReload: viewAfterZoom && viewAfterReload && JSON.stringify(viewAfterZoom) === JSON.stringify(viewAfterReload),
    };

    // 5. Test Reset View returns to responsive formula for 1x1 pane width
    const resetBtn = page.locator('[data-testid="date-range-footer"] button[aria-label="Reset chart view"]');
    const paneW1x1 = await page.evaluate(() => document.querySelector('main')?.clientWidth || 0);
    if (await resetBtn.count()) {
      await resetBtn.click();
      await sleep(500);
    }
    const viewAfterReset1x1 = await page.evaluate(() => JSON.parse(localStorage.getItem('apex.chartView.v1') || 'null'));
    out.interactive.resetView1x1 = { paneW1x1, viewAfterReset1x1 };

    // 6. Test 2x2 multi-chart layout & Reset View
    const layoutTrigger = page.locator('[data-testid="layout-menu-trigger"]');
    if (await layoutTrigger.count()) {
      await layoutTrigger.click();
      await sleep(300);
      const gridBtn = page.getByRole('button', { name: /2\s*[×x]\s*2|4\s*chart/i }).first();
      if (await gridBtn.count()) {
        await gridBtn.click();
        await sleep(1400);
        const multiInfo = await page.evaluate(() => {
          const panes = Array.from(document.querySelectorAll('main [data-pane-id], main > div > div'));
          const canvases = Array.from(document.querySelectorAll('main canvas')).filter((c) => c.getBoundingClientRect().width > 80 && c.getBoundingClientRect().height > 40);
          return {
            mainW: Math.round(document.querySelector('main')?.getBoundingClientRect().width || 0),
            mainH: Math.round(document.querySelector('main')?.getBoundingClientRect().height || 0),
            canvasCount: canvases.length,
            uniqueCanvasBoxes: Array.from(new Set(canvases.map((c) => {
              const r = c.getBoundingClientRect();
              return `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)}x${Math.round(r.height)}`;
            }))),
          };
        });
        if (await resetBtn.count()) {
          await resetBtn.click();
          await sleep(400);
        }
        const viewAfterReset2x2 = await page.evaluate(() => JSON.parse(localStorage.getItem('apex.chartView.v1') || 'null'));
        out.interactive.multiChart2x2 = { ...multiInfo, viewAfterReset2x2 };
        await page.screenshot({ path: path.join(OUT_DIR, 'desktop-1440-multichart-dark.png'), fullPage: false });
      }
    }
  }

  if (cfg.interactiveChecks === 'tablet768') {
    // Open RightPanel slide-over on tablet portrait and confirm main chart is NOT squeezed
    const beforeMain = await page.locator('main').boundingBox();
    const watchBtn = page.locator('[data-testid="right-rail"] button[aria-label="Watchlist"]').first();
    if (await watchBtn.count()) {
      await watchBtn.click();
      await sleep(450);
      const afterM = await measureLayout(page);
      out.interactive.tabletSlideOver = {
        mainWidthBefore: beforeMain ? Math.round(beforeMain.width) : null,
        mainWidthAfter: afterM.main ? afterM.main.w : null,
        rightPanel: afterM.rightPanel,
        chartNotSqueezed: beforeMain && afterM.main ? Math.abs(beforeMain.width - afterM.main.w) <= 2 : false,
      };
      await page.screenshot({ path: path.join(OUT_DIR, 'tablet-768-right-drawer-dark.png'), fullPage: false });
    }
  }

  await ctx.close();
  return out;
}

const main = async () => {
  const browser = await chromium.launch({
    executablePath: EXEC_PATH,
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });

  const viewports = [
    { name: 'desktop-1920', width: 1920, height: 1080, dpr: 1 },
    { name: 'desktop-1440', width: 1440, height: 900, dpr: 1, interactiveChecks: 'desktop1440' },
    { name: 'tablet-1024', width: 1024, height: 768, dpr: 1 },
    { name: 'tablet-768', width: 768, height: 1024, dpr: 1, interactiveChecks: 'tablet768' },
    { name: 'mobile-390', width: 390, height: 844, dpr: 2 },
    { name: 'mobile-430', width: 430, height: 932, dpr: 2 },
  ];

  const results = { generatedAt: new Date().toISOString(), viewports: {} };
  for (const vp of viewports) {
    console.log(`Capturing ${vp.name} (${vp.width}x${vp.height} @${vp.dpr}x)...`);
    results.viewports[vp.name] = await captureViewport(browser, vp);
  }

  await browser.close();
  fs.writeFileSync(RESULTS_FILE, JSON.stringify(results, null, 2));
  console.log(`Done. Saved ${RESULTS_FILE}`);
};

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
