#!/usr/bin/env node
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs, styleText } from 'node:util';
import { checkPage, findLanguage, openBrowser, sameProblem, type PageResult } from './browser.ts';
import { atWidths, count, htmlReport, kindNames } from './report.ts';
import { pagesOfSite } from './sitemap.ts';

const help = `Finds broken layouts on any website.

  layoutsnag <address>...

  --site              Checks the pages in the site's sitemap, at or below the address
  --limit <number>    The most pages to take from a sitemap (default: 25)
  --languages <list>  Checks the pages in these languages, such as de,fr
  --widths <list>     Screen widths in pixels (default: 360,768,1280)
  --out <folder>      Where the report goes (default: layoutsnag-report)
  --help              Shows this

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

function toLimit(text: string): number {
  const limit = Number(text);
  if (!Number.isInteger(limit) || limit < 1) throw new UsageError(`Not a number of pages: ${text}`);
  return limit;
}

/** Takes out what an earlier page has too, and notes it there. Gives back how much that was. */
function joinWithEarlier(result: PageResult, earlier: PageResult[]): number {
  const before = result.findings.length;
  result.findings = result.findings.filter((finding) => {
    const known = earlier.flatMap((r) => r.findings).find((f) => sameProblem(f, finding));
    known?.alsoOn.push(result.url);
    return !known;
  });
  return before - result.findings.length;
}

function print(result: PageResult, repeated: number) {
  const language = result.language ? ` (${result.language})` : '';
  console.log(`\n${styleText('bold', result.url)}${language}${result.title ? styleText('dim', `  ${result.title}`) : ''}`);
  for (const { widths, message } of result.errors) console.log(styleText('red', `  Not checked at ${atWidths(widths)}: ${message}`));
  if (repeated) console.log(styleText('dim', `  ${count(repeated, 'problem')} that an earlier page has too.`));
  if (!result.findings.length && !result.errors.length && !repeated) console.log(styleText('green', '  Nothing found.'));
  for (const f of result.findings) {
    console.log(`  ${styleText('red', kindNames[f.kind])} ${styleText('dim', `at ${atWidths(f.widths)}`)}`);
    console.log(`    ${f.detail}${f.text ? ` ${styleText('italic', f.text)}` : ''}`);
    console.log(styleText('dim', `    ${f.where}`));
  }
}

async function main(): Promise<number> {
  let input;
  try {
    input = parseArgs({
      allowPositionals: true,
      options: {
        site: { type: 'boolean', default: false },
        limit: { type: 'string', default: '25' },
        languages: { type: 'string' },
        widths: { type: 'string', default: '360,768,1280' },
        out: { type: 'string', default: 'layoutsnag-report' },
        help: { type: 'boolean', default: false },
      },
    });
  } catch (error) {
    throw new UsageError((error as Error).message);
  }
  const { values, positionals } = input;
  if (values.help) {
    console.log(help);
    return 0;
  }
  if (!positionals.length) throw new UsageError('Which page? For example: layoutsnag example.com');
  let urls = [...new Set(positionals.map(toUrl))];
  const widths = toWidths(values.widths);
  const languages = values.languages === undefined ? [undefined] : toLanguages(values.languages);
  const limit = toLimit(values.limit);

  if (values.site) {
    const pages: string[] = [];
    for (const url of urls) {
      const site = await pagesOfSite(url, limit);
      if (!site.listed) throw new Error(`No sitemap with pages at or below ${url} found.`);
      console.log(`${url} lists ${count(site.listed, 'page')}${site.pages.length < site.listed ? `. Checking ${site.pages.length} of them, spread over the list; --limit takes more` : ''}.`);
      pages.push(...site.pages);
    }
    urls = [...new Set(pages)];
  }

  const jobs = urls.flatMap((url) => languages.map((language) => ({ url, language })));
  const browser = await openBrowser();
  const results: PageResult[] = [];
  try {
    const started = new Set<string>();
    const check = async ({ url, language }: (typeof jobs)[number]): Promise<PageResult | undefined> => {
      if (language) {
        const version = await findLanguage(browser, url, language);
        if (version.error) return { url, language, title: '', findings: [], errors: [{ widths, message: version.error }] };
        url = version.url;
      }
      // In a sitemap, several pages can lead to the same page in another language.
      const key = `${language} ${url}`;
      if (started.has(key)) return;
      started.add(key);
      return checkPage(browser, url, widths, language);
    };
    // Three pages at a time, told in the order they were asked for.
    const running: Promise<PageResult | undefined>[] = [];
    for (let i = 0; i < jobs.length; i++) {
      while (running.length < Math.min(jobs.length, i + 3)) {
        running.push(check(jobs[running.length]!));
      }
      const result = await running[i];
      if (!result) continue;
      print(result, joinWithEarlier(result, results));
      results.push(result);
    }
  } finally {
    await browser.close();
  }

  await mkdir(values.out, { recursive: true });
  const file = join(values.out, 'index.html');
  await writeFile(file, htmlReport(results, widths));
  const total = results.reduce((sum, r) => sum + r.findings.length, 0);
  console.log(`\n${count(total, 'problem')} on ${count(results.length, 'page')}. Report: ${pathToFileURL(file).href}`);
  if (results.some((r) => r.errors.length)) return 2;
  return total ? 1 : 0;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(styleText('red', (error as Error).message));
  if (error instanceof UsageError) console.error(`\n${help}`);
  process.exitCode = 2;
}
