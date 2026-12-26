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
  const visits = await Promise.all(
    widths.map(async (width) => {
      const first = await visit(browser, url, width, language);
      // Some pages load themselves once more, just when they are looked at.
      return /Execution context was destroyed|because of a navigation/.test(first.error ?? '') ? visit(browser, url, width, language) : first;
    }),
  );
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
    for (const [index, { box, ...problem }] of (await page.evaluate(findProblems)).entries()) {
      if (isAboutText(problem.kind) && !(await isPainted(page, index, box))) continue;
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
export const robotCheck = /^(just a moment|client challenge|attention required|access denied|are you a robot|checking your browser|security check|human verification|verify you are human)\b/i;

/** An error page or a check for robots says nothing about the layout of the real page. */
function refuseErrorPage(response: Response | null) {
  if (response && response.status() >= 400) throw new Error(`The server answered ${response.status()}.`);
}

export async function open(page: Page, url: string) {
  const response = await page.goto(url, { waitUntil: 'load', timeout: 30_000 });
  refuseErrorPage(response);
  await page.evaluate(async () => {
    // Phones zoom out when a page is too wide, which would make the pictures tiny.
    const viewport = document.querySelector<HTMLMetaElement>('meta[name=viewport]');
    if (viewport && !/minimum-scale/.test(viewport.content)) viewport.content += ',minimum-scale=1';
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

export const isAboutText = (kind: Kind) => /text|word/.test(kind);

/**
 * Whether the texts of a problem can be seen at all. There are too many ways to hide a text to know them all, so this
 * takes the colour out of it and looks whether the picture changes.
 */
export async function isPainted(page: Page, index: number, box: Box): Promise<boolean> {
  const clip = await page.evaluate((box) => {
    scrollTo({ left: 0, top: box.y - Math.max(0, (innerHeight - box.height) / 2), behavior: 'instant' });
    const x = Math.max(0, box.x - scrollX);
    const y = Math.max(0, box.y - scrollY);
    return { x, y, width: Math.min(innerWidth - x, box.width), height: Math.min(innerHeight - y, box.height) };
  }, box);
  if (clip.width < 1 || clip.height < 1) return false;
  const count = await page.evaluate((index) => (window as unknown as { layoutsnag: Element[][] }).layoutsnag[index]!.length, index);
  const take = () => page.screenshot({ clip, timeout: 10_000 });
  try {
    // A number that counts up or a video behind the text would look like a change of ink. Wait until the place is still.
    let shown = await take();
    let still = false;
    for (let i = 0; i < 4 && !still; i++) {
      await page.waitForTimeout(i ? 500 : 50);
      const next = await take();
      still = next.equals(shown);
      shown = next;
    }
    if (!still && count > 1) return false;
    const without: Buffer[] = [];
    for (let i = 0; i < count; i++) {
      try {
        await setInk(page, index, i, false);
        without.push(await take());
      } finally {
        await setInk(page, index, i, true);
      }
    }
    if (without.some((picture) => picture.equals(shown))) return false;
    return count < 2 || (await inksMeet(page, shown, without));
  } catch {
    return true; // Better a problem too many than one kept quiet.
  }
}

/** Takes the colour out of the text of an element, or gives it back. */
const setInk = (page: Page, index: number, i: number, ink: boolean) =>
  page.evaluate(
    ([index, i, ink]) => {
      const element = (window as unknown as { layoutsnag: Element[][] }).layoutsnag[index]![i]!;
      const home = element.getRootNode();
      const place = home instanceof ShadowRoot ? home : document;
      if (ink) {
        element.removeAttribute('data-layoutsnag-ink');
        place.querySelector('#layoutsnag-ink')?.remove();
        return;
      }
      const style = document.createElement('style');
      style.id = 'layoutsnag-ink';
      style.textContent =
        '[data-layoutsnag-ink], [data-layoutsnag-ink] * { transition: none !important; color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; text-decoration-color: transparent !important; background-clip: border-box !important }';
      (home instanceof ShadowRoot ? home : document.head).append(style);
      element.setAttribute('data-layoutsnag-ink', '');
    },
    [index, i, ink] as const,
  );

/** Whether the letters of two texts really meet. Their boxes also hold the empty space above and below the letters. */
async function inksMeet(page: Page, shown: Buffer, without: Buffer[]): Promise<boolean> {
  const lab = await page.context().newPage();
  try {
    return await lab.evaluate(async (pictures) => {
      const [shown, ...others] = await Promise.all(
        pictures.map(async (picture) => {
          const image = new Image();
          image.src = `data:image/png;base64,${picture}`;
          await image.decode();
          const canvas = document.createElement('canvas');
          canvas.width = image.width;
          canvas.height = image.height;
          const context = canvas.getContext('2d')!;
          context.drawImage(image, 0, 0);
          return context.getImageData(0, 0, image.width, image.height);
        }),
      );
      const { width, height, data } = shown!;
      const [a, b] = others.map((other) => {
        const box = { left: width, right: 0, top: height, bottom: 0 };
        for (let i = 0; i < data.length; i += 4) {
          const change = Math.abs(data[i]! - other.data[i]!) + Math.abs(data[i + 1]! - other.data[i + 1]!) + Math.abs(data[i + 2]! - other.data[i + 2]!);
          if (change < 60) continue;
          const x = (i / 4) % width;
          const y = Math.floor(i / 4 / width);
          box.left = Math.min(box.left, x);
          box.right = Math.max(box.right, x + 1);
          box.top = Math.min(box.top, y);
          box.bottom = Math.max(box.bottom, y + 1);
        }
        return box;
      });
      return Math.min(a!.right, b!.right) - Math.max(a!.left, b!.left) >= 3 && Math.min(a!.bottom, b!.bottom) - Math.max(a!.top, b!.top) >= 3;
    }, [shown, ...without].map((picture) => picture.toString('base64')));
  } finally {
    await lab.close();
  }
}

/** The problem with a frame around it, and enough of the page to recognise the place. */
async function photograph(page: Page, box: Box): Promise<Buffer | undefined> {
  const clip = await page.evaluate((box) => {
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
    // A page that isn't made for phones is zoomed out there, and what is on the screen can only be told from the whole page.
    return await page.screenshot({ clip, timeout: 10_000 }).catch(() =>
      page.screenshot({
        fullPage: true,
        clip: { x: Math.max(0, box.x - 80), y: Math.max(0, box.y - 60), width: Math.max(box.width + 160, 360), height: Math.min(box.height + 120, 480) },
        timeout: 10_000,
      }),
    );
  } catch {
    return undefined; // The finding is worth telling without a picture too.
  } finally {
    await page.evaluate(() => document.getElementById('layoutsnag-frame')?.remove());
  }
}
