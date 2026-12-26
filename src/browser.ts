import { chromium, type Browser, type Page, type Response } from 'playwright-core';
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
  /** The other pages that have the very same problem. */
  alsoOn: string[];
}

export interface PageResult {
  url: string;
  language?: string;
  title: string;
  findings: Finding[];
  /** How many more it has that an earlier page has too, and that are only told there. */
  repeated: number;
  /** Why there was nothing to compare it with. */
  notCompared?: string;
  /** Why the page couldn't be checked, at the widths where it couldn't. */
  errors: { widths: number[]; message: string }[];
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

/** The address of a page in another language: the one the page links to, or its own if it follows the browser's language. */
export async function findLanguage(browser: Browser, url: string, language: string): Promise<{ url: string; error?: string }> {
  const context = await browser.newContext({ locale: language });
  try {
    const page = await context.newPage();
    const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    refuseErrorPage(response);
    const { own, versions } = await page.evaluate(() => ({
      own: document.documentElement.lang,
      versions: [...document.querySelectorAll<HTMLLinkElement>('link[rel~=alternate][hreflang]')].map((link) => ({ language: link.hreflang, url: link.href })),
    }));
    const wanted = language.toLowerCase();
    const same = (other: string) => other.toLowerCase() === wanted;
    const similar = (other: string) => other.toLowerCase().split(/[-_]/)[0] === wanted.split('-')[0];
    // Only web addresses: a page must not be able to point the check at a file on this computer.
    const linked = versions.filter((v) => /^https?:/.test(v.url));
    const version = linked.find((v) => same(v.language)) ?? linked.find((v) => similar(v.language));
    if (version) return { url: version.url };
    if (similar(own)) return { url };
    return { url, error: `No version in “${language}” found: the page ${own ? `is in “${own}”` : "doesn't say which language it is in"} and links to no other.` };
  } catch (e) {
    return { url, error: firstLine(e) };
  } finally {
    await context.close();
  }
}

/** Checks a page at all widths at the same time. What shows up at several of them is one finding. */
export async function checkPage(browser: Browser, url: string, widths: number[], language?: string): Promise<PageResult> {
  const visits = await Promise.all(widths.map((width) => visit(browser, url, width, language)));
  const result: PageResult = { url, language, title: visits.find((v) => v.title)?.title ?? '', findings: [], repeated: 0, errors: [] };
  for (const { width, error, findings } of visits) {
    if (error) {
      const known = result.errors.find((e) => e.message === error);
      if (known) known.widths.push(width);
      else result.errors.push({ widths: [width], message: error });
    }
    for (const finding of findings) {
      const known = result.findings.find((f) => sameProblem(f, finding));
      if (!known) result.findings.push(finding);
      else if (!known.widths.includes(width)) known.widths.push(width);
    }
  }
  return result;
}

export const sameProblem = (a: Finding, b: Finding) => a.kind === b.kind && a.where === b.where && a.text === b.text;

const firstLine = (error: unknown) => (error as Error).message.split('\n')[0]!;

async function visit(browser: Browser, url: string, width: number, language?: string) {
  const phone = width < 600;
  const context = await browser.newContext({
    viewport: { width, height: phone ? 780 : 900 },
    isMobile: phone,
    hasTouch: phone,
    reducedMotion: 'reduce',
    locale: language,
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
      findings.push({ ...problem, widths: [width], picture: await photograph(page, box), alsoOn: [] });
    }
  } catch (e) {
    error = firstLine(e);
  } finally {
    await context.close();
  }
  return { width, title, error, findings };
}

/** The titles of the usual checks for robots. Some of them come with a normal 200. */
const robotCheck = /^(just a moment|client challenge|attention required|access denied|are you a robot|checking your browser|security check|human verification|verify you are human)\b/i;

/** An error page or a check for robots says nothing about the layout of the real page. */
function refuseErrorPage(response: Response | null) {
  if (response && response.status() >= 400) throw new Error(`The server answered ${response.status()}.`);
}

async function open(page: Page, url: string) {
  const response = await page.goto(url, { waitUntil: 'load', timeout: 30_000 });
  refuseErrorPage(response);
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
    // In the middle of the screen, where fixed headers don't cover it.
    scrollTo({ left: box.x + box.width - innerWidth, top: box.y - Math.max(80, (innerHeight - box.height) / 2), behavior: 'instant' });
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
