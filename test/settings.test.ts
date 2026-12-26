import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import type { Browser, ElementHandle, JSHandle } from 'playwright-core';
import { checkPage, findInMenus, findLostInDark, openBrowser, type BrowserName } from '../src/browser.ts';

const darkPage = '@media (prefers-color-scheme: dark) { body { background: #111; color: #eee } }';
const pages: Record<string, string> = {
  '/heading': `<style>${darkPage}</style><h1 style="color:#111">Our prices</h1><p>Easy to read</p>`,
  '/card': '<style>:root { color-scheme: light dark }</style><p style="background:#fff">Text in a white card</p>',
  '/loads-again': `<style>${darkPage}</style><h1 style="color:#111">Our prices</h1><script>matchMedia('(prefers-color-scheme: dark)').onchange = () => location.reload()</script>`,
  '/not-for-phones': '<div style="width:900px">Wide</div>',
  '/both': `<style>${darkPage}</style><h1>Our prices</h1>`,
  '/light-only': '<h1>Our prices</h1>',
  // The styles alone say that this is light on light.
  '/painted-behind': `<style>@media (prefers-color-scheme: dark) { body { background: #111 } }
    p { position: relative; z-index: 0 } p::before { content: ""; position: absolute; inset: 0; background: #fff; z-index: -1 }</style><p>Dark on white</p>`,
  // Until it is loaded again, only half of it is dark.
  '/while-loading': `<style>.dark { background: #111 } @media (prefers-color-scheme: dark) { h1 { color: #eee } }</style>
    <h1>Our prices</h1><script>if (matchMedia('(prefers-color-scheme: dark)').matches) document.body.className = 'dark'</script>`,
  '/hidden': `<style>${darkPage}</style><div style="position:relative"><p style="color:#111">Under a picture</p><div style="position:absolute;inset:0;background:#555"></div></div>`,
  '/button': '<div style="width:240px;overflow:hidden;white-space:nowrap;font-size:1rem">Save all the changes now</div>',
};
const opened: Record<string, [html: string, problems: string[]]> = {
  'a menu': [
    `<button aria-expanded="false" onclick="this.setAttribute('aria-expanded', m.hidden); m.hidden = !m.hidden">Menu</button>
    <nav id="m" hidden style="position:absolute;width:50px;overflow-wrap:anywhere">Accepted</nav>`,
    ['broken-word: Accepted'],
  ],
  'a menu that slides in': [
    `<button aria-expanded="false" onclick="m.style.transform = 'none'">Menu</button><nav id="m" style="position:fixed;inset:0;background:#fff;transform:translateX(-100%)">
    <p style="width:60px;border:1px solid;white-space:nowrap">Contact and directions</p></nav>`,
    ['text-outside-box: Contact and directions'],
  ],
  'a closed answer': ['<details><summary>Question</summary><p style="width:90px;overflow:hidden;white-space:nowrap">A long answer to it</p></details>', ['cut-off-text: A long answer to it']],
  'a dialog': [
    `<button aria-haspopup="dialog" onclick="d.showModal()">Sign in</button><dialog id="d"><div style="position:relative"><button>Send</button>
    <i style="position:absolute;inset:0;background:#eee"></i></div></dialog>`,
    ['covered-control: Send'],
  ],
  'an answer that unfolds slowly': [
    `<button aria-expanded="false" onclick="const t = setInterval(() => { m.style.height = m.offsetHeight + 1 + 'px'; if (m.offsetHeight >= 20) clearInterval(t) }, 40)">Question</button>
    <p id="m" style="height:0;margin:0;overflow:hidden;font:16px/20px sans-serif;width:200px">A short answer</p>`,
    [],
  ],
  'a menu without problems': ['<button aria-expanded="false" onclick="m.hidden = !m.hidden">Menu</button><nav id="m" hidden>Home</nav>', []],
  'a button that is not marked': ['<button onclick="m.hidden = !m.hidden">Send</button><nav id="m" hidden style="width:50px;overflow-wrap:anywhere">Accepted</nav>', []],
  'a link to another page': ['<a href="/heading" aria-haspopup="true">Prices</a>', []],
};
for (const [name, [html]] of Object.entries(opened)) pages[`/${encodeURIComponent(name)}`] = html;
let server: Server;
let browser: Browser;
before(async () => {
  server = createServer((request, response) => {
    response.setHeader('content-type', 'text/html');
    response.end(`<!doctype html>${request.url === '/not-for-phones' ? '' : '<meta name="viewport" content="width=device-width">'}${pages[request.url!] ?? ''}`);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  browser = await openBrowser(process.env.BROWSER as BrowserName);
});
after(async () => {
  await browser.close();
  server.close();
});

async function kindsAt(path: string, setUp = browser, menus = false) {
  const { errors, findings } = await checkPage(setUp, `http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, [360], { menus });
  assert.deepEqual(errors, []);
  assert.ok(findings.every((f) => f.picture));
  return findings.map((f) => `${f.kind}: ${f.text}`);
}

// Every test has a page of its own, so they can run at the same time.
describe('with settings', { concurrency: 4 }, () => {
  test('finds text that is lost in dark mode', async () => {
    assert.deepEqual(await kindsAt('/heading'), ['lost-in-dark: Our prices']);
    assert.deepEqual(await kindsAt('/card'), ['lost-in-dark: Text in a white card']);
    assert.deepEqual(await kindsAt('/loads-again'), ['lost-in-dark: Our prices']);
  });

  for (const path of ['/both', '/light-only', '/painted-behind', '/while-loading', '/hidden']) {
    test(`leaves ${path} alone in dark mode`, async () => assert.deepEqual(await kindsAt(path), []));
  }

  test('goes on when a page loads itself again because the device turned dark', async () => {
    const context = await browser.newContext();
    const page = await context.newPage();
    try {
      const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/heading`;
      await page.goto(url);
      const { evaluate, emulateMedia } = page;
      let clash = false;
      let clashed = false;
      page.emulateMedia = async (media) => {
        await emulateMedia.call(page, media);
        clash = media?.colorScheme === 'dark' && !clashed;
      };
      page.evaluate = (async (...args: Parameters<typeof evaluate>) => {
        if (clash) {
          clash = false;
          clashed = true;
          throw new Error('page.evaluate: Execution context was destroyed, most likely because of a navigation');
        }
        return evaluate.apply(page, args);
      }) as typeof evaluate;
      assert.deepEqual((await findLostInDark(page, url, 1280)).map((f) => f.text), ['Our prices']);
    } finally {
      await context.close();
    }
  });

  test('does not click a second time when the first click was only slow', async () => {
    const context = await browser.newContext({ viewport: { width: 360, height: 780 } });
    const page = await context.newPage();
    try {
      const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/${encodeURIComponent('a menu')}`;
      await page.goto(url);
      const { evaluateHandle } = page;
      page.evaluateHandle = (async (...args: Parameters<typeof evaluateHandle>) => {
        const opener = (await (evaluateHandle as (...args: unknown[]) => Promise<JSHandle>).apply(page, args)).asElement() as ElementHandle<HTMLElement>;
        const click = opener.click.bind(opener);
        opener.click = async () => {
          await click();
          throw new Error('Timeout 700ms exceeded.');
        };
        return opener;
      }) as typeof evaluateHandle;
      assert.deepEqual((await findInMenus(page, url, 360)).map((f) => f.text), ['Accepted']);
    } finally {
      await context.close();
    }
  });

  test('shows a page that is not made for phones as wide as on a computer', async () => assert.deepEqual(await kindsAt('/not-for-phones'), []));

  test('finds what breaks with larger text', { skip: process.env.BROWSER === 'webkit' }, async () => {
    assert.deepEqual(await kindsAt('/button'), []);
    const large = await openBrowser(process.env.BROWSER as BrowserName, 200);
    try {
      assert.deepEqual(await kindsAt('/button', large), ['cut-off-text: Save all the changes now']);
    } finally {
      await large.close();
    }
  });

  test('with menus: a click that arrives late does not close the menu again', async () => {
    const page = await browser.newPage();
    try {
      await page.exposeFunction('clickLate', () => page.mouse.click(20, 20));
      await page.setContent(`<div id="cover" style="position:fixed;inset:0;z-index:1"></div>
        <button aria-expanded="false" style="position:absolute;left:0;top:0;width:90px;height:40px">Menu</button>
        <nav id="m" hidden style="margin-top:60px;width:50px;overflow-wrap:anywhere">Accepted</nav>
        <script>document.querySelector('button').onclick = (event) => {
          m.hidden = !m.hidden;
          cover.remove();
          if (!event.isTrusted) clickLate();
        }</script>`);
      const findings = await findInMenus(page, 'about:blank', 360);
      assert.deepEqual(findings.map((f) => `${f.kind}: ${f.text}`), ['broken-word: Accepted']);
    } finally {
      await page.close();
    }
  });

  for (const [name, [, problems]] of Object.entries(opened)) {
    test(`with menus: ${name}`, async () => {
      const path = `/${encodeURIComponent(name)}`;
      assert.deepEqual(await kindsAt(path), []);
      assert.deepEqual(await kindsAt(path, browser, true), problems);
    });
  }
});
