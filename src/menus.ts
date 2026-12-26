/**
 * The buttons that open something on the same page: a menu, a dialog, a closed answer. Only those that say so, because a
 * click on any other button could send or change something. The browser gets this function as text, so it can't use
 * anything from outside itself. Returns what they say, or what screen readers are told.
 */
export function findOpeners(): string[] {
  const mark = '[aria-expanded=false], [aria-haspopup]:not([aria-haspopup=false], [aria-expanded=true]), [popovertarget], [command=show-modal], [command=show-popover], [command=toggle-popover], details:not([open]) > summary';
  const openers: Element[] = [];
  const kinds = new Map<string, number>();
  for (const element of document.querySelectorAll(mark)) {
    if (!element.matches('button, summary, [role=button], [role=tab], a') || !element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const link = element.closest('a[href]');
    if (link && !/^(#|javascript:)/.test(link.getAttribute('href')!) && link.getAttribute('role') !== 'button') continue;
    const box = element.getBoundingClientRect();
    if ((element as HTMLButtonElement).disabled || box.width < 4 || box.height < 4 || box.right <= 0 || box.left >= document.documentElement.clientWidth) continue;
    // Twenty questions with their answers are built alike. Three of them will do.
    const kind = `${element.localName}.${element.className} ${element.parentElement?.className}`;
    const alike = (kinds.get(kind) ?? 0) + 1;
    kinds.set(kind, alike);
    if (alike <= 3 && openers.length < 12) openers.push(element);
  }
  (window as unknown as { layoutsnagOpeners: Element[] }).layoutsnagOpeners = openers;
  return openers.map((element) =>
    ((element as HTMLElement).innerText || element.getAttribute('aria-label') || element.getAttribute('title') || '').trim().replace(/\s+/g, ' ').slice(0, 40),
  );
}

/** Everything that can be seen on the page, as far as boxes and styles tell. Kept in the page, to tell later what is new. */
export function rememberWhatIsShown() {
  const seen = new Set<Element>();
  const left = new Map<Element, { left: number; right: number; top: number; bottom: number } | undefined>();
  /** What the boxes around an element leave of it. */
  const leftBy = (element: Element | null): { left: number; right: number; top: number; bottom: number } | undefined => {
    if (!element || element === document.body || element === document.documentElement) return { left: 0, right: document.documentElement.clientWidth, top: -Infinity, bottom: Infinity };
    if (left.has(element)) return left.get(element);
    let area = leftBy(element.parentElement);
    const style = getComputedStyle(element);
    if (area && (style.overflowX !== 'visible' || style.overflowY !== 'visible')) {
      const box = element.getBoundingClientRect();
      area = { left: Math.max(area.left, box.left), right: Math.min(area.right, box.right), top: Math.max(area.top, box.top), bottom: Math.min(area.bottom, box.bottom) };
      if (area.right - area.left < 2 || area.bottom - area.top < 2) area = undefined;
    }
    left.set(element, area);
    return area;
  };
  for (const element of document.body.querySelectorAll('*')) {
    if (!element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const area = leftBy(element.parentElement);
    const box = element.getBoundingClientRect();
    if (area && box.width && box.height && box.right > area.left + 1 && box.left < area.right - 1 && box.bottom > area.top + 1 && box.top < area.bottom - 1) seen.add(element);
  }
  (window as unknown as { layoutsnagSeen: Set<Element> }).layoutsnagSeen = seen;
}

/** Which of the problems found last are at something that wasn't shown before. */
export function onlyNew(): boolean[] {
  const { layoutsnag, layoutsnagSeen } = window as unknown as { layoutsnag: Element[][]; layoutsnagSeen: Set<Element> };
  return layoutsnag.map(([element]) => !layoutsnagSeen.has(element!));
}

/** Waits until what a click brought up has stopped moving, but no longer than three seconds. */
export async function waitUntilStill() {
  const places = () => {
    let sum = 0;
    for (const element of document.body.querySelectorAll('*')) {
      const { x, y, width, height } = element.getBoundingClientRect();
      sum = (sum * 31 + x + y * 3 + width * 5 + height * 7) % 1e9;
    }
    return sum;
  };
  const pause = () => new Promise((resolve) => setTimeout(resolve, 150));
  await pause();
  for (let before = NaN, i = 0; i < 19; i++) {
    const now = places();
    if (now === before) return;
    before = now;
    await pause();
  }
}
