export interface TextColours {
  /** A short path to the element, to find it in the developer tools. */
  where: string;
  text: string;
  /** From 1, the same colour, to 21, black on white. */
  contrast: number;
  /** Where it is on the page, in CSS pixels. */
  box: { x: number; y: number; width: number; height: number };
}

/**
 * The contrast of every text with what is behind it, as far as the styles tell. The browser gets this function as text,
 * so it can't use anything from outside itself. Expects the page to be scrolled to the top.
 */
export function readColours(): TextColours[] {
  type Colour = [number, number, number, number];
  const root = document.documentElement;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  const colours = new Map<string, Colour>();
  const toColour = (css: string): Colour => {
    let colour = colours.get(css);
    if (!colour) {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = css;
      context.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
      colours.set(css, (colour = [r!, g!, b!, a! / 255]));
    }
    return colour;
  };
  const over = (top: Colour, below: Colour) => [0, 1, 2].map((i) => top[i]! * top[3] + below[i]! * (1 - top[3])).concat(1) as Colour;
  const brightness = (colour: Colour) => {
    const [r, g, b] = colour.slice(0, 3).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };

  // What the browser itself paints behind a page depends on the page's colour scheme.
  const probe = document.createElement('div');
  probe.style.cssText = 'display:none;background-color:Canvas';
  root.append(probe);
  const paper = toColour(getComputedStyle(probe).backgroundColor);
  probe.remove();

  /** The colour behind an element, or nothing if a picture is there. */
  const behind = new Map<Element, Colour | undefined>();
  const colourBehind = (element: Element): Colour | undefined => {
    if (behind.has(element)) return behind.get(element);
    const style = getComputedStyle(element);
    const outside: Node = element.getRootNode();
    const parent = element.parentElement ?? (outside instanceof ShadowRoot ? outside.host : undefined);
    const own = toColour(style.backgroundColor);
    const below = own[3] === 1 ? own : parent ? colourBehind(parent) : paper;
    const colour = style.backgroundImage === 'none' && below ? over(own, below) : undefined;
    behind.set(element, colour);
    return colour;
  };
  const pathTo = (element: Element) => {
    const parts: string[] = [];
    for (let e: Element | null = element; e && e !== document.body && parts.length < 4; e = e.parentElement) {
      const name = [...e.classList].find((c) => /^[a-z][\w-]{2,30}$/i.test(c));
      parts.unshift(e.localName + (name ? `.${name}` : ''));
    }
    return parts.join(' > ');
  };

  const texts: TextColours[] = [];
  // The element of each text, for whoever looks at the page after this.
  const involved: Element[][] = ((window as unknown as { layoutsnag: Element[][] }).layoutsnag = []);
  const read = (home: Document | ShadowRoot) => {
    for (const element of home.querySelectorAll('*')) {
      if (element.shadowRoot) read(element.shadowRoot);
      if (/^(script|style|noscript|title|option)$/i.test(element.localName)) continue;
      const text = [...element.childNodes].map((node) => (node instanceof Text ? node.data : ' ')).join('').trim().replace(/\s+/g, ' ');
      if (!/[\p{L}\p{N}]{2}/u.test(text) || !element.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true })) continue;
      const box = element.getBoundingClientRect();
      const below = colourBehind(element);
      if (!below || box.width < 4 || box.height < 4) continue;
      const [a, b] = [brightness(over(toColour(getComputedStyle(element).webkitTextFillColor), below)), brightness(below)];
      involved.push([element]);
      texts.push({
        where: pathTo(element),
        text: text.length > 80 ? `${text.slice(0, 79)}…` : text,
        contrast: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
        box: { x: box.x + scrollX, y: box.y + scrollY, width: box.width, height: box.height },
      });
    }
  };
  read(document);
  return texts;
}
