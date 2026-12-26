import type { Page } from 'playwright-core';
import { lookAt } from './browser.ts';
import type { Kind } from './checks.ts';
import { isException, type Exception } from './settings.ts';

export type { Exception, Kind };

export interface LayoutProblem {
  kind: Kind;
  /** A short path to the element, to find it in the developer tools. */
  where: string;
  text: string;
  detail: string;
}

/** What is needed of a page, so that a page of an older or newer Playwright fits too. */
interface AnyPage {
  url(): string;
  evaluate(look: () => void): Promise<unknown>;
  screenshot(options?: { timeout?: number }): Promise<Uint8Array>;
}

/**
 * The broken places on a page as it is now, for tests with Playwright:
 *
 *     expect(await findLayoutProblems(page)).toEqual([]);
 */
export async function findLayoutProblems(anyPage: AnyPage, { ignore = [] }: { ignore?: Exception[] } = {}): Promise<LayoutProblem[]> {
  const page = anyPage as Page;
  const place = await page.evaluate(() => {
    const place = { left: scrollX, top: scrollY };
    scrollTo({ left: 0, top: 0, behavior: 'instant' });
    return place;
  });
  try {
    const problems = await lookAt(page);
    return problems.map(({ index, box, ...problem }) => problem).filter((problem) => !ignore.some((e) => isException(e, problem, page.url())));
  } finally {
    await page.evaluate((place) => scrollTo({ ...place, behavior: 'instant' }), place);
  }
}
