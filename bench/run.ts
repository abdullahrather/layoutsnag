// Plants mistakes in real pages and counts how many are found. See README.md in this folder.
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { isAboutText, isPainted, open, openBrowser, robotCheck } from '../src/browser.ts';
import { findProblems, type Problem } from '../src/checks.ts';
import { mistakes, plant, type Mistake } from './plant.ts';

const { values } = parseArgs({ options: { sites: { type: 'string', default: 'bench/sites.txt' }, every: { type: 'string', default: '1' }, from: { type: 'string', default: '0' }, tries: { type: 'string', default: '2' }, seed: { type: 'string', default: '7' } } });
const sites = (await readFile(values.sites, 'utf8')).split('\n').filter(Boolean).filter((_, i) => i % Number(values.every) === Number(values.from));
const widths = [360, 768, 1280];
const count = Object.fromEntries(mistakes.map((m) => [m, { planted: 0, found: 0 }])) as Record<Mistake, { planted: number; found: number }>;
const missed: string[] = [];
const natural: { site: string; width: number; problem: Problem }[] = [];
const failed: string[] = [];
let looked = 0;
const times: number[] = [];

const same = (a: Problem, b: Problem) => a.kind === b.kind && a.where === b.where && a.text === b.text && a.detail === b.detail;

const browser = await openBrowser();
const jobs = sites.flatMap((site, s) => widths.map((width, w) => ({ site, width, seed: Number(values.seed) * 1000 + s * 10 + w + 1 })));
async function work() {
  for (let job = jobs.shift(); job; job = jobs.shift()) {
    const { site, width, seed } = job;
    const phone = width < 600;
    const context = await browser.newContext({ viewport: { width, height: phone ? 780 : 900 }, isMobile: phone, hasTouch: phone, reducedMotion: 'reduce' });
    const giveUp = setTimeout(() => void context.close(), 60_000);
    try {
      const page = await context.newPage();
      await open(page, site);
      if (robotCheck.test(await page.title())) throw new Error('check for robots');
      // The planted change must not set off a transition: what moves is left alone on purpose.
      await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important }' }).catch(() => {});
      const start = performance.now();
      const before = await page.evaluate(findProblems);
      times.push(performance.now() - start);
      looked++;
      for (const [i, problem] of before.entries()) {
        if (!isAboutText(problem.kind) || (await isPainted(page, i, problem.box))) natural.push({ site, width, problem });
      }
      await page.evaluate(() => scrollTo({ top: 0, left: 0, behavior: 'instant' }));
      for (const mistake of mistakes) {
        for (let t = 0; t < Number(values.tries); t++) {
          const planted = await page.evaluate(plant, [mistake, seed * 100 + t * 17 + mistake.length] as [Mistake, number]);
          if (!planted) continue;
          if (mistake === 'missing-picture') await page.waitForTimeout(150);
          const after = await page.evaluate(findProblems);
          const { box } = planted;
          // What it is called doesn't matter: text outside a box can be cut off by the next one.
          const hit = after.some(
            (p) => !before.some((b) => same(b, p)) && p.box.x < box.right + 4 && p.box.x + p.box.width > box.left - 4 && p.box.y < box.bottom + 4 && p.box.y + p.box.height > box.top - 4,
          );
          count[mistake].planted++;
          if (hit) count[mistake].found++;
          else missed.push(`${mistake}  ${site} ${width}  ${planted.where}  “${planted.text}”`);
          await page.evaluate(() => (window as never as { restore: () => void }).restore());
        }
      }
    } catch (error) {
      failed.push(`${site} ${width}: ${(error as Error).message.split('\n')[0]}`);
    } finally {
      clearTimeout(giveUp);
      await context.close().catch(() => {});
    }
  }
}
await Promise.all(Array.from({ length: 10 }, work));
await browser.close();

await mkdir('bench/out', { recursive: true });
await writeFile(`bench/out/missed-${values.from}.txt`, missed.sort().join('\n'));
await writeFile(`bench/out/natural-${values.from}.txt`, natural.map((n) => `${n.problem.kind}  ${n.site} ${n.width}  ${n.problem.where}  “${n.problem.text}”  ${n.problem.detail}`).sort().join('\n'));
console.log(`${looked} pages looked at, ${failed.length} not (${[...new Set(failed.map((f) => f.split(' ')[0]))].length} sites)`);
for (const [mistake, { planted, found }] of Object.entries(count)) console.log(`${mistake.padEnd(18)} ${found} of ${planted} found (${Math.round((found / planted) * 100)} %)`);
times.sort((a, b) => a - b);
console.log(`check: ${Math.round(times[Math.floor(times.length / 2)]!)} ms in the middle, ${Math.round(times.at(-1)!)} ms at most; ${natural.length} findings on the pages as they are`);
console.log(failed.slice(0, 12).join('\n'));
