import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve as resolvePath } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { pagesOfSite } from '../src/sitemap.ts';

const pages: Record<string, string> = {
  '/good': '<title>Good page</title><p>Hello</p>',
  '/robots': '<title>Just a moment...</title><p>One second</p>',
  '/bad': `<title>Bad &lt;img src=x&gt; page</title><div style="width:50px;overflow-wrap:anywhere">Accepted</div>
    <div style="width:700px">&lt;script&gt;alert(1)&lt;/script&gt;</div>`,
  '/shop': '<title>Shop</title><nav style="width:50px;overflow-wrap:anywhere">Accepted</nav>',
  '/shop/a?x=1&y=2': '<title>A</title><nav style="width:50px;overflow-wrap:anywhere">Accepted</nav>',
  '/shop/b': '<title>B</title><p>Fine</p>',
  '/shopping': '<title>Not below the shop</title>',
  '/robots.txt': 'User-agent: *\nSitemap: http://HOST/index.xml',
  '/index.xml': '<sitemapindex><sitemap><loc>http://HOST/pages.xml</loc></sitemap></sitemapindex>',
  '/pages.xml': `<urlset>${['shop', 'shop/a?x=1&amp;y=2', 'shop/b', 'shopping'].map((p) => `<url><loc>https://shop.example/${p}</loc></url>`).join('')}
    <url><loc>file:///etc/passwd</loc></url></urlset>`,
  '/preview': '<html lang="en"><title>Preview</title><link rel="alternate" hreflang="de" href="http://live.example/de"><p>Hello</p>',
  '/en': `<html lang="en"><title>English</title><link rel="alternate" hreflang="de-DE" href="/de"><link rel="alternate" hreflang="fr" href="file:///etc/passwd"><p>Hello</p>`,
  '/slow': `<title>Slow</title><style>@font-face{font-family:Late;src:url(/never.woff2)}</style><img src="/never.png" alt="A picture" width="200" height="100">
    <div style="width:50px;overflow-wrap:anywhere;font-family:Late">Accepted</div>`,
  '/late': '<title>Late</title><div style="height:9000px"></div><figure style="display:table;width:1px"><img loading="lazy" src="/late.svg" alt=""><figcaption style="overflow-wrap:anywhere">Accepted</figcaption></figure>',
  '/fixed': 'FIXED<title>Fixed</title><div style="width:1000px">As wide as a small computer</div>',
  '/de': '<html lang="de"><title>Deutsch</title><p>Hallo</p>',
};
let server: Server;
let base: string;
let out: string;

before(async () => {
  server = createServer((request, response) => {
    const page = pages[request.url!];
    if (request.url!.startsWith('/never')) return;
    if (request.url === '/late.svg') {
      response.writeHead(200, { 'content-type': 'image/svg+xml' });
      setTimeout(() => response.end('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"/>'), 2000);
      return;
    }
    if (request.url === '/account') {
      const signedIn = /visitor=1/.test(request.headers.cookie ?? '');
      response.end(`<!doctype html><title>${signedIn ? 'Your account' : 'Sign in'}</title><p>Hello</p>`);
      return;
    }
    if (request.url === '/follows') {
      const language = request.headers['accept-language']!.slice(0, 2);
      response.end(`<!doctype html><html lang="${language === 'it' ? 'it' : 'en'}"><title>In ${language}</title>`);
      return;
    }
    if (/\.(txt|xml)$/.test(request.url!) && page) {
      response.end(page.replaceAll('HOST', request.headers.host!));
      return;
    }
    response.writeHead(page ? 200 : 403, { 'content-type': 'text/html' });
    const width = page?.startsWith('FIXED') ? '1024' : 'device-width';
    response.end(`<!doctype html><meta name="viewport" content="width=${width}">${page?.replace('FIXED', '') ?? 'Are you a robot?'}`);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  out = await mkdtemp(join(tmpdir(), 'layoutsnag-'));
});
after(async () => {
  server.close();
  server.closeAllConnections();
  await rm(out, { recursive: true });
});

const run = (...args: string[]) => runIn('.', ...args);
const runIn = (cwd: string, ...args: string[]) => runWith({}, cwd, ...args);
const runWith = (env: Record<string, string>, cwd: string, ...args: string[]) =>
  new Promise<{ code: number; text: string }>((resolve) => {
    execFile(process.execPath, [resolvePath('src/cli.ts'), ...(process.env.BROWSER ? ['--browser', process.env.BROWSER] : []), ...args], { cwd, env: { ...process.env, NO_COLOR: '1', ...env } }, (error, stdout, stderr) =>
      resolve({ code: error ? Number(error.code) : 0, text: stdout + stderr }),
    );
  });

// Every test has a folder of its own, so they can run at the same time.
describe('the command', { concurrency: 3 }, () => {
  test('ends with 0 for a page without problems', async () => {
    const { code, text } = await run(`${base}/good`, '--out', join(out, 'good'));
    assert.equal(code, 0, text);
    assert.match(text, /Nothing found\./);
  });

  test('links to the report the way Windows knows it when it runs in Ubuntu there', { skip: process.platform === 'win32' }, async () => {
    const tools = join(out, 'tools');
    await mkdir(tools);
    await writeFile(join(tools, 'wslpath'), String.raw`#!/bin/sh
printf '%s\n' '\\wsl.localhost\Ubuntu\home\ada\my report\index.html'
`, { mode: 0o755 });
    const env = { WSL_DISTRO_NAME: 'Ubuntu', PATH: `${tools}:${process.env.PATH}` };
    const { text } = await runWith(env, '.', `${base}/good`, '--widths', '800', '--out', join(out, 'wsl'));
    assert.match(text, /Report: file:\/\/wsl\.localhost\/Ubuntu\/home\/ada\/my%20report\/index\.html/);
    const without = await runWith({ WSL_DISTRO_NAME: '' }, '.', `${base}/good`, '--widths', '800', '--out', join(out, 'no-wsl'));
    assert.match(without.text, /Report: file:\/\/\/.*\/no-wsl\/index\.html/);
  });

  test('says in the report which text size was used', { skip: process.env.BROWSER === 'webkit' }, async () => {
    await run(`${base}/good`, '--widths', '800', '--text-size', '200', '--out', join(out, 'large'));
    assert.match(await readFile(join(out, 'large', 'index.html'), 'utf8'), /1 page at 800 px with text at 200 % in (Chromium|Firefox)/);
  });

  test('ends with 1 and writes a report with pictures', async () => {
    const { code, text } = await run(`${base}/bad`, '--widths', '360,1280', '--out', join(out, 'bad'));
    assert.equal(code, 1, text);
    assert.match(text, /Word broken in the middle at 360, 1280 px/);
    assert.match(text, /Page scrolls sideways at 360 px/);
    assert.match(text, /2 problems on 1 page\./);
    const report = await readFile(join(out, 'bad', 'index.html'), 'utf8');
    assert.equal(report.match(/data:image\/png;base64,.{100}/g)?.length, 2);
    // What a page says must stay text in the report.
    assert.ok(!report.includes('<script'));
    assert.ok(!report.includes('<img src=x'));
  });

  test('checks a page although one of its files never arrives, and does not call that picture missing', async () => {
    const { code, text } = await run(`${base}/slow`, '--widths', '360', '--out', join(out, 'slow'));
    assert.equal(code, 1, text);
    assert.match(text, /Word broken in the middle/);
    assert.doesNotMatch(text, /[Pp]icture/);
  });

  test('waits for pictures that only load when they come into view', async () => {
    const { code, text } = await run(`${base}/late`, '--widths', '360', '--out', join(out, 'late'));
    assert.equal(code, 0, text);
  });

  test('shows a page that asks for a fixed width the way phones and tablets do', async () => {
    const { code, text } = await run(`${base}/fixed`, '--widths', '360,768', '--out', join(out, 'fixed'));
    assert.equal(code, 0, text);
  });

  test('ends with 2 when the server turns it away', async () => {
    const { code, text } = await run(`${base}/closed`, `${base}/good`, '--widths', '800', '--out', join(out, 'closed'));
    assert.equal(code, 2, text);
    assert.match(text, /Not checked at 800 px: The server answered 403\./);
    assert.match(text, /Nothing found\./); // and goes on with the other page
  });

  test('does not call a check for robots a clean page', async () => {
    const { code, text } = await run(`${base}/robots`, '--widths', '800', '--out', join(out, 'robots'));
    assert.equal(code, 2, text);
    assert.match(text, /check for robots/);
    assert.doesNotMatch(text, /Nothing found/);
  });

  test('checks the pages of a sitemap below the address, and tells the same problem once', async () => {
    const { code, text } = await run(`${base}/shop`, '--site', '--widths', '800', '--out', join(out, 'site'));
    assert.equal(code, 1, text);
    assert.match(text, /lists 3 pages\./);
    assert.match(text, /shop\/a\?x=1&y=2 {2}A\n {2}1 problem that an earlier page has too\./);
    assert.match(text, /1 problem on 3 pages\./);
    const report = await readFile(join(out, 'site', 'index.html'), 'utf8');
    assert.match(report, /Also on 1 other page</);
    assert.match(report, />1 problem that an earlier page has too\.</);
    assert.equal(report.match(/>Nothing found\.</g)?.length, 1); // only /shop/b is clean
  });

  test('takes pages from the whole sitemap when there are too many', async () => {
    const { text } = await run(base, '--site', '--limit', '2', '--widths', '800', '--out', join(out, 'limit'));
    assert.match(text, /lists 4 pages\. Checking 2 of them/);
    assert.match(text, /\/shop {2}Shop/);
    assert.match(text, /\/shop\/b {2}B/);
  });

  test('finds a sitemap by the name that Astro gives it', async () => {
    const astro = createServer((request, response) => {
      const address = `http://${request.headers.host}`;
      if (request.url === '/sitemap-index.xml') response.end(`<sitemapindex><sitemap><loc>${address}/sitemap-0.xml</loc></sitemap></sitemapindex>`);
      else if (request.url === '/sitemap-0.xml') response.end(`<urlset><url><loc>${address}/guide/</loc></url></urlset>`);
      else response.writeHead(404).end();
    });
    await new Promise<void>((resolve) => astro.listen(0, '127.0.0.1', resolve));
    const address = `http://127.0.0.1:${(astro.address() as AddressInfo).port}`;
    try {
      assert.deepEqual((await pagesOfSite(address, 5)).pages, [`${address}/guide/`]);
    } finally {
      astro.close();
    }
  });

  test('reads the sitemap of a site on this computer, although it names the public address', async () => {
    const files: Record<string, string> = {
      '/robots.txt': 'Sitemap: https://live.example/index.xml',
      '/index.xml': '<sitemapindex><sitemap><loc>https://live.example/pages.xml</loc></sitemap></sitemapindex>',
      '/pages.xml': '<urlset><url><loc>https://live.example/new-page</loc></url></urlset>',
    };
    const local = createServer((request, response) => {
      if (!files[request.url!]) response.writeHead(404);
      response.end(files[request.url!]);
    });
    await new Promise<void>((resolve) => local.listen(0, '127.0.0.1', resolve));
    const address = `http://127.0.0.1:${(local.address() as AddressInfo).port}`;
    try {
      assert.deepEqual((await pagesOfSite(address, 5)).pages, [`${address}/new-page`]);
    } finally {
      local.close();
    }
  });

  test('says when there is no sitemap', async () => {
    const { code, text } = await run(`${base}/nowhere`, '--site');
    assert.equal(code, 2);
    assert.match(text, /No sitemap with pages at or below/);
  });

  test('finds the page in other languages', async () => {
    const { code, text } = await run(`${base}/en`, `${base}/follows`, '--languages', 'de,it,fr', '--widths', '800', '--out', join(out, 'languages'));
    assert.equal(code, 2, text);
    assert.match(text, /\/de \(de\) {2}Deutsch\n {2}Nothing found/); // linked
    assert.match(text, /\/follows \(it\) {2}In it\n {2}Nothing found/); // follows the browser
    assert.match(text, /\/follows \(de\)\n {2}Not checked at 800 px: No version in “de” found: the page is in “en”/);
    assert.match(text, /\/en \(fr\)\n {2}Not checked/); // a link to a file is not followed
    assert.doesNotMatch(text, /passwd/);
  });

  test('leaves out what the page to compare with has too', async () => {
    // Another server with the page as it was: the word is broken there already, the wide box is new.
    const old = createServer((request, response) => {
      response.writeHead(request.url === '/bad' ? 200 : 404, { 'content-type': 'text/html' });
      response.end('<!doctype html><meta name="viewport" content="width=device-width"><div style="width:50px;overflow-wrap:anywhere">Accepted</div>');
    });
    await new Promise<void>((resolve) => old.listen(0, '127.0.0.1', resolve));
    const address = `127.0.0.1:${(old.address() as AddressInfo).port}`;
    try {
      const { code, text } = await run(`${base}/bad`, `${base}/shop`, '--compare', address, '--widths', '360', '--out', join(out, 'compare'));
      assert.equal(code, 1, text);
      assert.match(text, /Page scrolls sideways/);
      assert.match(text, /\/shop {2}Shop\n {2}Not compared, so old problems are among these: The server answered 404\.\n {2}Word broken/);
      assert.match(text, /2 new problems on 2 pages\./);
    } finally {
      old.close();
    }
  });

  test('stays on the preview when its links lead to the live site', async () => {
    const { text } = await run(`${base}/preview`, '--compare', 'http://live.example', '--languages', 'de', '--widths', '360', '--out', join(out, 'preview'));
    assert.match(text, /127\.0\.0\.1:\d+\/de \(de\) {2}Deutsch/);
    const { pages } = await pagesOfSite(`http://${base}/shop/b`, 9, 'https://shop.example');
    assert.deepEqual(pages, [`http://${base}/shop/b`]);
  });

  test('checks a page as somebody who is signed in', async () => {
    const file = join(out, 'session.json');
    const cookie = { name: 'visitor', value: '1', domain: '127.0.0.1', path: '/', expires: -1, httpOnly: true, secure: false, sameSite: 'Lax' };
    await writeFile(file, JSON.stringify({ cookies: [cookie], origins: [] }));
    const { code, text } = await run(`${base}/account`, '--session', file, '--widths', '800', '--out', join(out, 'account'));
    assert.equal(code, 0, text);
    assert.match(text, /Your account/);
    assert.match((await run(`${base}/account`, '--widths', '800', '--out', join(out, 'account'))).text, /Sign in/);

    await writeFile(file, 'visitor=1');
    const wrong = await run(`${base}/account`, '--session', file);
    assert.equal(wrong.code, 2);
    assert.match(wrong.text, /Not a session/);
    assert.doesNotMatch(wrong.text, /visitor=1/);
  });

  test('takes pages, options and exceptions from layoutsnag.json', async () => {
    const folder = await mkdtemp(join(out, 'settings-'));
    const settings = (content: object) => writeFile(join(folder, 'layoutsnag.json'), JSON.stringify(content));
    await settings({
      pages: [`${base}/bad`],
      widths: [360],
      ignore: [{ kind: 'broken-word', text: 'Accept*', page: '/b*', reason: 'Meant to be' }, { where: 'nav.old' }],
    });
    const { code, text } = await runIn(folder);
    assert.equal(code, 1, text);
    assert.match(text, /Page scrolls sideways at 360 px/);
    assert.match(text, /1 problem left out/);
    assert.match(text, /1 problem on 1 page\./);
    assert.match(text, /Nothing fits this exception in layoutsnag\.json: \{"where":"nav\.old"\}/);
    const { widths, pages } = JSON.parse(await readFile(join(folder, 'layoutsnag-report', 'results.json'), 'utf8'));
    assert.deepEqual(widths, [360]);
    assert.equal(pages[0].ignored, 1);
    assert.deepEqual(pages[0].problems.map((p: object) => Object.keys(p).sort()), [['alsoOn', 'detail', 'kind', 'text', 'where', 'widths']]);

    // What is typed goes first.
    assert.match((await runIn(folder, `${base}/good`, '--widths', '800')).text, /\/good {2}Good page\n {2}Nothing found\.\n\n0 problems on 1 page\. Report/);

    for (const [wrong, message] of [
      [{ width: [360] }, /No such setting: width/],
      [{ site: 'yes' }, /"site" has to be true or false/],
      [{ ignore: [{ reason: 'All of it' }] }, /An exception needs/],
      [{ ignore: [{ kind: 'ugly' }] }, /No such kind: ugly/],
    ] as [object, RegExp][]) {
      await settings(wrong);
      const { code, text } = await runIn(folder, `${base}/good`);
      assert.equal(code, 2);
      assert.match(text, message);
    }
  });

  test('explains wrong input', async () => {
    for (const [args, message] of [
      [[], /Which page\?/],
      [['ftp://example.com'], /Not an address/],
      [['example.com', '--widths', '12'], /Not a list of widths/],
      [['example.com', '--languages', 'german!'], /Not a list of languages/],
      [['example.com', '--limit', '0'], /Not a number of pages/],
      [['example.com', '--text-size', 'big'], /Not a text size/],
      [['example.com', '--login'], /needs a terminal/],
      [['example.com', '--browser', 'lynx'], /Not one of chromium, firefox, webkit/],
      [['example.com', '--browser', 'webkit', '--text-size', '200'], /can only be set in/],
      [['example.com', '--wat'], /--wat/],
    ] as [string[], RegExp][]) {
      const { code, text } = await run(...args);
      assert.equal(code, 2);
      assert.match(text, message);
    }
  });
});
