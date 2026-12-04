// Viewport_Check_Suite (Req 13): layout, target size, sticky Send, axe-core, and
// screenshots at every Target_Width, for Send (Place and Coordinates compose
// states), Listen, and About.
//
// Device emulation: playwright.config.ts uses devices['Pixel 7']. The phone widths
// (360, 390) keep that mobile emulation (isMobile, hasTouch, Pixel 7 user agent and
// pixel ratio) with the viewport and screen overridden. The wider widths (768, 1280)
// run as a desktop browser (isMobile and hasTouch off, pixel ratio 1, desktop Chrome
// user agent), so they check the layout a laptop or desktop user sees.
//
// Every check is a soft assertion, so one run reports every failure in a test; any
// failure still fails the test. No retries, no skipped widths, no lowered thresholds
// (Req 13.8). Each Target_Width has its own describe block, which also holds the
// Focus Not Obscured test (Req 13.9, Property 19) for both Send compose states.
import { resolve } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { devices, expect, test, type Page } from '@playwright/test';

const MIN_TARGET_PX = 48; // Req 12.3, 13.4
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']; // Req 13.6

/** Interactive_Element selector (glossary): buttons, links, form fields, summary, and interactive ARIA roles. */
const INTERACTIVE =
  'button, a, input, select, summary, [role="button"], [role="tab"], [role="option"], [role="combobox"], [role="radio"]';

interface Viewport {
  width: number;
  height: number;
  mobile: boolean;
}

const VIEWPORTS: readonly Viewport[] = [
  { width: 360, height: 740, mobile: true },
  { width: 390, height: 844, mobile: true },
  { width: 768, height: 1024, mobile: false },
  { width: 1280, height: 800, mobile: false },
];

type ViewName = 'send-place' | 'send-coords' | 'listen' | 'about';

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Target extends Box {
  /** Short description of the element for failure messages. */
  desc: string;
  /** True for the Send button itself. */
  isSend: boolean;
  /** True for elements inside the Send_Bar. */
  inSendBar: boolean;
}

/** Load the App and wait until it is ready offline, so the header and About status no longer change. */
async function openApp(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Telegraph Lifeline' })).toBeVisible();
  await expect(page.locator('.offline-badge')).toBeVisible({ timeout: 30_000 });
}

/** Send view, Compose state, Place mode with "Shelter A" committed (Req 13.2). */
async function openSendPlace(page: Page): Promise<void> {
  await openApp(page);
  await page.getByRole('button', { name: /Trapped/ }).click();
  await page.getByRole('radio', { name: 'Place' }).check();
  await page.locator('#place-search').fill('Shel');
  await page.getByRole('option', { name: 'Shelter A' }).click();
  await expect(page.locator('#place-search')).toHaveValue('Shelter A');
  await expect(page.locator('#send')).toBeEnabled();
}

/** Send view, Compose state, Coordinates mode with valid coordinates (Req 13.2). */
async function openSendCoords(page: Page): Promise<void> {
  await openApp(page);
  await page.getByRole('button', { name: /Trapped/ }).click();
  await page.getByRole('radio', { name: 'Coordinates' }).check();
  await page.locator('#lat').fill('12.3456');
  await page.locator('#lon').fill('-45.6789');
  await expect(page.locator('#coord-preview')).toContainText('12.35, -45.68');
  await expect(page.locator('#send')).toBeEnabled();
}

async function openTab(page: Page, name: 'Listen' | 'About'): Promise<void> {
  await openApp(page);
  await page.getByRole('tab', { name }).click();
  await expect(page.locator(name === 'Listen' ? '#view-listen' : '#view-about')).toBeVisible();
}

const OPEN: Readonly<Record<ViewName, (page: Page) => Promise<void>>> = {
  'send-place': openSendPlace,
  'send-coords': openSendCoords,
  listen: (page) => openTab(page, 'Listen'),
  about: (page) => openTab(page, 'About'),
};

/** Wait until every finite CSS transition and animation has finished, then two more frames. */
async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const finite = document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity);
    await Promise.all(finite.map((a) => a.finished.catch(() => undefined)));
    await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
  });
}

/** Scroll the page instantly (overriding scroll-behavior: smooth) and wait until it rests. */
async function scrollPage(page: Page, where: 'top' | 'bottom'): Promise<void> {
  await page.evaluate(async (to) => {
    const root = document.scrollingElement ?? document.documentElement;
    window.scrollTo({ top: to === 'top' ? 0 : root.scrollHeight, behavior: 'instant' });
    const frame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));
    let last = -1;
    while (window.scrollY !== last) {
      last = window.scrollY;
      await frame();
      await frame();
    }
  }, where);
  await settle(page);
}

/**
 * Every rendered Interactive_Element with its target box. A native radio is measured
 * by its associated label box, which is the visible target (Req 12.3, 13.4). Only
 * elements that are not rendered at all ([hidden], display: none on the element or an
 * ancestor, visibility: hidden) are left out; a rendered element of any size is kept.
 */
async function interactiveTargets(page: Page): Promise<Target[]> {
  return page.evaluate((selector) => {
    const describe = (el: Element): string => {
      const id = el.id ? `#${el.id}` : '';
      const cls = el.classList.length ? `.${[...el.classList].join('.')}` : '';
      const role = el.getAttribute('role');
      const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
      return `<${el.tagName.toLowerCase()}${id}${cls}${role ? ` role=${role}` : ''}> "${text}"`;
    };
    const out: Target[] = [];
    for (const el of document.querySelectorAll(selector)) {
      if (el instanceof HTMLInputElement && el.type === 'hidden') continue;
      const isRadio = el instanceof HTMLInputElement && el.type === 'radio';
      const target: Element | null = isRadio ? (el.labels?.[0] ?? null) : el;
      const desc = isRadio ? `radio "${(el as HTMLInputElement).value}" label ${target ? describe(target) : '(none)'}` : describe(el);
      const sendBar = el.closest('.send-bar') !== null;
      if (!target) {
        // A radio with no label has no measurable target, which is a failure.
        if (el.checkVisibility({ visibilityProperty: true })) out.push({ desc, x: 0, y: 0, width: 0, height: 0, isSend: false, inSendBar: sendBar });
        continue;
      }
      if (!target.checkVisibility({ visibilityProperty: true })) continue;
      const r = target.getBoundingClientRect();
      out.push({ desc, x: r.x, y: r.y, width: r.width, height: r.height, isSend: el.id === 'send', inSendBar: sendBar });
    }
    return out;
  }, INTERACTIVE);
}

async function boxOf(page: Page, selector: string): Promise<Box | null> {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  }, selector);
}

/** True when the two boxes share an area larger than zero (touching edges do not count). */
function overlaps(a: Box, b: Box): boolean {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0;
}

const fmt = (b: Box) => `x=${b.x.toFixed(1)} y=${b.y.toFixed(1)} w=${b.width.toFixed(1)} h=${b.height.toFixed(1)}`;

/** Req 13.5, 2.1: the Send button lies fully inside the viewport. */
async function expectSendInViewport(page: Page, vp: Viewport, where: 'top' | 'bottom'): Promise<void> {
  const send = await boxOf(page, '#send');
  expect.soft(send, `#send exists (scroll ${where})`).not.toBeNull();
  if (!send) return;
  const inner = await page.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }));
  const inside = send.x >= 0 && send.y >= 0 && send.x + send.width <= inner.w && send.y + send.height <= inner.h;
  expect
    .soft(inside, `#send ${fmt(send)} must lie inside the ${inner.w}×${inner.h} viewport at scroll ${where} (${vp.width}px)`)
    .toBe(true);
}

async function checkView(page: Page, vp: Viewport, view: ViewName): Promise<void> {
  await OPEN[view](page);
  await scrollPage(page, 'top');

  // Req 13.3: no horizontal scroll. innerWidth must also still be the emulated width,
  // so a mobile browser that zooms out to fit wide content cannot hide an overflow.
  const widths = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: window.innerWidth }));
  expect.soft(widths.inner, 'window.innerWidth equals the Target_Width').toBe(vp.width);
  expect.soft(widths.scroll, `documentElement.scrollWidth <= innerWidth (${widths.inner})`).toBeLessThanOrEqual(widths.inner);

  // Req 13.4, 12.3: every visible Interactive_Element is at least 48 × 48 CSS px.
  const targets = await interactiveTargets(page);
  expect.soft(targets.length, 'at least one visible interactive element').toBeGreaterThan(0);
  const small = targets.filter((t) => t.width < MIN_TARGET_PX || t.height < MIN_TARGET_PX);
  expect
    .soft(small.map((t) => `${t.desc}: ${t.width.toFixed(1)} × ${t.height.toFixed(1)}`), `targets under ${MIN_TARGET_PX} × ${MIN_TARGET_PX} px`)
    .toEqual([]);

  if (view === 'send-place' || view === 'send-coords') {
    // Req 13.5, 2.1: Send button inside the viewport at the top and the bottom of the page.
    await expectSendInViewport(page, vp, 'top');
    await scrollPage(page, 'bottom');
    await expectSendInViewport(page, vp, 'bottom');

    // Req 2.7: at the bottom, the Send button overlaps no other interactive element,
    // and the Send_Bar covers no interactive element outside it.
    const send = await boxOf(page, '#send');
    const bar = await boxOf(page, '.send-bar');
    const atBottom = await interactiveTargets(page);
    if (send) {
      const hit = atBottom.filter((t) => !t.isSend && overlaps(send, t));
      expect.soft(hit.map((t) => `${t.desc} ${fmt(t)}`), `elements overlapped by #send ${fmt(send)} at scroll bottom`).toEqual([]);
    }
    expect.soft(bar, '.send-bar exists').not.toBeNull();
    if (bar) {
      const covered = atBottom.filter((t) => !t.inSendBar && overlaps(bar, t));
      expect.soft(covered.map((t) => `${t.desc} ${fmt(t)}`), `elements covered by .send-bar ${fmt(bar)} at scroll bottom`).toEqual([]);
    }
    await scrollPage(page, 'top');
  }

  // Req 13.6: axe-core with the WCAG 2.0/2.1 A and AA tags, zero violations.
  await settle(page);
  const axe = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  const report = axe.violations
    .map(
      (v) =>
        `${v.id} (${v.impact ?? 'n/a'}): ${v.help}\n` +
        v.nodes.map((n) => `    ${n.target.join(' ')}${n.failureSummary ? `\n      ${n.failureSummary.replace(/\n/g, '\n      ')}` : ''}`).join('\n'),
    )
    .join('\n');
  expect.soft(report, `axe violations at ${vp.width}px on ${view}`).toBe('');

  // Req 13.7: full-page screenshot. Sticky bars make full-page captures look stitched.
  await settle(page);
  await page.screenshot({ path: resolve('test-results/ui', `${vp.width}-${view}.png`), fullPage: true, animations: 'disabled' });
}

const VIEWS: readonly ViewName[] = ['send-place', 'send-coords', 'listen', 'about'];

/** Upper bound on Tab presses per state. Reaching it fails the test (focus never left #view-send). */
const MAX_TABS = 200;

interface FocusProbe {
  desc: string;
  inSendView: boolean;
  /** Inside the Send_Bar or the Tab_Bar: the bars' own controls are not checked. */
  inBar: boolean;
  rect: Box;
  sendBar: Box | null;
  tabBar: Box | null;
  scrollY: number;
}

/**
 * Wait until window.scrollY is unchanged across two consecutive animation frames
 * (the focus scroll is smooth under prefers-reduced-motion: no-preference), then read
 * the focused element and both sticky bar rects in the same frame.
 */
async function probeFocus(page: Page): Promise<FocusProbe> {
  return page.evaluate(async () => {
    const frame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));
    let a = window.scrollY;
    await frame();
    let b = window.scrollY;
    await frame();
    let c = window.scrollY;
    while (a !== b || b !== c) {
      a = b;
      b = c;
      await frame();
      c = window.scrollY;
    }
    const box = (el: Element | null) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    };
    const el = document.activeElement ?? document.body;
    const id = el.id ? `#${el.id}` : '';
    const cls = el.classList.length ? `.${[...el.classList].join('.')}` : '';
    const role = el.getAttribute('role');
    const label = (el.getAttribute('aria-label') || (el instanceof HTMLInputElement ? el.value : '') || el.textContent || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 40);
    return {
      desc: `<${el.tagName.toLowerCase()}${id}${cls}${role ? ` role=${role}` : ''}> "${label}"`,
      inSendView: el.closest('#view-send') !== null,
      inBar: el.closest('.send-bar, [role="tablist"]') !== null,
      rect: box(el)!,
      sendBar: box(document.querySelector('.send-bar')),
      tabBar: box(document.querySelector('[role="tablist"]')),
      scrollY: window.scrollY,
    };
  });
}

/** Req 13.9, 2.8, Property 19: Tab through #view-send; no focused control is under a sticky bar. */
async function checkFocusNotObscured(page: Page, vp: Viewport, view: 'send-place' | 'send-coords'): Promise<void> {
  await OPEN[view](page);
  await scrollPage(page, 'top');
  const sendTab = page.getByRole('tab', { name: 'Send', selected: true });
  await sendTab.focus();
  await expect(sendTab).toBeFocused();

  let entered = false;
  let left = false;
  let checked = 0;
  for (let press = 1; press <= MAX_TABS; press++) {
    await page.keyboard.press('Tab');
    const p = await probeFocus(page);
    if (!p.inSendView) {
      expect.soft(entered, `first Tab from the Send tab landed on ${p.desc}, outside #view-send (${vp.width}px, ${view})`).toBe(true);
      left = true;
      break;
    }
    entered = true;
    if (p.inBar) continue;
    checked++;
    const where = `${view} at ${vp.width}px, Tab ${press}, scrollY ${p.scrollY}`;
    expect.soft(p.sendBar, `.send-bar exists (${where})`).not.toBeNull();
    expect.soft(p.tabBar, `[role="tablist"] exists (${where})`).not.toBeNull();
    if (p.sendBar) {
      expect
        .soft(overlaps(p.rect, p.sendBar), `focused ${p.desc} ${fmt(p.rect)} must not intersect .send-bar ${fmt(p.sendBar)} (${where})`)
        .toBe(false);
    }
    if (p.tabBar) {
      expect
        .soft(overlaps(p.rect, p.tabBar), `focused ${p.desc} ${fmt(p.rect)} must not intersect the Tab_Bar ${fmt(p.tabBar)} (${where})`)
        .toBe(false);
    }
  }
  expect(left, `focus must leave #view-send within ${MAX_TABS} Tab presses (${vp.width}px, ${view})`).toBe(true);
  expect(checked, `focusable elements outside the bars checked (${vp.width}px, ${view})`).toBeGreaterThan(0);
}

for (const vp of VIEWPORTS) {
  test.describe(`Target_Width ${vp.width}×${vp.height}`, () => {
    const viewport = { width: vp.width, height: vp.height };
    if (vp.mobile) {
      test.use({ viewport, screen: viewport, isMobile: true, hasTouch: true });
    } else {
      test.use({
        viewport,
        screen: viewport,
        isMobile: false,
        hasTouch: false,
        deviceScaleFactor: 1,
        userAgent: devices['Desktop Chrome'].userAgent,
      });
    }

    for (const view of VIEWS) {
      test(`${view}: no horizontal scroll, 48 px targets, sticky Send, axe, screenshot`, async ({ page }) => {
        await checkView(page, vp, view);
      });
    }

    // Focus Not Obscured (Req 13.9, 2.8, Property 19), in both Send compose states.
    for (const view of ['send-place', 'send-coords'] as const) {
      test(`${view}: a focused control is never under the Tab_Bar or the Send_Bar`, async ({ page }) => {
        await checkFocusNotObscured(page, vp, view);
      });
    }
  });
}
