import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import type { Browser } from 'playwright-core';
import { checkPage, openBrowser, type BrowserName } from '../src/browser.ts';

const darkPage = '@media (prefers-color-scheme: dark) { body { background: #111; color: #eee } }';
const pages: Record<string, string> = {
  '/heading': `<style>${darkPage}</style><h1 style="color:#111">Our prices</h1><p>Easy to read</p>`,
  '/card': '<style>:root { color-scheme: light dark }</style><p style="background:#fff">Text in a white card</p>',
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
let server: Server;
let browser: Browser;
before(async () => {
  server = createServer((request, response) => {
    response.setHeader('content-type', 'text/html');
    response.end(`<!doctype html><meta name="viewport" content="width=device-width">${pages[request.url!] ?? ''}`);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  browser = await openBrowser(process.env.BROWSER as BrowserName);
});
after(async () => {
  await browser.close();
  server.close();
});

async function kindsAt(path: string, setUp = browser) {
  const { errors, findings } = await checkPage(setUp, `http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, [360]);
  assert.deepEqual(errors, []);
  assert.ok(findings.every((f) => f.picture));
  return findings.map((f) => `${f.kind}: ${f.text}`);
}

test('finds text that is lost in dark mode', async () => {
  assert.deepEqual(await kindsAt('/heading'), ['lost-in-dark: Our prices']);
  assert.deepEqual(await kindsAt('/card'), ['lost-in-dark: Text in a white card']);
});

for (const path of ['/both', '/light-only', '/painted-behind', '/while-loading', '/hidden']) {
  test(`leaves ${path} alone in dark mode`, async () => assert.deepEqual(await kindsAt(path), []));
}

test('finds what breaks with larger text', { skip: process.env.BROWSER === 'webkit' }, async () => {
  assert.deepEqual(await kindsAt('/button'), []);
  const large = await openBrowser(process.env.BROWSER as BrowserName, 200);
  try {
    assert.deepEqual(await kindsAt('/button', large), ['cut-off-text: Save all the changes now']);
  } finally {
    await large.close();
  }
});
