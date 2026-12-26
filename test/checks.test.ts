import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { Browser } from 'playwright-core';
import { isPainted, openBrowser } from '../src/browser.ts';
import { findProblems, type Kind } from '../src/checks.ts';

let browser: Browser;
before(async () => {
  browser = await openBrowser();
});
after(() => browser.close());

async function problemsIn(html: string) {
  const page = await browser.newPage({ viewport: { width: 400, height: 600 } });
  try {
    await page.setContent(`<!doctype html><style>body{font:16px sans-serif;margin:16px}.one-line{white-space:nowrap}</style>${html}`);
    const problems = await page.evaluate(findProblems);
    const painted: boolean[] = [];
    for (const [i, problem] of problems.entries()) painted.push(problem.kind === 'sideways-scroll' || (await isPainted(page, i, problem.box)));
    return problems.filter((_, i) => painted[i]);
  } finally {
    await page.close();
  }
}

const broken: [string, Kind, string][] = [
  ['a block wider than the screen', 'sideways-scroll', '<div style="width:900px">Wide</div>'],
  ['a word broken in the middle', 'broken-word', '<div style="width:50px;overflow-wrap:anywhere">Accepted</div>'],
  ['a word broken after other words', 'broken-word', '<div style="width:50px;word-break:break-all">It is accepted</div>'],
  ['text cut off at the side', 'cut-off-text', '<div class="one-line" style="width:90px;overflow:hidden">Save all changes now</div>'],
  ['a line cut off below', 'cut-off-text', '<div style="height:11px;overflow:hidden">Half a line of text</div>'],
  ['text outside a coloured box', 'text-outside-box', '<div class="one-line" style="width:80px;background:rgb(255,204,0)">Continue to checkout</div>'],
  ['text outside a bordered box', 'text-outside-box', '<div class="one-line" style="width:80px;border:1px solid red">Continue to checkout</div>'],
  ['two texts on top of each other', 'overlapping-text', '<div style="position:relative"><span>First label</span><span style="position:absolute;left:20px;top:2px">Second label</span></div>'],
  ['two texts on top of each other far down the page', 'overlapping-text', '<div style="position:relative;margin-top:3000px"><span>First label</span><span style="position:absolute;left:20px;top:2px">Second label</span></div>'],
  ['a long word next to a hyphen, broken in the middle', 'broken-word', '<div style="width:75px;overflow-wrap:anywhere">Schminktisch-Hocker</div>'],
  ['text past the edge of a page that cannot be scrolled there', 'cut-off-text', '<style>body{overflow-x:hidden}</style><div class="one-line">A sentence that is a good deal longer than the screen is wide, all in one line</div>'],
  ['texts on top of each other in a fixed header', 'overlapping-text', '<header style="position:fixed;left:0;top:0"><span>First label</span><span style="position:absolute;left:20px;top:2px">Second label</span></header>'],
  ['cut off text that only changes its colour', 'cut-off-text', '<style>@keyframes c{from{color:red}to{color:blue}}</style><div class="one-line" style="width:90px;overflow:hidden;animation:c 9s infinite">Save all changes now</div>'],
];

const fine: [string, string][] = [
  ['text shortened with an ellipsis', '<div class="one-line" style="width:90px;overflow:hidden;text-overflow:ellipsis">Save all changes now</div>'],
  ['text clamped to two lines', '<div style="width:120px;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2">Three lines of text that are cut after two</div>'],
  ['words with hyphens', '<div lang="en" style="width:70px;hyphens:auto">Internationalization</div>'],
  ['a long address that has to break', '<div style="width:80px;overflow-wrap:anywhere">https://example.com/averylongpath/to/something</div>'],
  ['a compound word broken at its hyphen', '<div style="width:60px">well-known</div>'],
  ['a box that can be scrolled', '<div class="one-line" style="width:120px;overflow-x:auto">This one can be scrolled by hand</div>'],
  ['a slider', '<div style="width:200px;overflow:hidden"><div style="display:flex;width:800px"><p style="width:190px">Slide number one</p><p style="width:190px">Slide number two</p><p>Slide number three</p></div></div>'],
  ['a corner of a picture of an app', '<div style="width:200px;height:100px;overflow:hidden"><div style="width:260px"><p class="one-line">A sentence that is wider than the box</p><p>Second</p><p>Third</p><p>Fourth</p></div></div>'],
  ['text for screen readers only', '<span class="one-line" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)">Skip to the content</span>'],
  ['a picture in place of text', '<a style="display:block;width:80px;height:20px;overflow:hidden;text-indent:100%;font-size:40px">Name</a>'],
  ['a solid cover over text', '<div style="position:relative"><span>Under it</span><span style="position:absolute;left:0;top:0;background:#fff">On top of it</span></div>'],
  ['a cookie banner over the page', '<p>Text of the page</p><div style="position:fixed;left:0;top:16px">We use cookies</div>'],
  ['an address in the text', '<div style="width:60px;overflow-wrap:anywhere">app/models/article.rb</div>'],
  ['a link for the keyboard outside the page', '<a class="one-line" style="position:fixed;left:-900px;width:80px;overflow:hidden">Skip to the main content</a>'],
  ['a fixed link for screen readers', '<a class="one-line" style="position:fixed;width:40px;height:40px;overflow:hidden;clip:rect(0,0,0,0)">Skip to the main content</a>'],
  ['a small slider with the last slide half in view', '<div style="width:200px;overflow:hidden"><div class="slides" style="display:flex">' + '<p class="slide" style="flex:none;width:80px;margin:0">One slide</p>'.repeat(3) + '</div></div>'],
  ['a row that goes on outside the screen', '<style>body{overflow-x:hidden}</style><div style="display:flex">' + '<p class="one-line" style="flex:none;width:150px">Something new</p>'.repeat(6) + '</div>'],
  ['texts on top of each other that nobody can see', '<div style="position:relative;color:transparent"><span>First label</span><span style="position:absolute;left:20px;top:2px">Second label</span></div>'],
  ['a text that is on its way', '<style>@keyframes m{from{translate:0}to{translate:90px}}</style><div style="position:relative"><span>First label</span><span style="position:absolute;left:20px;top:2px;animation:m 9s infinite">Second label</span></div>'],
  ['a page that hides what is too wide', '<style>body{overflow-x:hidden}</style><div style="width:900px;height:20px"></div>'],
];

describe('finds', () => {
  for (const [name, kind, html] of broken) {
    test(name, async () => assert.deepEqual((await problemsIn(html)).map((p) => p.kind), [kind]));
  }
});

describe('leaves alone', () => {
  for (const [name, html] of fine) test(name, async () => assert.deepEqual(await problemsIn(html), []));
});

test('tells a text that leaves its box and the screen once', async () => {
  const problems = await problemsIn('<style>body{overflow-x:hidden}</style><div class="one-line" style="width:340px;border:1px solid">A sentence that is a good deal longer than the screen is wide, in one line</div>');
  assert.equal(problems.length, 1);
});

test('names what can be seen when the page scrolls sideways', async () => {
  const [problem] = await problemsIn('<nav style="visibility:hidden;width:600px">Closed menu</nav><p style="width:500px">Wide text</p>');
  assert.equal(problem!.where, 'p');
});

test('says where a word breaks', async () => {
  const [problem] = await problemsIn('<main id="filters"><b class="label" style="display:block;width:62px;overflow-wrap:anywhere">Accepted</b></main>');
  assert.match(problem!.detail, /^“Accept?e?\/t?e?d”$/);
  assert.equal(problem!.where, '#filters > b.label');
  assert.equal(problem!.text, 'Accepted');
});
