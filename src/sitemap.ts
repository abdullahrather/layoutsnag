import { gunzipSync } from 'node:zlib';

const maxFiles = 50;

export interface Site {
  pages: string[];
  /** How many pages the sitemap lists. */
  listed: number;
}

/** The pages a site lists in its sitemap, at or below the address. Of more than `limit`, a selection from the whole list.
 * A preview usually lists the addresses of the live site; with `live`, these count as its own. */
export async function pagesOfSite(address: string, limit: number, live?: string): Promise<Site> {
  const start = new URL(address);
  const queue = await sitemapsOf(start);
  const read = new Set<string>();
  const pages = new Set<string>();
  while (queue.length && read.size < maxFiles) {
    const file = queue.shift()!;
    if (read.has(file)) continue;
    read.add(file);
    // The sitemap of the live site doesn't know the pages that are new in this one.
    const own = toOwnHost(new URL(file), start, live)?.href;
    const xml = (own && own !== file ? await fetchText(own) : undefined) ?? (await fetchText(file));
    if (!xml) continue;
    const places = [...xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?\s*<\/loc>/g)].map((m) => m[1]!.replaceAll('&amp;', '&'));
    if (/<sitemapindex[\s>]/.test(xml)) queue.push(...places.filter((place) => URL.canParse(place)));
    else for (const place of places) {
      const page = onSite(place, start, live);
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
  // The usual name, and those that Astro and WordPress plugins give it.
  return named.length ? named : ['/sitemap.xml', '/sitemap-index.xml', '/sitemap_index.xml'].map((path) => new URL(path, start).href);
}

function onSite(place: string, start: URL, live?: string): string | undefined {
  if (!URL.canParse(place)) return;
  const page = toOwnHost(new URL(place), start, live);
  if (!page) return;
  const folder = start.pathname.replace(/\/$/, '');
  if (page.pathname !== folder && !page.pathname.startsWith(`${folder}/`)) return;
  return page.href;
}

/** The address on the host that is checked, or nothing if it belongs to another site. */
function toOwnHost(url: URL, start: URL, live?: string): URL | undefined {
  if (!/^https?:$/.test(url.protocol)) return undefined;
  if (sameHost(url, start)) return url;
  // A site that runs on this computer usually lists its public addresses.
  if ((live && sameHost(url, new URL(live))) || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(start.hostname)) return new URL(url.pathname + url.search, start);
  return undefined;
}

export function sameHost(a: URL, b: URL): boolean {
  return a.host.replace(/^www\./, '') === b.host.replace(/^www\./, '');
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
