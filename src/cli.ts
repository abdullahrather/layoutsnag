#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs, styleText } from 'node:util';
import { browserNames, checkPage, findLanguage, openBrowser, sameProblem, type BrowserName, type Finding, type PageResult } from './browser.ts';
import { readSession, saveSession, signIn } from './login.ts';
import { atWidths, count, htmlReport, ignoredText, jsonReport, kindNames, notComparedText, repeatedText } from './report.ts';
import { isException, readSettings, settingsFile } from './settings.ts';
import { pagesOfSite, sameHost } from './sitemap.ts';

const help = `Finds broken layouts on any website.

  layoutsnag <address>...

  --site              Checks the pages in the site's sitemap, at or below the address
  --limit <number>    The most pages to take from a sitemap (default: 25)
  --languages <list>  Checks the pages in these languages, such as de,fr
  --compare <address> Leaves out the problems that the same page at this address has too
  --widths <list>     Screen widths in pixels (default: 360,768,1280)
  --login             Opens a window first, for you to sign in
  --session <file>    Takes a saved session, or saves the one of --login there
  --menus             Also opens menus, dialogs and closed answers
  --text-size <size>  The visitor's text size in percent, such as 200 (default: 100)
  --browser <name>    chromium, firefox or webkit, the engine of Safari (default: chromium)
  --out <folder>      Where the report goes (default: layoutsnag-report)
  --help              Shows this

The same can be set in layoutsnag.json, with problems to leave out.

Ends with 0 if nothing was found, 1 if something was, and 2 if a page couldn't be checked.
`;

class UsageError extends Error {}

/** "example.com" and "localhost:3000" are enough. */
function toUrl(address: string): string {
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(address);
  const full = /^[a-z]+:\/\//i.test(address) ? address : `${local ? 'http' : 'https'}://${address}`;
  if (!URL.canParse(full) || !/^(https?|file):/i.test(full)) throw new UsageError(`Not an address: ${address}`);
  return new URL(full).href;
}

function toWidths(list: string): number[] {
  const widths = list.split(',').map(Number);
  if (widths.some((w) => !Number.isInteger(w) || w < 200 || w > 4000)) throw new UsageError(`Not a list of widths between 200 and 4000: ${list}`);
  return [...new Set(widths)];
}

function toLanguages(list: string): string[] {
  try {
    return Intl.getCanonicalLocales(list.split(',').map((language) => language.trim()));
  } catch {
    throw new UsageError(`Not a list of languages such as de,fr: ${list}`);
  }
}

function toTextSize(text: string): number {
  const percent = Number(text);
  if (!Number.isInteger(percent) || percent < 50 || percent > 400) throw new UsageError(`Not a text size between 50 and 400 percent: ${text}`);
  return percent;
}

function toBrowser(name: string): BrowserName {
  const browser = browserNames.find((known) => known === name);
  if (!browser) throw new UsageError(`Not one of ${browserNames.join(', ')}: ${name}`);
  return browser;
}

function toLimit(text: string): number {
  const limit = Number(text);
  if (!Number.isInteger(limit) || limit < 1) throw new UsageError(`Not a number of pages: ${text}`);
  return limit;
}

/** The page with the same path at another address. */
function samePage(url: string, other: string): string {
  const { pathname, search } = new URL(url);
  return new URL(pathname + search, other).href;
}

/** The same problem, seen at every width it is seen at now. At one more width, it is new there. */
const coveredBy = (now: Finding, before: Finding) => sameProblem(now, before) && now.widths.every((w) => before.widths.includes(w));

/** Takes out what an earlier page has too, and notes it there. */
function joinWithEarlier(result: PageResult, earlier: PageResult[]) {
  const before = result.findings.length;
  result.findings = result.findings.filter((finding) => {
    const known = earlier.flatMap((r) => r.findings).find((f) => sameProblem(f, finding));
    known?.alsoOn.push(result.url);
    return !known;
  });
  result.repeated = before - result.findings.length;
}

function print(result: PageResult) {
  const language = result.language ? ` (${result.language})` : '';
  console.log(`\n${styleText('bold', result.url)}${language}${result.title ? styleText('dim', `  ${result.title}`) : ''}`);
  for (const { widths, message } of result.errors) console.log(styleText('red', `  Not checked at ${atWidths(widths)}: ${message}`));
  if (result.notCompared && result.findings.length) console.log(styleText('yellow', `  ${notComparedText(result.notCompared)}`));
  if (result.repeated) console.log(styleText('dim', `  ${repeatedText(result.repeated)}`));
  if (result.ignored) console.log(styleText('dim', `  ${ignoredText(result.ignored)}`));
  if (!result.findings.length && !result.errors.length && !result.repeated) console.log(styleText('green', '  Nothing found.'));
  for (const f of result.findings) {
    console.log(`  ${styleText('red', kindNames[f.kind])} ${styleText('dim', `at ${atWidths(f.widths)}`)}`);
    console.log(`    ${f.detail}${f.text ? ` ${styleText('italic', f.text)}` : ''}`);
    console.log(styleText('dim', `    ${f.where}`));
  }
}

const options = {
  site: { type: 'boolean' },
  limit: { type: 'string' },
  languages: { type: 'string' },
  compare: { type: 'string' },
  widths: { type: 'string' },
  login: { type: 'boolean' },
  session: { type: 'string' },
  menus: { type: 'boolean' },
  'text-size': { type: 'string' },
  browser: { type: 'string' },
  out: { type: 'string' },
  help: { type: 'boolean' },
} as const;
const defaults = { limit: '25', widths: '360,768,1280', 'text-size': '100', browser: 'chromium', out: 'layoutsnag-report' };

/** In Ubuntu on Windows, the browser is outside and only knows the files by their Windows address. */
function linkTo(file: string): string {
  if (process.env.WSL_DISTRO_NAME) {
    try {
      const path = execFileSync('wslpath', ['-w', file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      return pathToFileURL(path, { windows: true }).href;
    } catch {
      // Then the usual address has to do.
    }
  }
  return pathToFileURL(file).href;
}

async function main(): Promise<number> {
  let input;
  try {
    input = parseArgs({ allowPositionals: true, options });
  } catch (error) {
    throw new UsageError((error as Error).message);
  }
  if (input.values.help) {
    console.log(help);
    return 0;
  }
  const settings = await readSettings(options);
  // What the command says goes first, then the settings file.
  const values = { ...defaults, ...(settings.options as typeof input.values), ...input.values };
  const addresses = input.positionals.length ? input.positionals : settings.pages;
  if (!addresses.length) throw new UsageError('Which page? For example: layoutsnag example.com');
  let urls = [...new Set(addresses.map(toUrl))];
  const widths = toWidths(values.widths);
  const languages = values.languages === undefined ? [undefined] : toLanguages(values.languages);
  const textSize = toTextSize(values['text-size']);
  const browserName = toBrowser(values.browser);
  if (browserName === 'webkit' && textSize !== 100) throw new UsageError('The text size can only be set in chromium and firefox.');
  const limit = toLimit(values.limit);

  const compare = values.compare === undefined ? undefined : toUrl(values.compare);

  if (values.login && !process.stdin.isTTY) throw new UsageError('--login needs a terminal where you can press Enter. Elsewhere, use --session with a saved session.');
  const session = values.login ? await signIn(urls[0]!, browserName) : values.session === undefined ? undefined : await readSession(values.session);
  if (values.login && session && values.session !== undefined) await saveSession(values.session, session);

  if (values.site) {
    const pages: string[] = [];
    for (const url of urls) {
      const site = await pagesOfSite(url, limit, compare);
      if (!site.listed) throw new Error(`No sitemap with pages at or below ${url} found.`);
      console.log(`${url} lists ${count(site.listed, 'page')}${site.pages.length < site.listed ? `. Checking ${site.pages.length} of them, spread over the list; --limit takes more` : ''}.`);
      pages.push(...site.pages);
    }
    urls = [...new Set(pages)];
  }

  const jobs = urls.flatMap((url) => languages.map((language) => ({ url, language })));
  const browser = await openBrowser(browserName, textSize);
  const results: PageResult[] = [];
  const used = new Set<object>();
  try {
    const started = new Set<string>();
    const check = async ({ url, language }: (typeof jobs)[number]): Promise<PageResult | undefined> => {
      if (language) {
        const version = await findLanguage(browser, url, language, session);
        if (version.error) return { url, language, title: '', findings: [], repeated: 0, ignored: 0, errors: [{ widths, message: version.error }] };
        // A preview usually links to the translations of the live site. Its own are meant.
        url = compare && sameHost(new URL(version.url), new URL(compare)) ? samePage(version.url, url) : version.url;
      }
      // In a sitemap, several pages can lead to the same page in another language.
      const key = `${language} ${url}`;
      if (started.has(key)) return;
      started.add(key);
      const [result, old] = await Promise.all([
        checkPage(browser, url, widths, { language, menus: values.menus, session }),
        compare && checkPage(browser, samePage(url, compare), widths, { language, menus: values.menus, session }),
      ]);
      // A page that isn't there yet, or can't be checked, has nothing to compare with: then everything is told.
      if (old) result.notCompared = old.errors[0]?.message;
      if (old) result.findings = result.findings.filter((finding) => !old.findings.some((f) => coveredBy(finding, f)));
      return result;
    };
    // Several pages at a time, as many as the computer can take, told in the order they were asked for.
    const atOnce = Math.max(3, Math.min(6, Math.floor(availableParallelism() / 3)));
    const running: Promise<PageResult | undefined>[] = [];
    for (let i = 0; i < jobs.length; i++) {
      while (running.length < Math.min(jobs.length, i + atOnce)) {
        running.push(check(jobs[running.length]!));
      }
      const result = await running[i];
      if (!result) continue;
      const before = result.findings.length;
      result.findings = result.findings.filter((finding) => {
        const exception = settings.ignore.find((e) => isException(e, finding, result.url));
        if (exception) used.add(exception);
        return !exception;
      });
      result.ignored = before - result.findings.length;
      joinWithEarlier(result, results);
      print(result);
      results.push(result);
    }
  } finally {
    await browser.close();
  }

  await mkdir(values.out, { recursive: true });
  const file = join(values.out, 'index.html');
  const setUp = { widths, browser: browserName, textSize };
  await writeFile(file, htmlReport(results, setUp));
  await writeFile(join(values.out, 'results.json'), jsonReport(results, setUp));
  const total = results.reduce((sum, r) => sum + r.findings.length, 0);
  console.log(`\n${count(total, compare ? 'new problem' : 'problem')} on ${count(results.length, 'page')}. Report: ${linkTo(file)}`);
  if (results.some((r) => r.errors.length)) return 2;
  // Who asks for certain pages only doesn't expect to meet every exception.
  for (const exception of input.positionals.length ? [] : settings.ignore) if (!used.has(exception)) console.log(styleText('dim', `Nothing fits this exception in ${settingsFile}: ${JSON.stringify(exception)}`));
  return total ? 1 : 0;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(styleText('red', (error as Error).message));
  if (error instanceof UsageError) console.error(`\n${help}`);
  process.exitCode = 2;
}
