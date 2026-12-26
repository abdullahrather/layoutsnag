import { chromium, firefox, webkit, type Browser, type BrowserContext, type Page, type Response } from 'playwright-core';
import { findProblems, type Kind, type Problem } from './checks.ts';
import { readColours } from './dark.ts';
import type { Session } from './login.ts';
import { findOpeners, onlyNew, rememberWhatIsShown, waitUntilStill } from './menus.ts';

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
  /** How many more it has that the settings leave out. */
  ignored: number;
  /** Why there was nothing to compare it with. */
  notCompared?: string;
  /** Why the page couldn't be checked, at the widths where it couldn't. */
  errors: { widths: number[]; message: string }[];
}

const browsers = { chromium, firefox, webkit };
export type BrowserName = keyof typeof browsers;
export const browserNames = Object.keys(browsers) as BrowserName[];

/**
 * Takes Playwright's own browser, or else, for Chromium, the Chrome or Edge that is installed. The text size is what a
 * visitor chose in the settings, in percent. Pages that set their sizes in pixels ignore it.
 */
export async function openBrowser(name: BrowserName = 'chromium', textSize = 100, headless = true): Promise<Browser> {
  const [size, fixedSize] = [Math.round(0.16 * textSize), Math.round(0.13 * textSize)];
  const larger = {
    chromium: { args: [`--blink-settings=defaultFontSize=${size},defaultFixedFontSize=${fixedSize}`] },
    firefox: { firefoxUserPrefs: Object.fromEntries(firefoxScripts.flatMap((script) => [[`font.size.variable.${script}`, size], [`font.size.monospace.${script}`, fixedSize]])) },
    webkit: {},
  };
  for (const channel of name === 'chromium' ? [undefined, 'chrome', 'msedge'] : [undefined]) {
    try {
      return await browsers[name].launch({ channel, headless, ...(textSize === 100 ? {} : larger[name]) });
    } catch (error) {
      if (!/Executable doesn't exist|is not found at/.test(String(error))) throw error;
    }
  }
  throw new Error(`No browser found. ${name === 'chromium' ? 'Install Chrome, or run' : 'Run'}: npx playwright-core install ${name}`);
}

/** Firefox keeps a text size for each of these. */
const firefoxScripts = ['x-western', 'x-unicode', 'x-cyrillic', 'el', 'he', 'ar', 'ja', 'ko', 'zh-CN', 'zh-TW', 'zh-HK', 'th', 'x-devanagari'];

/** The address of a page in another language: the one the page links to, or its own if it follows the browser's language. */
export async function findLanguage(browser: Browser, url: string, language: string, session?: Session): Promise<{ url: string; error?: string }> {
  const context = await browser.newContext({ locale: language, storageState: session });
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

export interface Options {
  language?: string;
  /** Also opens menus, dialogs and closed answers. */
  menus?: boolean;
  /** Of a visitor who is signed in. */
  session?: Session;
}

/** Checks a page at all widths at the same time. What shows up at several of them is one finding. */
export async function checkPage(browser: Browser, url: string, widths: number[], options: Options = {}): Promise<PageResult> {
  const visits = await Promise.all(
    widths.map(async (width) => {
      const first = await visit(browser, url, width, options);
      // Some pages load themselves once more, just when they are looked at.
      return loadedAgain.test(first.error ?? '') ? visit(browser, url, width, options) : first;
    }),
  );
  const result: PageResult = { url, language: options.language, title: visits.find((v) => v.title)?.title ?? '', findings: [], repeated: 0, ignored: 0, errors: [] };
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

const loadedAgain = /Execution context was destroyed|because of a navigation/;
const firstLine = (error: unknown) => (error as Error).message.split('\n')[0]!;

/**
 * Pages that are checked for the same kind of visitor share a context, and so everything they have loaded already. That
 * is what happens to a real visitor too, and whole sites take about half the time.
 */
const visitors = new WeakMap<Browser, Map<string, Promise<BrowserContext>>>();
function visitor(browser: Browser, width: number, options: Options): Promise<BrowserContext> {
  // A click can change what a site remembers, so whoever clicks gets a context for one page only.
  if (options.menus) return newVisitor(browser, width, options);
  const known = visitors.get(browser) ?? new Map<string, Promise<BrowserContext>>();
  visitors.set(browser, known);
  const key = `${width} ${options.language}`;
  const context = known.get(key) ?? newVisitor(browser, width, options);
  known.set(key, context);
  return context;
}

function newVisitor(browser: Browser, width: number, { language, session }: Options): Promise<BrowserContext> {
  const phone = width < 600;
  return browser.newContext({
    viewport: { width, height: phone ? 780 : 900 },
    // Playwright's Firefox has no phone mode. The width is what matters most.
    isMobile: browser.browserType().name() === 'firefox' ? undefined : phone,
    hasTouch: phone,
    reducedMotion: 'reduce',
    locale: language,
    storageState: session,
    serviceWorkers: 'block',
  });
}

async function visit(browser: Browser, url: string, width: number, options: Options) {
  const context = await visitor(browser, width, options);
  const page = await context.newPage();
  const findings: Finding[] = [];
  let title = '';
  let error: string | undefined;
  try {
    await open(page, url);
    title = await page.title();
    if (robotCheck.test(title)) throw new Error(`The site showed a check for robots instead of the page (“${title}”).`);
    for (const { index, box, ...problem } of await lookAt(page)) {
      findings.push({ ...problem, widths: [width], picture: await photograph(page, box), alsoOn: [] });
    }
    if (options.menus) findings.push(...(await findInMenus(page, url, width)));
    findings.push(...(await findLostInDark(page, url, width)));
  } catch (e) {
    error = firstLine(e);
  } finally {
    await (options.menus ? context : page).close();
  }
  return { width, title, error, findings };
}

/** Opens the menus, dialogs and closed answers of a page one after another, and looks at what comes up. */
export async function findInMenus(page: Page, url: string, width: number): Promise<Finding[]> {
  const findings: Finding[] = [];
  await page.evaluate(() => scrollTo({ top: 0, left: 0, behavior: 'instant' }));
  const openers = await page.evaluate(findOpeners);
  const address = page.url().split('#')[0];
  for (const [index, name] of openers.entries()) {
    const click = async () => {
      const opener = (await page.evaluateHandle((index) => (window as unknown as { layoutsnagOpeners: Element[] }).layoutsnagOpeners[index]!, index)).asElement();
      await opener?.evaluate((element) => {
        (window as unknown as { layoutsnagLate?: AbortController }).layoutsnagLate?.abort();
        element.removeAttribute('data-layoutsnag-clicked');
        element.addEventListener('click', () => element.setAttribute('data-layoutsnag-clicked', ''), { once: true, capture: true });
      });
      // Under a cookie banner, a visitor would have to close that first. A click by script gets through. On a slow
      // computer, a click can have arrived although it wasn't confirmed in time, and a second one would close the menu.
      await opener?.click({ timeout: 1500 }).catch(() =>
        opener.evaluate(async (element) => {
          await new Promise((resolve) => setTimeout(resolve, 200));
          if (element.hasAttribute('data-layoutsnag-clicked')) return;
          // The visitor's click may still be on its way. It would close again what this one opens.
          const late = ((window as unknown as { layoutsnagLate?: AbortController }).layoutsnagLate = new AbortController());
          const ignore = (event: Event) => {
            if (!event.isTrusted) return;
            event.preventDefault();
            event.stopImmediatePropagation();
          };
          for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) window.addEventListener(type, ignore, { capture: true, signal: late.signal });
          (element as HTMLElement).click();
        }),
      );
      await page.evaluate(waitUntilStill);
    };
    try {
      await page.evaluate(rememberWhatIsShown);
      await click();
      if (page.url().split('#')[0] !== address) break;
      const problems = await page.evaluate(findProblems);
      const isNew = await page.evaluate(onlyNew);
      for (const [i, { box, ...problem }] of problems.entries()) {
        if (!isNew[i] || (isAboutText(problem.kind) && !(await isPainted(page, i, box, true)))) continue;
        const finding = { ...problem, detail: `${problem.detail} Seen after a click on ${name ? `“${name}”` : 'a button without a name'}.`, widths: [width], alsoOn: [] };
        if (!findings.some((f) => sameProblem(f, finding))) findings.push({ ...finding, picture: await photograph(page, box, true) });
      }
      await page.keyboard.press('Escape');
      if (await page.evaluate((index) => (window as unknown as { layoutsnagOpeners: Element[] }).layoutsnagOpeners[index]!.matches('[aria-expanded=true], details[open] > summary'), index)) await click();
      await page.evaluate(() => scrollTo({ top: 0, left: 0, behavior: 'instant' }));
    } catch {
      break; // The click led to another page, or took this one apart.
    }
  }
  if (openers.length) await open(page, url);
  return findings;
}

/** Below this, a text can hardly be made out. */
const lost = 1.6;
/** What large text needs at least, by the usual rules for accessibility. */
const readable = 3;

/** Texts that can be read as usual, but not on a device that is set to dark. */
export async function findLostInDark(page: Page, url: string, width: number): Promise<Finding[]> {
  const readOnce = async () => {
    await page.evaluate(() => scrollTo({ top: 0, left: 0, behavior: 'instant' }));
    return (await page.evaluate(readColours)).map((text, index) => ({ ...text, index, key: `${text.where} ${text.text}` }));
  };
  // Some pages load themselves again when the setting changes.
  const read = () =>
    readOnce().catch(async (error) => {
      if (!loadedAgain.test(String(error))) throw error;
      await page.waitForLoadState('load');
      await page.waitForTimeout(300);
      return readOnce();
    });
  const usual = await read();
  const light = new Set(usual.filter((text) => text.contrast >= readable).map((text) => text.key));
  await page.emulateMedia({ colorScheme: 'dark' });
  // Most pages stay as they are. Those that change may do so slowly.
  await page.waitForTimeout(50);
  const colours = (texts: { key: string; contrast: number }[]) => texts.map((text) => `${text.key} ${text.contrast}`).join();
  if (colours(await read()) === colours(usual)) return [];
  await page.waitForTimeout(300);
  const places = new Set<string>();
  const suspects = (await read()).filter(({ key, where, contrast }) => contrast < lost && light.has(key) && !places.has(where) && places.add(where));
  if (!suspects.length) return [];

  // The styles don't tell everything, so the pictures decide, first as usual and then in the dark.
  await page.emulateMedia({ colorScheme: 'light' });
  await page.waitForTimeout(300);
  const asked = new Set(suspects.slice(0, 12).map((text) => text.key));
  const sure = new Set<string>();
  // The rest of a page that is lost in this many places is no news.
  for (const { key, index, box } of await read()) if (asked.delete(key) && ((await contrastSeen(page, index, box)) ?? 0) >= readable) sure.add(key);
  if (!sure.size) return [];
  // Some pages only look at the setting while they load. Left first, a page can't load itself again in between.
  await page.goto('about:blank');
  await page.emulateMedia({ colorScheme: 'dark' });
  await open(page, url);
  const findings: Finding[] = [];
  for (const { key, index, where, text, box } of await read()) {
    if (!sure.delete(key)) continue;
    const contrast = await contrastSeen(page, index, box);
    if (contrast === undefined || contrast >= lost) continue;
    findings.push({
      kind: 'lost-in-dark',
      where,
      text,
      detail: 'It has nearly the same colour as what is behind it.',
      widths: [width],
      picture: await photograph(page, box),
      alsoOn: [],
    });
  }
  return findings;
}

/** The contrast of a text with what is behind it, taken from pictures. */
async function contrastSeen(page: Page, index: number, box: Box): Promise<number | undefined> {
  const clip = await bringIntoView(page, box, false);
  if (clip.width < 1 || clip.height < 1) return undefined;
  const take = () => page.screenshot({ clip, timeout: 10_000 });
  try {
    const shown = await take();
    await setInk(page, index, 0, false);
    const without = await take();
    return (await inksIn(page, shown, [without]))[0]!.contrast;
  } catch {
    return undefined;
  } finally {
    await setInk(page, index, 0, true);
  }
}

/** The problems of a page as it is, without those that nobody can see. */
export async function lookAt(page: Page): Promise<(Problem & { index: number })[]> {
  const problems = (await page.evaluate(findProblems)).map((problem, index) => ({ ...problem, index }));
  const visible: typeof problems = [];
  for (const problem of problems) if (!isAboutText(problem.kind) || (await isPainted(page, problem.index, problem.box))) visible.push(problem);
  return visible;
}

/** The titles of the usual checks for robots. Some of them come with a normal 200. */
export const robotCheck = /^(just a moment|client challenge|attention required|access denied|are you a robot|checking your browser|security check|human verification|verify you are human)\b/i;

/** An error page or a check for robots says nothing about the layout of the real page. */
function refuseErrorPage(response: Response | null) {
  if (response && response.status() >= 400) throw new Error(`The server answered ${response.status()}.`);
}

export async function open(page: Page, url: string) {
  const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  refuseErrorPage(response);
  // One file that never arrives, often an advert, must not keep the whole page from being checked.
  await page.waitForLoadState('load', { timeout: 20_000 }).catch(() =>
    page.evaluate(() => {
      for (const image of document.images) if (!image.complete) image.setAttribute('data-layoutsnag-unfinished', image.src);
      stop();
    }),
  );
  // Phones and tablets show a page as wide as it asks for, or as on a computer if it doesn't say, and zoom out. Only the phone mode of Chromium and WebKit knows that.
  const size = page.viewportSize();
  const zooms = size && size.width < 1000 && (size.width >= 600 || page.context().browser()?.browserType().name() === 'firefox');
  const asked = zooms ? await page.evaluate(() => document.querySelector<HTMLMetaElement>('meta[name=viewport]')?.content ?? 'width=980') : '';
  const wanted = Number(/\bwidth\s*=\s*(\d+)/.exec(asked)?.[1]);
  if (size && wanted > size.width) await page.setViewportSize({ width: wanted, height: Math.round((wanted / size.width) * size.height) });
  await page.evaluate(async () => {
    // Phones zoom out when a page is too wide, which would make the pictures tiny.
    const viewport = document.querySelector<HTMLMetaElement>('meta[name=viewport]');
    if (viewport && !/minimum-scale/.test(viewport.content)) viewport.content += ',minimum-scale=1';
    // Safari's engine waits for ever for a font that never arrives.
    await Promise.race([document.fonts.ready, new Promise((resolve) => setTimeout(resolve, 3000))]);
    // Scroll through once, for everything that only loads when it comes into view.
    for (let y = 0; y < Math.min(document.documentElement.scrollHeight, 15_000); y += innerHeight) {
      scrollTo({ top: y, behavior: 'instant' });
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    // Without its pictures, a page can look broken that isn't.
    const isOnItsWay = (image: HTMLImageElement) => {
      const box = image.getBoundingClientRect();
      return !image.complete && image.checkVisibility() && box.left < innerWidth && box.right > 0 && box.top + scrollY < 15_000;
    };
    for (let i = 0; i < 50 && [...document.images].some(isOnItsWay); i++) await new Promise((resolve) => setTimeout(resolve, 100));
    scrollTo({ top: 0, behavior: 'instant' });
  });
  await page.waitForTimeout(500);
}

type Box = { x: number; y: number; width: number; height: number };

export const isAboutText = (kind: Kind) => /text|word/.test(kind);

/** Scrolls to a place on the page and says where on the screen it is then. An open menu may close then, so that can stay where it is. */
const bringIntoView = (page: Page, box: Box, stay: boolean) =>
  page.evaluate(([box, stay]) => {
    if (!stay || box.y < scrollY || box.y + box.height > scrollY + innerHeight) scrollTo({ left: 0, top: box.y - Math.max(0, (innerHeight - box.height) / 2), behavior: 'instant' });
    const x = Math.max(0, box.x - scrollX);
    const y = Math.max(0, box.y - scrollY);
    return { x, y, width: Math.min(innerWidth - x, box.width), height: Math.min(innerHeight - y, box.height) };
  }, [box, stay] as const);

/**
 * Whether the texts of a problem can be seen at all. There are too many ways to hide a text to know them all, so this
 * takes the colour out of it and looks whether the picture changes.
 */
export async function isPainted(page: Page, index: number, box: Box, stay = false): Promise<boolean> {
  const clip = await bringIntoView(page, box, stay);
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
    if (count < 2) return true;
    // The boxes of two texts also hold the empty space above and below the letters. The letters have to meet.
    const [a, b] = await inksIn(page, shown, without);
    return Math.min(a!.right, b!.right) - Math.max(a!.left, b!.left) >= 3 && Math.min(a!.bottom, b!.bottom) - Math.max(a!.top, b!.top) >= 3;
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

/** Where the letters of each text are and how well they stand out, from a picture with all of them and one without each. */
async function inksIn(page: Page, shown: Buffer, without: Buffer[]) {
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
      const brightness = (data: Uint8ClampedArray, i: number) => {
        const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! + 0.05;
      };
      return others.map((other) => {
        const box = { left: width, right: 0, top: height, bottom: 0, contrast: 1 };
        for (let i = 0; i < data.length; i += 4) {
          const change = Math.abs(data[i]! - other.data[i]!) + Math.abs(data[i + 1]! - other.data[i + 1]!) + Math.abs(data[i + 2]! - other.data[i + 2]!);
          if (!change) continue;
          const [a, b] = [brightness(data, i), brightness(other.data, i)];
          box.contrast = Math.max(box.contrast, a / b, b / a);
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
    }, [shown, ...without].map((picture) => picture.toString('base64')));
  } finally {
    await lab.close();
  }
}

/** The problem with a frame around it, and enough of the page to recognise the place. */
async function photograph(page: Page, box: Box, stay = false): Promise<Buffer | undefined> {
  const clip = await page.evaluate(([box, stay]) => {
    // In the middle of the screen, where fixed headers don't cover it.
    if (!stay || box.y < scrollY || box.y + box.height > scrollY + innerHeight) scrollTo({ left: box.x + box.width - innerWidth, top: box.y - Math.max(80, (innerHeight - box.height) / 2), behavior: 'instant' });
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
  }, [box, stay] as const);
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
