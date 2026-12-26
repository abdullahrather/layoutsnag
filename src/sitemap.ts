import { gunzipSync } from 'node:zlib';

const maxFiles = 50;

export interface Site {
  pages: string[];
  /** How many pages the sitemap lists. */
  listed: number;
}

/** The pages a site lists in its sitemap, at or below the address. Of more than `limit`, a selection from the whole list. */
export async function pagesOfSite(address: string, limit: number): Promise<Site> {
  const start = new URL(address);
  const queue = await sitemapsOf(start);
  const read = new Set<string>();
  const pages = new Set<string>();
  while (queue.length && read.size < maxFiles) {
    const file = queue.shift()!;
    if (read.has(file)) continue;
    read.add(file);
    const xml = await fetchText(file);
    if (!xml) continue;
    const places = [...xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?\s*<\/loc>/g)].map((m) => m[1]!.replaceAll('&amp;', '&'));
    if (/<sitemapindex[\s>]/.test(xml)) queue.push(...places.filter((place) => URL.canParse(place)));
    else for (const place of places) {
      const page = onSite(place, start);
      if (page) pages.add(page);
    }
  }
  const all = [...pages];
  const step = Math.max(1, all.length / limit);
  return { pages: all.filter((_, i) => Math.floor(i / step) !== Math.floor((i - 1) / step)), listed: all.length };
}

async function sitemapsOf(start: URL): Promise<string[]> {
  const robots = (await fetchText(new URL('/robots.txt', start).href)) ?? '';
  const named = [...robots.matchAll(/^\s*sitemap:\s*(\S+)/gim)].map((m) => m[1]!).filter((url) => URL.canParse(url));
  return [...named, new URL('/sitemap.xml', start).href].slice(0, named.length || 1);
}

function onSite(place: string, start: URL): string | undefined {
  if (!URL.canParse(place)) return;
  let page = new URL(place);
  if (!/^https?:$/.test(page.protocol)) return;
  const host = (url: URL) => url.host.replace(/^www\./, '');
  if (host(page) !== host(start)) {
    // A site that runs on this computer usually lists its public addresses.
    if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(start.hostname)) return;
    page = new URL(page.pathname + page.search, start);
  }
  const folder = start.pathname.replace(/\/$/, '');
  if (page.pathname !== folder && !page.pathname.startsWith(`${folder}/`)) return;
  return page.href;
}

async function fetchText(url: string): Promise<string | undefined> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    if (!response.ok) return;
    const bytes = Buffer.from(await response.arrayBuffer());
    return (bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : bytes).toString('utf8');
  } catch {
    return; // No sitemap at this address; the caller says so when none is left.
  }
}
