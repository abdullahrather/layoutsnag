import assert from 'node:assert/strict';
import { chmod, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import * as playwright from 'playwright-core';
import type { BrowserName } from '../src/browser.ts';
import { readSession, saveSession, signIn } from '../src/login.ts';

test('keeps a session to its owner, in a file that was there before too', { skip: process.platform === 'win32' }, async () => {
  const folder = await mkdtemp(join(tmpdir(), 'layoutsnag-'));
  try {
    const file = join(folder, 'session.json');
    await writeFile(file, 'something longer than the session that comes after it');
    await chmod(file, 0o644);
    await saveSession(file, { cookies: [], origins: [] });
    assert.equal((await stat(file)).mode & 0o777, 0o600);
    assert.deepEqual(await readSession(file), { cookies: [], origins: [] });
  } finally {
    await rm(folder, { recursive: true });
  }
});

test('says so when the window is closed before the page is there', async () => {
  const name = (process.env.BROWSER ?? 'chromium') as BrowserName;
  const { launch } = playwright[name];
  let browser: playwright.Browser;
  // CI has no screen for a window.
  playwright[name].launch = async (options) => (browser = await launch.call(playwright[name], { ...options, headless: true }));
  const server = createServer(() => void browser.contexts()[0]!.pages()[0]!.close());
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await assert.rejects(signIn(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`, name), /The window was closed/);
  } finally {
    playwright[name].launch = launch;
    server.closeAllConnections();
    server.close();
  }
});
