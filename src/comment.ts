import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import type { PageResult } from './browser.ts';
import { atWidths, count, kindNames } from './report.ts';

type Results = { pages: (Omit<PageResult, 'findings'> & { problems: PageResult['findings'] })[] };

/** A text from a page as code, so that it can't call somebody by @name or be read as Markdown. */
const code = (text: string) => {
  const line = text.replace(/\s+/g, ' ').trim();
  const fence = '`'.repeat(Math.max(0, ...[...line.matchAll(/`+/g)].map(([ticks]) => ticks.length)) + 1);
  const space = /^`|`$/.test(line) ? ' ' : '';
  return `${fence}${space}${line}${space}${fence}`;
};

/** The results as a comment for a pull request, or nothing if all is well. */
export function comment({ pages }: Results, reportUrl: string, most = 20): string {
  const problems = pages.flatMap((page) => page.problems.map((problem) => ({ page, problem })));
  const unchecked = pages.filter((page) => page.errors.length);
  if (!problems.length && !unchecked.length) return '';
  const path = (url: string) => code(new URL(url).pathname + new URL(url).search);
  const lines = problems
    .slice(0, most)
    .map(({ page, problem: { kind, widths, text, detail, alsoOn } }) =>
      [`- **${kindNames[kind]}** on ${path(page.url)}${page.language ? ` (${page.language})` : ''} at ${atWidths(widths)}`, alsoOn.length ? ` and on ${count(alsoOn.length, 'other page')}` : '', text ? `: ${code(text)}` : '', `<br>${code(detail)}`].join(''),
    );
  if (problems.length > most) lines.push(`- and ${problems.length - most} more in the report`);
  for (const page of unchecked) lines.push(`- **Not checked:** ${path(page.url)}, ${code(page.errors[0]!.message)}`);
  return [`**layoutsnag found ${count(problems.length, 'problem')}** on ${count(pages.length, 'page')}. [See the report with pictures](${reportUrl})`, '', ...lines].join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , file, reportUrl] = process.argv;
  console.log(comment(JSON.parse(await readFile(file!, 'utf8')) as Results, reportUrl!));
}
