# Problems and how to fix them

The names in brackets are those in `results.json` and in [exceptions](settings.md#exceptions).

| Problem | Example |
| --- | --- |
| Page scrolls sideways | A table is wider than the phone, and the whole page moves |
| Word broken in the middle | A button says "Accepte" and, on the next line, "d" |
| Text cut off | The end of a label is hidden, without "…" |
| Text outside its box | A long German word sticks out of its card |
| Texts on top of each other | A badge covers the title |
| Button or link is covered | Something invisible lies over "Buy", so clicks don't reach it |
| Button or link off the screen | The menu button is past the edge, where nobody can scroll to |
| Picture is distorted | A logo is squeezed to fit its place |
| Picture is missing | The file is gone, or isn't a picture |
| Text is lost in dark mode | The page turns dark with the device, but a heading stays black |

## Page scrolls sideways

`sideways-scroll`: Something is wider than the screen, and the whole page moves with it. The report shows the outermost element that is too wide.

Usual reasons are a table, a block of code, a picture with a fixed width, or `100vw` beside a scrollbar. Let wide things scroll by themselves:

```css
.table-around { overflow-x: auto; }
img, video { max-width: 100%; height: auto; }
```

## Word broken in the middle

`broken-word`: A word goes on in the next line without a hyphen, because `overflow-wrap: anywhere` or `word-break: break-all` allowed it and the box is too narrow. Give the box more room, or let the browser hyphenate. For that, the page has to say its language:

```css
.card { hyphens: auto; }        /* with <html lang="de"> */
.button { white-space: nowrap; }
```

Checked in Latin, Cyrillic, Greek, Hebrew and Arabic script.

## Text cut off

`cut-off-text`: A box with `overflow: hidden` hides part of a text, or the text goes past the edge of a page that can't be scrolled there. If there isn't room for all of it, say so with an ellipsis, which layoutsnag leaves alone. Often a fixed height is to blame:

```css
.label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.card { min-height: 8rem; }     /* instead of height */
```

## Text outside its box

`text-outside-box`: A text is longer than the coloured or framed box around it. In a flex or grid layout, the item often refuses to get smaller than its longest word:

```css
.item { min-width: 0; overflow-wrap: break-word; hyphens: auto; }
```

## Texts on top of each other

`overlapping-text`: Two texts are drawn in the same place. Usually one of them has `position: absolute` or a negative margin, and the other one got longer. Let them share the space, for example with `display: flex` and a `gap`.

## Button or link is covered

`covered-control`: Something lies over it, so a click doesn't reach it. That can be a transparent layer nobody sees. If the layer is only for show, let clicks through:

```css
.decoration { pointer-events: none; }
```

## Button or link is off the screen

`control-off-screen`: It is past the edge, and the page can't be scrolled there. Let the row wrap (`flex-wrap: wrap`) or put what doesn't fit into a menu.

## Picture is distorted

`distorted-picture`: Its width and height don't fit its real shape, by more than 12 %.

```css
img { height: auto; }           /* keeps the shape */
.photo { object-fit: cover; }   /* fills the box and crops */
```

## Picture is missing

`missing-picture`: The file couldn't be loaded, or isn't a picture. The report shows its address.

## Text is lost in dark mode

`lost-in-dark`: The page turns dark together with the device, but this text or what is behind it doesn't. Whoever sets a colour for one of them should set both.

## What is left alone

Ellipses, sliders and rows that go on, boxes that scroll, hyphenated words, text for screen readers only, cookie banners, and whatever is still moving. If layoutsnag takes something for a mistake that is on purpose, please [open an issue](https://github.com/abdullahrather/layoutsnag/issues), and use an [exception](settings.md#exceptions) until it is better.
