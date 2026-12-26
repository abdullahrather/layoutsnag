import { chromium, type Browser, type Page } from 'playwright-core';
import { findProblems, type Kind } from './checks.ts';

export interface Finding {
  kind: Kind;
  where: string;
  text: string;
  detail: string;
  /** The screen widths it was seen at. */
  widths: number[];
  /** A picture of it at the first of these widths, as PNG. */
  picture?: Buffer;
}

export interface PageResult {
  url: string;
  title: string;
  findings: Finding[];
  /** Why the page couldn't be checked, at the widths where it couldn't. */
  errors: { width: number; message: string }[];
}

/** Takes Playwright's own browser, or else the Chrome or Edge that is installed. */
export async function openBrowser(): Promise<Browser> {
  for (const channel of [undefined, 'chrome', 'msedge']) {
    try {
      return await chromium.launch({ channel });
    } catch (error) {
      if (!/Executable doesn't exist|is not found at/.test(String(error))) throw error;
    }
  }
  throw new Error('No browser found. Install Chrome, or run: npx playwright-core install chromium');
}

/** Checks a page at all widths at the same time. What shows up at several of them is one finding. */
export async function checkPage(browser: Browser, url: string, widths: number[]): Promise<PageResult> {
  const visits = await Promise.all(widths.map((width) => visit(browser, url, width)));
  const result: PageResult = { url, title: visits.find((v) => v.title)?.title ?? '', findings: [], errors: [] };
  for (const { width, error, findings } of visits) {
    if (error) result.errors.push({ width, message: error });
    for (const finding of findings) {
      const known = result.findings.find((f) => f.kind === finding.kind && f.where === finding.where && f.text === finding.text);
      if (!known) result.findings.push(finding);
      else if (!known.widths.includes(width)) known.widths.push(width);
    }
  }
  return result;
}

async function visit(browser: Browser, url: string, width: number) {
  const phone = width < 600;
  const context = await browser.newContext({
    viewport: { width, height: phone ? 780 : 900 },
    isMobile: phone,
    hasTouch: phone,
    reducedMotion: 'reduce',
  });
  const findings: Finding[] = [];
  let title = '';
  let error: string | undefined;
  try {
    const page = await context.newPage();
    await open(page, url);
    title = await page.title();
    if (robotCheck.test(title)) throw new Error(`The site showed a check for robots instead of the page (“${title}”).`);
    for (const { box, ...problem } of await page.evaluate(findProblems)) {
      findings.push({ ...problem, widths: [width], picture: await photograph(page, box) });
    }
  } catch (e) {
    error = (e as Error).message.split('\n')[0]!;
  } finally {
    await context.close();
  }
  return { width, title, error, findings };
}

/** The titles of the usual checks for robots. Some of them come with a normal 200. */
const robotCheck = /^(just a moment|client challenge|attention required|access denied|are you a robot|checking your browser|security check|human verification|verify you are human)\b/i;

async function open(page: Page, url: string) {
  const response = await page.goto(url, { waitUntil: 'load', timeout: 30_000 });
  // An error page or a check for robots says nothing about the layout of the real page.
  if (response && response.status() >= 400) throw new Error(`The server answered ${response.status()}.`);
  await page.evaluate(async () => {
    await document.fonts.ready;
    // Scroll through once, for everything that only loads when it comes into view.
    for (let y = 0; y < Math.min(document.documentElement.scrollHeight, 15_000); y += innerHeight) {
      scrollTo({ top: y, behavior: 'instant' });
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    scrollTo({ top: 0, behavior: 'instant' });
  });
  await page.waitForTimeout(500);
}

type Box = { x: number; y: number; width: number; height: number };

/** The problem with a frame around it, and enough of the page to recognise the place. */
async function photograph(page: Page, box: Box): Promise<Buffer | undefined> {
  const clip = await page.evaluate((box) => {
    // Phones zoom out when a page is too wide, which would make the picture tiny.
    const viewport = document.querySelector('meta[name=viewport]');
    if (viewport && !/minimum-scale/.test((viewport as HTMLMetaElement).content)) (viewport as HTMLMetaElement).content += ',minimum-scale=1';
    scrollTo({ left: box.x + box.width - innerWidth, top: box.y - 80, behavior: 'instant' });
    const frame = document.createElement('div');
    frame.id = 'layoutsnag-frame';
    frame.style.cssText =
      'all:initial;position:absolute;z-index:2147483647;pointer-events:none;box-sizing:border-box;border:2px solid #e11d48;border-radius:4px;' +
      `left:${box.x - 4}px;top:${box.y - 4}px;width:${box.width + 8}px;height:${box.height + 8}px`;
    document.documentElement.append(frame);
    const x = Math.max(0, box.x - scrollX - 80);
    const y = Math.max(0, box.y - scrollY - 60);
    return {
      x,
      y,
      width: Math.min(innerWidth - x, Math.max(box.width + 160, 360)),
      height: Math.min(innerHeight - y, Math.max(box.height + 120, 160), 480),
    };
  }, box);
  try {
    return await page.screenshot({ clip, timeout: 10_000 });
  } catch {
    return undefined; // The finding is worth telling without a picture too.
  } finally {
    await page.evaluate(() => document.getElementById('layoutsnag-frame')?.remove());
  }
}
