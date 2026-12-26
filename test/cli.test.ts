import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

const pages: Record<string, string> = {
  '/good': '<title>Good page</title><p>Hello</p>',
  '/robots': '<title>Just a moment...</title><p>One second</p>',
  '/bad': `<title>Bad &lt;img src=x&gt; page</title><div style="width:50px;overflow-wrap:anywhere">Accepted</div>
    <div style="width:700px">&lt;script&gt;alert(1)&lt;/script&gt;</div>`,
};
let server: Server;
let base: string;
let out: string;

before(async () => {
  server = createServer((request, response) => {
    const page = pages[request.url!];
    response.writeHead(page ? 200 : 403, { 'content-type': 'text/html' });
    response.end(`<!doctype html><meta name="viewport" content="width=device-width">${page ?? 'Are you a robot?'}`);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  out = await mkdtemp(join(tmpdir(), 'layoutsnag-'));
});
after(async () => {
  server.close();
  await rm(out, { recursive: true });
});

const run = (...args: string[]) =>
  new Promise<{ code: number; text: string }>((resolve) => {
    execFile(process.execPath, ['src/cli.ts', ...args], { env: { ...process.env, NO_COLOR: '1' } }, (error, stdout, stderr) =>
      resolve({ code: error ? Number(error.code) : 0, text: stdout + stderr }),
    );
  });

test('ends with 0 for a page without problems', async () => {
  const { code, text } = await run(`${base}/good`, '--out', join(out, 'good'));
  assert.equal(code, 0, text);
  assert.match(text, /Nothing found\./);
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

test('explains wrong input', async () => {
  for (const [args, message] of [
    [[], /Which page\?/],
    [['ftp://example.com'], /Not an address/],
    [['example.com', '--widths', '12'], /Not a list of widths/],
    [['example.com', '--wat'], /--wat/],
  ] as [string[], RegExp][]) {
    const { code, text } = await run(...args);
    assert.equal(code, 2);
    assert.match(text, message);
  }
});
