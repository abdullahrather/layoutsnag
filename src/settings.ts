import { readFile } from 'node:fs/promises';
import type { Finding } from './browser.ts';
import { kindNames } from './report.ts';

export const settingsFile = 'layoutsnag.json';

/** A problem that is meant to be like that. Everything it says has to fit, and * stands for any text. */
export interface Exception {
  kind?: string;
  where?: string;
  text?: string;
  page?: string;
  reason?: string;
}

export interface SettingsFile {
  pages: string[];
  ignore: Exception[];
  /** Everything else, under the names of the options of the command. */
  options: Record<string, string | boolean>;
}

const parts = ['kind', 'where', 'text', 'page', 'reason'];

/** Reads the settings in the current folder, if there are any. */
export async function readSettings(known: Record<string, { type: 'string' | 'boolean' }>): Promise<SettingsFile> {
  const text = await readFile(settingsFile, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return '{}';
    throw error;
  });
  const wrong = (what: string) => new Error(`${settingsFile}: ${what}`);
  let content: Record<string, unknown>;
  try {
    content = JSON.parse(text);
  } catch (error) {
    throw wrong((error as Error).message);
  }
  if (!content || typeof content !== 'object' || Array.isArray(content)) throw wrong('Not an object.');
  const { pages = [], ignore = [], $schema: _, ...rest } = content;
  if (!Array.isArray(pages) || pages.some((page) => typeof page !== 'string')) throw wrong('"pages" is not a list of addresses.');
  if (!Array.isArray(ignore)) throw wrong('"ignore" is not a list.');
  for (const exception of ignore) {
    const names = exception && typeof exception === 'object' ? Object.keys(exception) : [];
    if (!names.some((name) => name !== 'reason') || names.some((name) => !parts.includes(name) || typeof exception[name] !== 'string'))
      throw wrong(`An exception needs "kind", "where", "text" or "page", and can have a "reason": ${JSON.stringify(exception)}`);
    if (exception.kind && !Object.hasOwn(kindNames, exception.kind)) throw wrong(`No such kind: ${exception.kind}. There are ${Object.keys(kindNames).join(', ')}.`);
  }
  const options: SettingsFile['options'] = {};
  for (const [name, value] of Object.entries(rest)) {
    const option = Object.hasOwn(known, name) ? known[name] : undefined;
    if (!option || name === 'help' || name === 'login') throw wrong(`No such setting: ${name}`);
    const plain = Array.isArray(value) ? value.join(',') : typeof value === 'number' ? String(value) : value;
    if (typeof plain !== option.type) throw wrong(`"${name}" has to be ${option.type === 'boolean' ? 'true or false' : 'a text, a number or a list'}.`);
    options[name] = plain as string | boolean;
  }
  return { pages, ignore, options };
}

const fits = (pattern: string | undefined, text: string) =>
  pattern === undefined || new RegExp(`^${pattern.split('*').map((part) => part.replace(/[\\^$.|?+()[\]{}]/g, '\\$&')).join('.*')}$`, 's').test(text);

/** Whether an exception is about this problem. A page is given as its address or as its path. */
export function isException({ kind, where, text, page }: Exception, finding: Pick<Finding, 'kind' | 'where' | 'text'>, url: string): boolean {
  const { pathname, search } = new URL(url);
  return fits(kind, finding.kind) && fits(where, finding.where) && fits(text, finding.text) && (fits(page, url) || fits(page, pathname + search));
}
