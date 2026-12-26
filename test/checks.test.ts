import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { Browser } from 'playwright-core';
import { isPainted, lookAt, openBrowser, type BrowserName } from '../src/browser.ts';
import { findProblems, type Kind } from '../src/checks.ts';
import { findLayoutProblems } from '../src/index.ts';

let browser: Browser;
before(async () => {
  browser = await openBrowser(process.env.BROWSER as BrowserName);
});
after(() => browser.close());

async function problemsIn(html: string) {
  const context = await browser.newContext({ viewport: { width: 400, height: 600 } });
  const page = await context.newPage();
  try {
    await page.setContent(`<!doctype html><style>body{font:16px sans-serif;margin:16px}.one-line{white-space:nowrap}</style>${html}`);
    return await lookAt(page);
  } finally {
    await context.close();
  }
}

/** A PNG would do too, but a BMP can be written by hand. */
function picture(width: number, height: number) {
  const row = Math.ceil((width * 3) / 4) * 4;
  const file = Buffer.alloc(54 + row * height, 0x99);
  file.fill(0, 0, 54);
  file.write('BM');
  file.writeUInt32LE(file.length, 2);
  file.writeUInt32LE(54, 10);
  file.writeUInt32LE(40, 14);
  file.writeInt32LE(width, 18);
  file.writeInt32LE(height, 22);
  file.writeUInt16LE(1, 26);
  file.writeUInt16LE(24, 28);
  return `data:image/bmp;base64,${file.toString('base64')}`;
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
  ['a broken word in Greek', 'broken-word', '<div style="width:70px;overflow-wrap:anywhere">Αποθήκευση</div>'],
  ['a broken word in Arabic', 'broken-word', '<div dir="rtl" style="width:30px;overflow-wrap:anywhere">الاستخدامات</div>'],
  ['a page in Hebrew wider than the screen', 'sideways-scroll', '<script>document.documentElement.dir="rtl"</script><div style="width:900px">שלום</div>'],
  ['a button under a box', 'covered-control', '<div style="position:relative"><button>Pay now</button><div style="position:absolute;inset:0;background:#eee"></div></div>'],
  ['a link under a see-through box', 'covered-control', '<div style="position:relative"><a href="#a">Terms</a><div style="position:absolute;inset:0"></div></div>'],
  ['a covered link that is somewhere else on the page too', 'covered-control', '<a href="#a">Terms</a><div style="position:relative;margin-top:50px"><a href="#a">Terms</a><div style="position:absolute;inset:0"></div></div>'],
  ['a button mostly off a page that cannot be scrolled there', 'control-off-screen', '<style>body{overflow-x:hidden}</style><button aria-label="Close" style="position:absolute;left:380px;width:44px;height:44px"></button>'],
  ['a button past the start of a page from right to left', 'control-off-screen', '<script>document.documentElement.dir="rtl"</script><button aria-label="Close" style="position:absolute;left:380px;width:44px;height:44px"></button>'],
  ['a link of a fixed menu past the edge', 'control-off-screen', '<nav style="position:fixed;left:0;top:0;width:100%"><a href="#a" aria-label="Menu" style="position:absolute;left:370px;width:60px;height:30px"></a></nav>'],
  ['text past the start of the page', 'cut-off-text', '<div style="position:absolute;left:-40px">Save all changes now</div>'],
  ['a button under the shade of a whole card', 'covered-control', '<div style="position:relative;width:300px;height:160px"><button>Pay now</button><div style="position:absolute;inset:0;background:linear-gradient(transparent,rgba(0,0,0,.6))"></div></div>'],
  ['a squeezed picture', 'distorted-picture', `<img alt="Bridge" style="width:100px;height:100px" src="${picture(200, 100)}">`],
  ['a decoration that does not load', 'missing-picture', '<p>Our bridge <img alt="" aria-hidden="true" src="data:image/png;base64,AAAA"></p>'],
  ['a button in a fixed header under a box of the page', 'covered-control', '<header style="position:fixed;left:0;top:0"><button>Menu</button></header><div style="position:absolute;z-index:9;left:0;top:0;width:200px;height:50px"></div>'],
  ['a picture that does not load', 'missing-picture', '<img alt="Bridge" style="width:100px;height:100px" src="data:image/png;base64,AAAA">'],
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
  ['Chinese text over several lines', '<div style="width:80px">保存所有更改并继续付款</div>'],
  ['a card whose link lies over it', '<div style="position:relative"><button>Details</button><a href="#card" aria-label="Card" style="position:absolute;inset:0"></a></div>'],
  ['a checkbox under its label', '<div style="position:relative"><input id="c" type="checkbox" style="width:20px;height:20px"><label for="c" style="position:absolute;inset:0;background:#fff">Yes</label></div>'],
  ['a button under a cookie dialog on the page itself', '<div><button>Pay now</button></div><div style="position:absolute;left:0;top:0;width:300px;height:200px;background:#fff">Cookies? <button>Yes</button></div>'],
  ['a button behind a stage that fills the screen', '<div style="position:relative;margin:-16px"><button style="margin:40px">Pay now</button><div style="position:absolute;left:0;top:0;width:400px;height:600px;background:#eee"></div></div>'],
  ['a button that a stage uncovers while the page is scrolled', '<div style="position:relative;margin-top:900px;height:60px"><button>Pay now</button><div id="stage" style="position:absolute;inset:0;background:#eee"></div></div><div style="height:2000px"></div><script>addEventListener("scroll", () => {}); const e = document.elementFromPoint.bind(document); document.elementFromPoint = (x, y) => { stage.style.display = scrollY > 780 ? "none" : ""; return e(x, y); }</script>'],
  ['a map that starts with a click', '<div style="position:relative;height:200px"><button>Zoom</button><button aria-label="Load the map" style="position:absolute;inset:0;background:#eee"></button></div>'],
  ['links in the last row of a list that fades out', '<div style="position:relative;width:300px;height:60px"><a href="#a" style="display:inline-block;height:60px">Ada</a> <a href="#b" style="display:inline-block;height:60px">Grace</a><a style="position:absolute;inset:10px 0;background:linear-gradient(0deg,#223 30%,transparent)"></a></div>'],
  ['an empty picture that counts visitors', '<p>Text of the page</p><img alt="" src="data:image/png;base64,AAAA">'],
  ['a button under a cookie banner', '<button style="position:absolute;left:0;top:20px">Pay now</button><div style="position:fixed;inset:0 0 auto 0;height:90px;background:#fff"></div>'],
  ['texts whose boxes meet but not their letters', '<div style="font-size:60px;line-height:1">23</div><div style="margin-top:-7px;font-size:12px">sum now</div>'],
  ['the same text twice as a glow', '<div style="position:relative"><span>Install it</span><span style="position:absolute;left:0;top:1px;color:#aaa">Install it</span></div>'],
  ['a drawing without a size of its own', `<img alt="Logo" style="width:80px;height:40px" src="data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%"><rect width="9" height="9"/></svg>')}">`],
  ['a card with two links to the same page', '<div style="position:relative"><a href="#a" aria-label="Picture" style="display:block;width:200px;height:80px"></a><div style="position:absolute;inset:0;background:#eee"><a href="#a">Read more</a></div></div>'],
  ['a Hebrew compound broken at its hyphen', '<div dir="rtl" style="width:55px;overflow-wrap:anywhere">בסופר־פארם</div>'],
  ['a pixel that counts visits', '<p>Text <img alt="" width="1" height="1" src="data:image/png;base64,AAAA"></p>'],
  ['a cropped picture', `<img alt="Bridge" style="width:100px;height:100px;object-fit:cover" src="${picture(200, 100)}">`],
  ['a picture in its own shape', `<img alt="Bridge" style="width:100px" src="${picture(200, 100)}">`],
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

test('gives a text its colour back when no picture can be taken of the page without it', async () => {
  const context = await browser.newContext({ viewport: { width: 400, height: 600 } });
  const page = await context.newPage();
  try {
    await page.setContent('<!doctype html><div style="width:50px;overflow-wrap:anywhere;color:rgb(1,2,3)">Accepted</div>');
    const [problem] = await page.evaluate(findProblems);
    const take = page.screenshot.bind(page);
    page.screenshot = async (options) => {
      if (await page.evaluate(() => !!document.querySelector('[data-layoutsnag-ink]'))) throw new Error('Timeout');
      return take(options);
    };
    assert.equal(await isPainted(page, 0, problem!.box), true);
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('div')!).color), 'rgb(1, 2, 3)');
  } finally {
    await context.close();
  }
});

test('looks at the page of a Playwright test and leaves it as it was', async () => {
  const context = await browser.newContext({ viewport: { width: 400, height: 600 } });
  const page = await context.newPage();
  try {
    await page.setContent('<!doctype html><div style="height:2000px">Hello</div><b class="tag" style="display:block;width:50px;overflow-wrap:anywhere">Accepted</b>');
    await page.evaluate(() => scrollTo(0, 700));
    const before = await page.content();
    const [problem, ...others] = await findLayoutProblems(page);
    assert.deepEqual([problem!.kind, problem!.where, problem!.text, others.length], ['broken-word', 'b.tag', 'Accepted', 0]);
    assert.deepEqual(Object.keys(problem!), ['kind', 'where', 'text', 'detail']);
    assert.deepEqual(await findLayoutProblems(page, { ignore: [{ where: '*.tag' }] }), []);
    assert.equal(await page.evaluate(() => scrollY), 700);
    assert.equal(await page.content(), before);
  } finally {
    await context.close();
  }
});
