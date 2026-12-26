#!/usr/bin/env node
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs, styleText } from 'node:util';
import { checkPage, openBrowser, type PageResult } from './browser.ts';
import { atWidths, count, htmlReport, kindNames } from './report.ts';

const help = `Finds broken layouts on any website.

  layoutsnag <address>...

  --widths <list>  Screen widths in pixels (default: 360,768,1280)
  --out <folder>   Where the report goes (default: layoutsnag-report)
  --help           Shows this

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

function print(result: PageResult) {
  console.log(`\n${styleText('bold', result.url)}${result.title ? styleText('dim', `  ${result.title}`) : ''}`);
  for (const { width, message } of result.errors) console.log(styleText('red', `  Not checked at ${width} px: ${message}`));
  if (!result.findings.length && !result.errors.length) console.log(styleText('green', '  Nothing found.'));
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
  const urls = [...new Set(positionals.map(toUrl))];
  const widths = toWidths(values.widths);

  const browser = await openBrowser();
  const results: PageResult[] = [];
  try {
    for (const url of urls) {
      const result = await checkPage(browser, url, widths);
      print(result);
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
