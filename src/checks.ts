export type Kind =
  | 'sideways-scroll'
  | 'broken-word'
  | 'cut-off-text'
  | 'text-outside-box'
  | 'overlapping-text'
  | 'covered-control'
  | 'control-off-screen'
  | 'distorted-picture'
  | 'missing-picture'
  | 'lost-in-dark';

export interface Problem {
  kind: Kind;
  /** A short path to the element, to find it in the developer tools. */
  where: string;
  text: string;
  detail: string;
  /** Where it is on the page, in CSS pixels. */
  box: { x: number; y: number; width: number; height: number };
}

/**
 * Looks for broken layout in the page it runs in. The browser gets this function as text, so it can't
 * use anything from outside itself. Expects the page to be scrolled to the top.
 */
export function findProblems(): Problem[] {
  type Edges = { left: number; right: number; top: number; bottom: number };
  type Piece = { node: Text; element: Element; rects: DOMRect[] };

  const root = document.documentElement;
  const screenWidth = root.clientWidth;
  const problems: Problem[] = [];

  const styles = new Map<Element, CSSStyleDeclaration>();
  const css = (element: Element) => {
    let style = styles.get(element);
    if (!style) styles.set(element, (style = getComputedStyle(element)));
    return style;
  };

  /** The element and everything around it, through shadow roots too. */
  const upwards = (element: Element) => {
    const path: Element[] = [];
    for (let e: Element | undefined = element; e; ) {
      path.push(e);
      const outside: Node = e.getRootNode();
      e = e.parentElement ?? (outside instanceof ShadowRoot ? outside.host : undefined);
    }
    return path;
  };
  /** The boxes around an element that could cut it off: the page itself and inline elements can't. */
  const boxesAround = (element: Element) =>
    upwards(element).filter((e) => e !== root && e !== document.body && !/^(inline|contents)$/.test(css(e).display));

  const cuts = (overflow: string) => /hidden|clip/.test(overflow);
  const scrolls = (overflow: string) => /auto|scroll/.test(overflow);

  const isShown = (element: Element, decoration = false) => {
    if (!element.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true })) return false;
    return upwards(element).every((e) => {
      const style = css(e);
      const { width, height } = e.getBoundingClientRect();
      // The usual ways to keep a text for screen readers only, or to put a picture in its place.
      if (/inset\((50|100)%/.test(style.clipPath)) return false;
      if (style.clip !== 'auto' && /absolute|fixed/.test(style.position)) return false;
      if (style.overflow !== 'visible' && (width <= 2 || height <= 2) && e !== document.body && e !== root) return false;
      const indent = Math.abs(parseFloat(style.textIndent));
      if (indent > (style.textIndent.endsWith('%') ? 60 : Math.max(width * 0.9, 100))) return false;
      return decoration || (e.getAttribute('aria-hidden') !== 'true' && !(e as HTMLElement).inert);
    });
  };
  // What changes its colour stays where it is; everything else that is animated may be on its way.
  const onlyColours = /^(offset|computedOffset|easing|composite)$|color|background|shadow|outline|fill|stroke|filter/i;
  const isMoving = (element: Element) =>
    upwards(element).some((e) =>
      e.getAnimations().some(({ playState, effect }) => {
        const frames = effect instanceof KeyframeEffect ? effect.getKeyframes() : [];
        return playState === 'running' && !(frames.length && frames.every((frame) => Object.keys(frame).every((name) => onlyColours.test(name))));
      }),
    );
  const pinnedBy = (element: Element) => upwards(element).find((e) => /fixed|sticky/.test(css(e).position));

  /** What is left of an area after the boxes around it have cut it off. */
  const visiblePart = (element: Element, area: Edges): Edges | undefined => {
    const left = { left: area.left, right: area.right, top: area.top, bottom: area.bottom };
    for (const e of boxesAround(element)) {
      const style = css(e);
      const box = e.getBoundingClientRect();
      if (style.overflowX !== 'visible') {
        left.left = Math.max(left.left, box.left);
        left.right = Math.min(left.right, box.right);
      }
      if (style.overflowY !== 'visible') {
        left.top = Math.max(left.top, box.top);
        left.bottom = Math.min(left.bottom, box.bottom);
      }
    }
    return left.right - left.left > 1 && left.bottom - left.top > 1 ? left : undefined;
  };
  const around = (areas: Edges[]): Edges => ({
    left: Math.min(...areas.map((a) => a.left)),
    right: Math.max(...areas.map((a) => a.right)),
    top: Math.min(...areas.map((a) => a.top)),
    bottom: Math.max(...areas.map((a) => a.bottom)),
  });

  const pathTo = (element: Element) => {
    const parts: string[] = [];
    for (let e: Element | null = element; e && e !== document.body && parts.length < 4; e = e.parentElement) {
      if (e.id && !/\d{3,}/.test(e.id)) {
        parts.unshift(`#${e.id}`);
        break;
      }
      const name = [...e.classList].find((c) => /^[a-z][\w-]{2,30}$/i.test(c));
      parts.unshift(e.localName + (name ? `.${name}` : ''));
    }
    return parts.join(' > ');
  };
  const short = (text: string, length = 80) => {
    const line = text.trim().replace(/\s+/g, ' ');
    return line.length > length ? `${line.slice(0, length - 1)}…` : line;
  };
  // The elements of each problem, for whoever looks at the page after this.
  const involved: Element[][] = ((window as unknown as { layoutsnag: Element[][] }).layoutsnag = []);
  const report = (kind: Kind, element: Element, area: Edges, text: string, detail: string, other?: Element) => {
    involved.push(other ? [element, other] : [element]);
    problems.push({
      kind,
      where: pathTo(element),
      text: short(text),
      detail,
      box: { x: area.left + scrollX, y: area.top + scrollY, width: area.right - area.left, height: area.bottom - area.top },
    });
  };

  // The page scrolls sideways: name the outermost element that is too wide.
  const extra = root.scrollWidth - screenWidth;
  // Pages in Arabic or Hebrew grow to the left.
  const toLeft = css(root).direction === 'rtl' || css(document.body).direction === 'rtl';
  const past = (area: Edges) => (toLeft ? -area.left : area.right - screenWidth);
  const canScroll = () => {
    scrollTo({ left: toLeft ? -extra : extra, behavior: 'instant' });
    const moved = Math.max(Math.abs(scrollX), Math.abs(visualViewport?.pageLeft ?? 0));
    scrollTo({ top: 0, left: 0, behavior: 'instant' });
    // A phone may zoom out until the whole page fits, which makes everything on it small.
    return moved > 2 || innerWidth > screenWidth + 2;
  };
  if (extra > 2 && ![root, document.body].some((e) => cuts(css(e).overflowX)) && canScroll()) {
    let widest: { element: Element; area: Edges; shown: boolean } | undefined;
    for (const element of document.body.querySelectorAll('*')) {
      const box = element.getBoundingClientRect();
      if (past(box) <= 2 || !box.width || !box.height || css(element).position === 'fixed') continue;
      const area = visiblePart(element, box);
      if (!area || past(area) <= 2) continue;
      // A closed menu can be what makes the page wide, but something that can be seen is the better one to name.
      const shown = element.checkVisibility({ opacityProperty: true, visibilityProperty: true });
      if (!widest || (shown && !widest.shown) || (shown === widest.shown && past(area) > past(widest.area) + 1)) widest = { element, area, shown };
    }
    if (widest) {
      const text = widest.element instanceof HTMLElement ? widest.element.innerText : '';
      report('sideways-scroll', widest.element, widest.area, text, `The page is ${extra}px wider than the screen.`);
    }
  }

  const pieces: Piece[] = [];
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const node = texts.currentNode as Text;
    const element = node.parentElement;
    if (!element || !node.data.trim() || element.closest('script,style,noscript,template,option,textarea,svg,[contenteditable=true]')) continue;
    if (!isShown(element) || isMoving(element)) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    // Links that wait outside the page until the keyboard gets to them can't be seen there.
    const rects = [...range.getClientRects()].filter((r) => r.width > 1 && r.height > 1 && r.right > 0 && r.bottom + scrollY > 0);
    if (rects.length) pieces.push({ node, element, rects });
  }

  const letter = (node: Text, index: number) => {
    const range = document.createRange();
    range.setStart(node, index);
    range.setEnd(node, index + 1);
    return range.getBoundingClientRect();
  };
  const findBrokenWord = ({ node, element, rects }: Piece) => {
    const style = css(element);
    if (rects.length < 2 || style.hyphens === 'auto' || !style.writingMode.startsWith('horizontal') || element.closest('pre,code,kbd,samp')) return;
    // Longer "words" are usually keys or addresses, which have to break somewhere.
    // Not for scripts without spaces, such as Chinese or Thai: they may break between any two signs or by a dictionary.
    for (const match of node.data.matchAll(/(?:(?=\p{L}|\p{M})[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Hebrew}\p{Script=Arabic}\p{M}]){4,24}/gu)) {
      const [word] = match;
      const end = match.index + word.length;
      const before = /\S*$/.exec(node.data.slice(0, match.index))![0];
      const after = /^\S*/.exec(node.data.slice(end))![0];
      if (/[\w@/\\._-]$/.test(before) || /^([\w@/\\_-]|\.\w)/.test(after)) {
        // Words joined by a hyphen are still words, unless they are part of an address or a name in code.
        if (!/^[^\p{L}]*\p{L}+(-\p{L}+){1,2}[^\p{L}]*$/u.test(before + word + after)) continue;
      }
      const first = letter(node, match.index);
      const last = letter(node, end - 1);
      const nextLine = first.top + first.height * 0.6;
      if (!first.height || !last.height || last.top < nextLine) continue;
      if (!visiblePart(element, first) || !visiblePart(element, last)) continue;
      let cut = 1;
      while (letter(node, match.index + cut).top < nextLine) cut++;
      const parts = [...word].map((_, i) => letter(node, match.index + i));
      report('broken-word', element, around(parts), word, `“${word.slice(0, cut)}/${word.slice(cut)}”`);
      return;
    }
  };

  /** Whether an element is, or is in, one of a row of things that goes on past the edges: a slider or a ticker. */
  const isInRow = (inside: Element[], line: DOMRect, edges: { left: number; right: number }) =>
    inside.some(
      (e) =>
        /slide|swiper|carousel|slick|splide|marquee|ticker/i.test(e.getAttribute('class') ?? '') ||
        [e.previousElementSibling, e.nextElementSibling].some((next) => {
          const box = next?.getBoundingClientRect();
          return box && box.width > 0 && box.top < line.bottom && box.bottom > line.top && (box.left >= edges.right || box.right <= edges.left);
        }),
    );

  // One box is reported once, however many texts it holds.
  const reported = new Set<Element>();
  const findCutOffText = ({ node, element, rects }: Piece) => {
    if (!/[\p{L}\p{N}]/u.test(node.data)) return;
    const text = around(rects);
    for (const e of boxesAround(element)) {
      const style = css(e);
      if (scrolls(style.overflowX) || scrolls(style.overflowY)) return;
      if (!cuts(style.overflowX) && !cuts(style.overflowY)) continue;
      const box = e.getBoundingClientRect();
      const onlyThisText = e.textContent?.trim() === node.data.trim();
      const shortens = style.textOverflow === 'ellipsis' || style.webkitLineClamp !== 'none' || /gradient/.test(style.maskImage);
      if (!shortens && !reported.has(e)) {
        const tooWide = e.scrollWidth > e.clientWidth + 3;
        const tooHigh = e.scrollHeight > e.clientHeight + rects[0]!.height;
        const atSide = Math.max(text.right - box.right, box.left - text.left);
        const visible = Math.min(text.right, box.right) - Math.max(text.left, box.left);
        // Sliders cut off whole slides, and pictures of an app show only a corner of it, both on purpose.
        const path = upwards(element);
        const onPurpose = !onlyThisText && (e.scrollWidth > box.width * 1.6 || (tooWide && tooHigh) || isInRow(path.slice(0, path.indexOf(e)), rects[0]!, box));
        const halfLine = rects.find((r) => r.top >= box.top - 2 && r.top < box.bottom - 2 && r.bottom > box.bottom + r.height * 0.3);
        if (cuts(style.overflowX) && atSide > 3 && visible > 8 && !onPurpose) {
          reported.add(e);
          report('cut-off-text', element, box, node.data, `${Math.round(atSide)}px are hidden at the side.`);
        } else if (cuts(style.overflowY) && halfLine && box.height < halfLine.height * 1.6 + 40) {
          reported.add(e);
          report('cut-off-text', element, box, node.data, `${Math.round(halfLine.bottom - box.bottom)}px are hidden below.`);
        }
      }
      return;
    }
  };

  // A page that can't be scrolled sideways loses whatever is past the edge of the screen.
  const pageCuts = [root, document.body].some((e) => cuts(css(e).overflowX));
  const isFixed = (element: Element) => upwards(element).some((e) => css(e).position === 'fixed');
  /** How much of a place nobody can get into view. Other pages can be scrolled to it, but only towards the end of the line, and what is fixed never moves. */
  const lostAtEdge = (element: Element, rect: Edges) => {
    if (pageCuts || isFixed(element)) return Math.max(rect.right - screenWidth, -rect.left);
    return toLeft ? rect.right - screenWidth : -rect.left;
  };
  const findTextPastScreen = ({ node, element, rects }: Piece) => {
    if (!/[\p{L}\p{N}]/u.test(node.data) || upwards(element).some((e) => reported.has(e)) || boxesAround(element).some((e) => css(e).overflowX !== 'visible')) return;
    for (const rect of rects) {
      const hidden = lostAtEdge(element, rect);
      const visible = Math.min(rect.right, screenWidth) - Math.max(rect.left, 0);
      if (hidden < 4 || visible < 8) continue;
      if (isInRow(upwards(element).filter((e) => e !== document.body && e !== root), rect, { left: 0, right: screenWidth })) return;
      reported.add(element);
      report('cut-off-text', element, around([{ left: Math.max(rect.left, 0), right: Math.min(rect.right, screenWidth), top: rect.top, bottom: rect.bottom }]), node.data, `${Math.round(hidden)}px are past the edge of the screen.`);
      return;
    }
  };

  const isTransparent = (colour: string) => /^rgba\(.*, 0\)$|\/ 0\)$/.test(colour);
  const isPainted = (style: CSSStyleDeclaration) =>
    !isTransparent(style.backgroundColor) ||
    (parseFloat(style.borderLeftWidth) > 0 && parseFloat(style.borderRightWidth) > 0 && !isTransparent(style.borderRightColor));
  const findTextOutsideBox = ({ node, element, rects }: Piece) => {
    const text = around(rects);
    for (const e of boxesAround(element)) {
      const style = css(e);
      if (style.overflowX !== 'visible') return;
      if (isPainted(style)) {
        const box = e.getBoundingClientRect();
        const outside = Math.max(text.right - box.right, box.left - text.left);
        const touches = Math.min(text.right, box.right) > Math.max(text.left, box.left);
        if (outside > 3 && touches && box.width > 20 && !reported.has(e)) {
          reported.add(e);
          report('text-outside-box', element, around([box, { ...text, top: box.top, bottom: box.bottom }]), node.data, `${Math.round(outside)}px stick out of the box.`);
        }
        return;
      }
      if (style.position === 'absolute') return;
    }
  };

  const findOverlaps = () => {
    const lines = pieces
      .flatMap(({ node, element, rects }) => {
        const pinned = pinnedBy(element);
        return rects.flatMap((rect) => {
          const area = visiblePart(element, rect);
          return area ? [{ node, element, area, pinned }] : [];
        });
      })
      .sort((a, b) => a.area.top - b.area.top);
    const seen = new Set<string>();
    for (const [index, a] of lines.entries()) {
      for (let j = index + 1; j < lines.length && lines[j]!.area.top < a.area.bottom; j++) {
        const b = lines[j]!;
        // Fixed headers and banners lie over the page on purpose, but not over themselves.
        if (a.pinned !== b.pinned) continue;
        // The same text twice in one place is a shadow or a glow.
        if (a.node.data.trim() === b.node.data.trim()) continue;
        if (a.element.contains(b.element) || b.element.contains(a.element)) continue;
        const left = Math.max(a.area.left, b.area.left);
        const width = Math.min(a.area.right, b.area.right) - left;
        const height = Math.min(a.area.bottom, b.area.bottom) - b.area.top;
        if (width < 6 || height < 5 || height < 0.45 * Math.min(a.area.bottom - a.area.top, b.area.bottom - b.area.top)) continue;
        const pair = `${pathTo(a.element)}|${pathTo(b.element)}`;
        if (seen.has(pair)) continue;

        // Ask the browser what is there. Something solid between the two hides the lower one.
        const middle = b.area.top + height / 2;
        if (!a.pinned) scrollTo({ top: middle - innerHeight / 2, behavior: 'instant' });
        const stack = document.elementsFromPoint(left + width / 2, middle - scrollY);
        scrollTo({ top: 0, behavior: 'instant' });
        const depths = [a, b].map(({ element }) => stack.findIndex((e) => element.contains(e))).sort((x, y) => x - y);
        if (depths[0]! < 0) continue;
        const between = stack.slice(depths[0], depths[1]);
        if (between.some((e) => !isTransparent(css(e).backgroundColor) || css(e).backgroundImage !== 'none' || e.matches('img,video,canvas'))) continue;
        seen.add(pair);
        report('overlapping-text', b.element, around([a.area, b.area]), `${short(a.node.data, 38)} × ${short(b.node.data, 38)}`, `${Math.round(width)} × ${Math.round(height)}px lie on top of each other.`, a.element);
      }
    }
  };

  /** Buttons, links and fields that something else covers, or that can't be reached at the edge of the screen. */
  const findControlsInTrouble = () => {
    const controls = document.querySelectorAll('a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button]');
    for (const element of controls) {
      if (!isShown(element) || isMoving(element) || css(element).pointerEvents === 'none' || (element as HTMLButtonElement).disabled) continue;
      // Of a link over several lines, the first is looked at.
      const rect = [...element.getClientRects()].find((r) => r.width > 8 && r.height > 8);
      if (!rect || rect.right <= 0 || rect.bottom + scrollY <= 0) continue;
      const name = short((element as HTMLElement).innerText || element.getAttribute('aria-label') || (element as HTMLInputElement).placeholder || '', 60);

      const outside = lostAtEdge(element, rect);
      if (outside > rect.width * 0.25 && outside > 6 && rect.left < screenWidth) {
        const inBox = boxesAround(element).some((e) => css(e).overflowX !== 'visible');
        const known = upwards(element).some((e) => reported.has(e)) || [...reported].some((e) => element.contains(e));
        if (!inBox && !known && !isInRow(upwards(element).filter((e) => e !== document.body && e !== root), rect, { left: 0, right: screenWidth })) {
          reported.add(element);
          report('control-off-screen', element, { left: Math.max(rect.left, 0), right: Math.min(rect.right, screenWidth), top: rect.top, bottom: rect.bottom }, name, `${Math.round((outside / rect.width) * 100)} % of it are past the edge of the screen.`);
        }
        continue;
      }

      const pinned = pinnedBy(element);
      const area = visiblePart(element, rect);
      if (isInRow(upwards(element), rect, { left: 0, right: screenWidth })) continue;
      if (!area || area.right - area.left < rect.width * 0.8 || area.bottom - area.top < rect.height * 0.8 || area.left < 0 || area.right > screenWidth) continue;
      // An open menu may close when the page moves.
      if (!pinned && area.bottom > innerHeight) scrollTo({ top: area.top - innerHeight / 2, behavior: 'instant' });
      const moved = pinned ? 0 : scrollY;
      const across = [0.2, 0.5, 0.8].map((part) => {
        const x = area.left + (area.right - area.left) * part;
        const y = (area.top + area.bottom) / 2 - moved;
        return y > 0 && y < innerHeight ? document.elementFromPoint(x, y) : null;
      });
      scrollTo({ top: 0, behavior: 'instant' });
      const covers = across.filter((e) => {
        if (!e || element.contains(e) || e.contains(element) || e.shadowRoot) return false;
        // Banners and dialogs cover the page on purpose. Labels, and what belongs to the same link, pass the click on.
        const over = pinnedBy(e);
        const dialog = e.closest('dialog, [role=dialog], [aria-modal=true]');
        if ((over && over !== pinned) || (dialog && !dialog.contains(element))) return false;
        // So do dialogs that lie on the page itself, and stages that fill the screen until somebody scrolls.
        const layer = upwards(e).find((u) => u.parentElement === document.body);
        if (layer && !layer.contains(element) && css(layer).position === 'absolute' && layer.querySelector('button, a[href], input, iframe')) return false;
        const size = e.getBoundingClientRect();
        if (size.width >= screenWidth && size.height >= innerHeight * 0.9) return false;
        // A larger button in front starts what is behind it, such as a map or a video.
        const button = e.closest('button, [role=button]')?.getBoundingClientRect();
        if (button && button.width > rect.width && button.height > rect.height) return false;
        // A strip that fades the last row of a list out usually says "show more". One that hides whole buttons is no such strip.
        const { backgroundImage } = css(e);
        if (/gradient/.test(backgroundImage) && /, 0\)|transparent/.test(backgroundImage) && size.width > rect.width && size.height < rect.height) return false;
        const label = e.closest('label');
        if (label && (label.control === element || label.contains(element))) return false;
        // A card often has a second link to the same page, which is the one to click.
        const { href } = element as HTMLAnchorElement;
        return !(href && [...document.querySelectorAll<HTMLAnchorElement>('a[href]')].some((link) => {
          if (link === element || link.href !== href) return false;
          const box = link.getBoundingClientRect();
          return box.width > 0 && box.left < rect.right && box.right > rect.left && box.top < rect.bottom && box.bottom > rect.top;
        }));
      });
      // One point can be a badge. All three mean that nobody can click it.
      if (covers.length < 3) continue;
      const cover = covers[1]!;
      // Some pages move things out of the way while they are scrolled. What is covered must be so at any place on the screen.
      const freeAt = (part: number) => {
        const box = element.getBoundingClientRect();
        scrollTo({ top: scrollY + (box.top + box.bottom) / 2 - innerHeight * part, behavior: 'instant' });
        const now = element.getBoundingClientRect();
        const seen = document.elementFromPoint((now.left + now.right) / 2, (now.top + now.bottom) / 2);
        return !!seen && (element.contains(seen) || seen.contains(element));
      };
      const free = !pinned && [0.15, 0.85].some(freeAt);
      if (!pinned) scrollTo({ top: 0, behavior: 'instant' });
      if (free) continue;
      // A see-through layer over a whole card usually is the card's own link.
      if (cover.closest('a[href], button, [onclick], [role=button], [role=link]') && !isPainted(css(cover)) && !cover.matches('img,video,canvas')) continue;
      report('covered-control', element, area, name, `${pathTo(cover)} lies on top of it.`);
    }
  };

  /** A drawing without a size of its own has no natural width either, but it can be drawn. */
  const isBroken = (image: HTMLImageElement) => {
    try {
      document.createElement('canvas').getContext('2d')?.drawImage(image, 0, 0);
      return false;
    } catch {
      return true;
    }
  };
  const findBadPictures = () => {
    for (const image of document.images) {
      const missing = image.complete && image.getAttribute('data-layoutsnag-unfinished') !== image.src && !image.naturalWidth && !!image.currentSrc && isBroken(image);
      let place: Element = image;
      // A picture that didn't load shrinks to its description, or to nothing. Then the place around it is shown.
      const gone = missing && (image.offsetWidth < 2 || image.offsetHeight < 2) && !(image.hasAttribute('width') && image.width <= 2);
      // Straight on the page and without any size it counts visitors, and there is nothing to see anyway.
      if (gone && image.parentElement === document.body) continue;
      if (gone && image.parentElement) place = image.parentElement;
      const box = place.getBoundingClientRect();
      if (box.width < 12 || box.height < 12 || !isShown(gone ? place : image, true) || isMoving(image) || !visiblePart(place, box)) continue;
      const alt = short(image.alt, 60);
      if (missing) {
        report('missing-picture', image, box, alt, `${short(image.currentSrc.replace(/^data:.*/s, 'A picture inside the page'), 90)} can't be shown.`);
        continue;
      }
      const style = css(image);
      if (!image.naturalWidth || !image.naturalHeight || style.objectFit !== 'fill' || /\.svg|image\/svg/i.test(image.currentSrc)) continue;
      const width = image.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const height = image.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
      if (image.naturalWidth < 8 || image.naturalHeight < 8 || width < 24 || height < 24) continue;
      const stretch = width / height / (image.naturalWidth / image.naturalHeight);
      const much = Math.max(stretch, 1 / stretch);
      if (much > 1.12) report('distorted-picture', image, box, alt, `It is ${Math.round((much - 1) * 100)} % too ${stretch > 1 ? 'wide' : 'tall'} for its height.`.replace('too tall for its height', 'too tall for its width'));
    }
  };

  for (const piece of pieces) {
    findBrokenWord(piece);
    findCutOffText(piece);
    findTextOutsideBox(piece);
    findTextPastScreen(piece);
  }
  findOverlaps();
  findControlsInTrouble();
  findBadPictures();
  return problems;
}
