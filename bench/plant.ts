export const mistakes = ['off-the-screen', 'broken-word', 'cut-off-text', 'text-outside-box', 'overlapping-text', 'covered-control', 'control-off-screen', 'distorted-picture', 'missing-picture'] as const;
export type Mistake = (typeof mistakes)[number];
export interface Planted {
  where: string;
  text: string;
  box: { left: number; right: number; top: number; bottom: number };
}

/**
 * Breaks one place in the page it runs in, picked by chance, and gives back where. Runs in the browser, so it can't use
 * anything from outside. It doesn't share code with the checks on purpose: what it calls visible is what the browser
 * finds at that point, and it makes sure itself that the page is really broken there.
 */
export function plant([mistake, seed]: [Mistake, number]): Planted | undefined {
  let state = seed;
  const chance = () => ((state = (state * 48271) % 2147483647) / 2147483647);
  const height = (element: Element) => element.getBoundingClientRect().top + scrollY;
  const canBeSeen = (element: Element) => {
    scrollTo({ top: height(element) - innerHeight / 2, behavior: 'instant' });
    const box = element.getBoundingClientRect();
    const at = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    const seen = !!at && element.contains(at) && Number(getComputedStyle(element).opacity) > 0.5;
    scrollTo({ top: 0, behavior: 'instant' });
    return seen;
  };
  const widthOf = (element: Element, from = 0, to?: number) => {
    const range = document.createRange();
    range.setStart(element.firstChild!, from);
    range.setEnd(element.firstChild!, to ?? element.firstChild!.textContent!.length);
    return range.getBoundingClientRect().width;
  };
  /** Where the first line of the letters is, without the padding around them. */
  const firstLine = (element: Element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    return [...range.getClientRects()].find((r) => r.width > 4 && r.height > 4) ?? element.getBoundingClientRect();
  };
  const moves = (element: Element | null): boolean => !!element && (element.getAnimations().some((a) => a.playState === 'running') || moves(element.parentElement));
  // Where a page can be scrolled sideways already, moving one more thing there breaks nothing.
  if (/off-the-screen|control-off-screen/.test(mistake) && document.documentElement.scrollWidth > innerWidth + 2) return undefined;
  const candidates = [...document.body.querySelectorAll<HTMLElement>('*')].filter((e) => {
    if (e.childNodes.length !== 1 || e.firstChild!.nodeType !== 3 || e.closest('svg,script,style,noscript,pre,code,select,textarea')) return false;
    const box = e.getBoundingClientRect();
    return e.textContent!.trim().length >= 6 && box.width > 40 && box.height > 8 && box.left >= 0 && box.right <= innerWidth && box.top + scrollY >= 0;
  });
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(chance() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j]!, candidates[i]!];
  }

  const shuffled = <T,>(list: T[]) => list.map((item) => [chance(), item] as const).sort((a, b) => a[0] - b[0]).map(([, item]) => item);
  const done = (element: HTMLElement, restore: () => void): Planted => {
    const { left, right, top, bottom } = element.getBoundingClientRect();
    Object.assign(window, { planted: element, restore });
    const id = element.localName + (element.className ? `.${String(element.className).split(' ')[0]}` : '');
    return { where: id, text: (element.innerText || element.getAttribute('alt') || '').trim().slice(0, 60), box: { left: left + scrollX, right: right + scrollX, top: top + scrollY, bottom: bottom + scrollY } };
  };

  if (mistake === 'covered-control' || mistake === 'control-off-screen') {
    for (const element of shuffled([...document.querySelectorAll<HTMLElement>('a[href], button')]).slice(0, 60)) {
      const box = element.getBoundingClientRect();
      if (box.width < 20 || box.height < 14 || box.left < 0 || box.right > innerWidth || !canBeSeen(element) || moves(element)) continue;
      const before = element.style.cssText;
      if (mistake === 'covered-control') {
        // An empty layer that something forgot to remove.
        const layer = document.createElement('div');
        layer.style.cssText = `position:absolute;z-index:2147483000;left:${box.left + scrollX - 5}px;top:${box.top + scrollY - 5}px;width:${box.width + 10}px;height:${box.height + 10}px`;
        document.documentElement.append(layer);
        if (!canBeSeen(element)) return done(element, () => layer.remove());
        layer.remove();
      } else {
        if (getComputedStyle(element).position === 'fixed' || element.closest('[style*=fixed]')) continue;
        element.style.setProperty('position', 'relative', 'important');
        element.style.setProperty('left', `${innerWidth - box.left - box.width * 0.4}px`, 'important');
        const cut = (e: Element | null): boolean => !!e && e !== document.body && (getComputedStyle(e).overflowX !== 'visible' || cut(e.parentElement));
        const now = element.getBoundingClientRect();
        if (now.right > innerWidth + 6 && now.left < innerWidth - 6 && !cut(element.parentElement)) return done(element, () => (element.style.cssText = before));
        element.style.cssText = before;
      }
    }
    return undefined;
  }
  if (mistake === 'distorted-picture' || mistake === 'missing-picture') {
    for (const image of shuffled([...document.images]).slice(0, 60)) {
      const box = image.getBoundingClientRect();
      if (box.width < 40 || box.height < 40 || box.left < 0 || box.right > innerWidth || !image.naturalWidth || !canBeSeen(image) || moves(image)) continue;
      const before = image.style.cssText;
      if (mistake === 'distorted-picture') {
        // Drawings keep their shape in a box of another one.
        if (/svg/i.test(image.currentSrc)) continue;
        const height = (box.width / (image.naturalWidth / image.naturalHeight)) * 1.4;
        for (const [name, value] of Object.entries({ width: `${box.width}px`, height: `${height}px`, 'max-height': 'none', 'min-height': '0', 'object-fit': 'fill' })) image.style.setProperty(name, value, 'important');
        const now = image.getBoundingClientRect();
        if (Math.abs(now.height - height) < 2 && canBeSeen(image)) return done(image, () => (image.style.cssText = before));
        image.style.cssText = before;
      } else {
        const { src, srcset } = image;
        const sources = [...(image.closest('picture')?.querySelectorAll('source') ?? [])];
        sources.forEach((source) => source.remove());
        image.removeAttribute('srcset');
        image.src = 'data:image/png;base64,AAAA';
        return done(image, () => {
          image.before(...sources);
          if (srcset) image.srcset = srcset;
          image.src = src;
        });
      }
    }
    return undefined;
  }

  for (const element of candidates.slice(0, 40)) {
    if (!canBeSeen(element) || moves(element)) continue;
    const before = element.style.cssText;
    const set = (styles: Record<string, string>) => {
      for (const [name, value] of Object.entries(styles)) element.style.setProperty(name, value, 'important');
    };
    const text = element.textContent!;
    const free = { 'min-width': '0', 'max-width': 'none', flex: 'none', 'box-sizing': 'content-box' };
    let broken = false;
    if (mistake === 'off-the-screen') {
      // A good part of the text is past the right edge. If the page can't be scrolled sideways, that part is lost.
      set({ ...free, display: 'inline-block', 'white-space': 'nowrap', width: 'max-content' });
      const width = widthOf(element);
      set({ position: 'relative', left: `${innerWidth - width * 0.6 - element.getBoundingClientRect().left}px` });
      const cutBefore = (e: Element | null): boolean => !!e && e !== document.body && (getComputedStyle(e).overflowX !== 'visible' || cutBefore(e.parentElement));
      const line = firstLine(element);
      broken = width > 50 && line.right > innerWidth + 10 && line.left < innerWidth - 10 && !cutBefore(element);
    } else if (mistake === 'broken-word') {
      const word = /[A-Za-zÀ-ɏ]{7,20}/.exec(text);
      if (word) {
        const width = widthOf(element, word.index, word.index + word[0].length);
        set({ ...free, display: 'inline-block', width: `${width * 0.65}px`, 'white-space': 'normal', 'overflow-wrap': 'anywhere', 'word-break': 'normal', hyphens: 'manual' });
        const range = document.createRange();
        range.setStart(element.firstChild!, word.index);
        range.setEnd(element.firstChild!, word.index + word[0].length);
        broken = range.getClientRects().length > 1;
      }
    } else if (mistake === 'cut-off-text' || mistake === 'text-outside-box') {
      set({ ...free, display: 'inline-block', 'white-space': 'nowrap', width: 'max-content', 'text-overflow': 'clip' });
      const width = widthOf(element);
      const outside = mistake === 'text-outside-box';
      if (width < innerWidth * 0.9) {
        set({ width: `${width * 0.7}px`, overflow: outside ? 'visible' : 'hidden', ...(outside ? { 'background-color': 'rgb(200, 220, 240)' } : {}) });
        broken = widthOf(element) > element.getBoundingClientRect().width + 6;
      }
    } else {
      const box = firstLine(element);
      const other = candidates.find((o) => {
        const b = firstLine(o);
        return o !== element && !moves(o) && Math.abs(b.top - box.top) < 300 && Math.abs(b.top - box.top) > 12 && b.left < innerWidth - 60 && canBeSeen(o);
      });
      if (other && getComputedStyle(element).position === 'static') {
        const to = firstLine(other);
        set({ position: 'relative', left: `${to.left - box.left + 3}px`, top: `${to.top - box.top + 2}px`, background: 'none', 'z-index': '5' });
        // Both have to be there at the same point.
        scrollTo({ top: height(element) - innerHeight / 2, behavior: 'instant' });
        const b = firstLine(other);
        const there = document.elementsFromPoint(b.left + 12, b.top + b.height / 2);
        // Something solid between the two would hide the lower one.
        const between = there.slice(there.indexOf(element), there.indexOf(other));
        const solid = between.some((e) => !/, 0\)$/.test(getComputedStyle(e).backgroundColor) || getComputedStyle(e).backgroundImage !== 'none' || e.localName === 'img');
        broken = there.includes(element) && there.includes(other) && there.indexOf(element) < there.indexOf(other) && !solid;
        scrollTo({ top: 0, behavior: 'instant' });
      }
    }
    if (broken && canBeSeen(element)) {
      Object.assign(window, { planted: element });
      const { left, right, top, bottom } = element.getBoundingClientRect();
      const id = element.localName + (element.className ? `.${String(element.className).split(' ')[0]}` : '');
      (window as never as { restore: () => void }).restore = () => (element.style.cssText = before);
      return { where: id, text: text.trim().slice(0, 60), box: { left: left + scrollX, right: right + scrollX, top: top + scrollY, bottom: bottom + scrollY } };
    }
    element.style.cssText = before;
  }
  return undefined;
}
