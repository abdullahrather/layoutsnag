import type { BrowserName, PageResult } from './browser.ts';
import type { Kind } from './checks.ts';

export const kindNames: Record<Kind, string> = {
  'sideways-scroll': 'Page scrolls sideways',
  'broken-word': 'Word broken in the middle',
  'cut-off-text': 'Text cut off',
  'text-outside-box': 'Text outside its box',
  'overlapping-text': 'Texts on top of each other',
  'covered-control': 'Button or link is covered',
  'control-off-screen': 'Button or link is off the screen',
  'distorted-picture': 'Picture is distorted',
  'missing-picture': 'Picture is missing',
  'lost-in-dark': 'Text is lost in dark mode',
};

export interface SetUp {
  widths: number[];
  browser: BrowserName;
  textSize: number;
}

const browserTitles: Record<BrowserName, string> = { chromium: 'Chromium', firefox: 'Firefox', webkit: 'WebKit' };

export const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
export const repeatedText = (n: number) => `${count(n, 'problem')} that an earlier page has too.`;
export const ignoredText = (n: number) => `${count(n, 'problem')} left out, as set in layoutsnag.json.`;
export const notComparedText = (why: string) => `Not compared, so old problems are among these: ${why}`;
export const atWidths = (widths: number[]) => `${widths.join(', ')} px`;

// Everything that comes from a page goes through this: the page may belong to anybody.
const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// The same drawing as assets/logo.svg, in the colours of the report.
const logo = `<svg width="44" height="44" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="6" stroke-linecap="round" aria-hidden="true"><rect x="8" y="10" width="40" height="44" rx="8"/><path d="M19 24h17"/><path stroke="#F4502F" d="M19 39h38"/></svg>`;

/** The same as data, for other programs. */
export const jsonReport = (results: PageResult[], setUp: SetUp): string =>
  JSON.stringify({ ...setUp, pages: results.map(({ findings, ...page }) => ({ ...page, problems: findings.map(({ picture, ...problem }) => problem) })) }, null, 2);

/** The report as one HTML file that needs nothing else, so it can be sent or kept as it is. */
export function htmlReport(results: PageResult[], { widths, browser, textSize }: SetUp): string {
  const total = results.reduce((sum, r) => sum + r.findings.length, 0);
  // On a whole site, the pages with something to see come first and the clean ones are only counted.
  const notable = results.length > 10 ? results.filter((r) => r.findings.length || r.errors.length) : results;
  const rest = results.length - notable.length;
  const pages = notable.map((result) => {
    const cards = result.findings.map(
      (f) => `<article>
  ${f.picture ? `<div class="picture"><img loading="lazy" alt="" src="data:image/png;base64,${f.picture.toString('base64')}"></div>` : ''}
  <div class="about">
    <h3>${kindNames[f.kind]}</h3>
    <p>${escape(f.detail)}</p>
    ${f.text ? `<blockquote>${escape(f.text)}</blockquote>` : ''}
    <p class="small"><span>${atWidths(f.widths)}</span> <code>${escape(f.where)}</code></p>
    ${f.alsoOn.length ? `<details class="small"><summary>Also on ${count(f.alsoOn.length, 'other page')}</summary><ul>${f.alsoOn.map((url) => `<li>${escape(url)}</li>`).join('')}</ul></details>` : ''}
  </div>
</article>`,
    );
    const errors = result.errors.map((e) => `<p class="error">Not checked at ${atWidths(e.widths)}: ${escape(e.message)}</p>`);
    const repeated = result.repeated ? `<p class="small">${repeatedText(result.repeated)}</p>` : '';
    const ignored = result.ignored ? `<p class="small">${ignoredText(result.ignored)}</p>` : '';
    const clean = !cards.length && !errors.length && !repeated ? '<p class="clean">Nothing found.</p>' : '';
    return `<section>
<h2>${escape(result.title || result.url)}</h2>
<p class="small"><a href="${escape(result.url)}" rel="noreferrer">${escape(result.url)}</a>${result.language ? ` · ${escape(result.language)}` : ''}</p>
${errors.join('\n')}${result.notCompared && cards.length ? `<p class="small">${escape(notComparedText(result.notCompared))}</p>` : ''}${repeated}${ignored}${clean}
<div class="cards">
${cards.join('\n')}
</div>
</section>`;
  });
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<title>layoutsnag: ${count(total, 'problem')}</title>
<style>
:root { color-scheme: light dark; --page: light-dark(#f6f6f4, #111214); --card: light-dark(#fff, #1b1c20); --ink: light-dark(#17181b, #f1f1ee); --soft: light-dark(#5d6068, #a3a6ae); --line: light-dark(#e2e2de, #2c2e34); --red: light-dark(#be123c, #fb7185); --green: light-dark(#15803d, #4ade80); }
* { box-sizing: border-box; margin: 0; }
body { background: var(--page); color: var(--ink); font: 16px/1.5 system-ui, sans-serif; overflow-wrap: break-word; }
main { max-width: 1120px; margin: 0 auto; padding: 48px 20px 80px; }
h1 { margin-top: 20px; font-size: clamp(2rem, 6vw, 3.25rem); line-height: 1.05; letter-spacing: -.03em; }
h2 { font-size: 1.35rem; letter-spacing: -.01em; }
h3 { font-size: 1.05rem; color: var(--red); }
section { margin-top: 48px; }
.lead, .small { color: var(--soft); }
.lead { margin-top: 12px; }
.small { font-size: .875rem; }
a { color: inherit; }
.cards { display: grid; gap: 20px; margin-top: 20px; grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 1fr)); }
article { background: var(--card); border: 1px solid var(--line); border-radius: 14px; overflow: hidden; display: flex; flex-direction: column; }
.picture { background: light-dark(#ececE8, #0b0c0e); border-bottom: 1px solid var(--line); padding: 12px; display: grid; place-items: center; height: 260px; }
.picture img { max-width: 100%; max-height: 236px; border-radius: 6px; }
.about { padding: 16px 18px 18px; display: grid; gap: 8px; min-width: 0; }
blockquote { border-left: 3px solid var(--line); padding-left: 10px; }
summary { cursor: pointer; }
details ul { padding-left: 18px; }
code { font: .8125rem/1.5 ui-monospace, monospace; }
.error { color: var(--red); margin-top: 12px; }
.clean { color: var(--green); margin-top: 12px; }
</style>
<main>
${logo}
<h1>${total ? `${count(total, 'problem')} found` : results.some((r) => r.errors.length) ? 'Not everything was checked' : 'Nothing found'}</h1>
<p class="lead">${count(results.length, 'page')} at ${atWidths(widths)}${textSize === 100 ? '' : ` with text at ${textSize} %`} in ${browserTitles[browser]}, checked by <a href="https://github.com/abdullahrather/layoutsnag">layoutsnag</a>.</p>
${pages.join('\n')}
${rest ? `<p class="clean">Nothing new on ${rest === 1 ? 'the other page' : `the other ${rest} pages`}.</p>` : ''}
</main>
</html>
`;
}
