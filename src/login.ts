import { open, readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import type { BrowserContext } from 'playwright-core';
import { openBrowser, type BrowserName } from './browser.ts';

/** Cookies and stored values of a signed-in visitor, in the format of Playwright. */
export type Session = Awaited<ReturnType<BrowserContext['storageState']>>;

/** Opens a window for the user to sign in. The password goes to the website only; what comes back is the session. */
export async function signIn(url: string, name: BrowserName): Promise<Session> {
  const browser = await openBrowser(name, 100, false);
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const context = await browser.newContext({ viewport: null });
    const page = await context.newPage();
    const closed = new Promise<never>((_, reject) => {
      page.on('close', () => reject(new Error('The window was closed before you pressed Enter here.')));
    });
    const signedIn = async () => {
      await page.goto(url, { waitUntil: 'commit' }).catch(async (error) => {
        // A closed window ends the loading a moment before it is known to be closed.
        await new Promise((resolve) => setTimeout(resolve, 200));
        throw error;
      });
      await terminal.question('Sign in in the window that has just opened. Then press Enter here, with the window still open. ');
    };
    await Promise.race([closed, signedIn()]);
    return await context.storageState({ indexedDB: true });
  } finally {
    terminal.close();
    await browser.close();
  }
}

export async function readSession(file: string): Promise<Session> {
  try {
    const session = JSON.parse(await readFile(file, 'utf8')) as Session;
    if (Array.isArray(session.cookies) && Array.isArray(session.origins)) return session;
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
  throw new Error(`Not a session: ${file}. It has to be a file that --login or Playwright has saved.`);
}

/** Whoever has this file is signed in, so nobody else on this computer may read it. */
export async function saveSession(file: string, session: Session) {
  const handle = await open(file, 'w', 0o600);
  try {
    // The mode above is only for a new file.
    await handle.chmod(0o600);
    await handle.writeFile(JSON.stringify(session));
  } finally {
    await handle.close();
  }
}
