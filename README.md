# <img src="assets/logo.svg" width="40" alt=""> layoutsnag

[![CI](https://github.com/abdullahrather/layoutsnag/actions/workflows/ci.yml/badge.svg)](https://github.com/abdullahrather/layoutsnag/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/layoutsnag)](https://www.npmjs.com/package/layoutsnag)
[![License: MIT](https://img.shields.io/github/license/abdullahrather/layoutsnag)](./LICENSE)
[![Last commit](https://img.shields.io/github/last-commit/abdullahrather/layoutsnag)](https://github.com/abdullahrather/layoutsnag/commits/main)

![Node.js 22+](https://img.shields.io/badge/Node.js-22+-5FA04E?logo=nodedotjs&logoColor=white)
![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white)
![Playwright](https://img.shields.io/badge/Playwright-2EAD33)

Finds broken layouts on any website with one command. It opens a page at phone, tablet and desktop width and shows you what is broken, with pictures. There is nothing to set up and there are no baseline screenshots to keep.

```bash
npx layoutsnag example.com
```

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/report-dark.png">
  <img src="assets/report-light.png" alt="The report for the German version of a made-up bicycle shop: a long word sticks out of its card, the word on a button is broken in the middle, and a sentence is cut off">
</picture>

```
$ npx layoutsnag en.wikipedia.org/wiki/Electric_car

https://en.wikipedia.org/wiki/Electric_car  Electric car - Wikipedia
  Page scrolls sideways at 360, 768 px
    The page is 144px wider than the screen.
  Word broken in the middle at 768 px
    “Californi/a” California

2 problems on 1 page. Report: file:///…/layoutsnag-report/index.html
```

The terminal output is a real result from December 2026; the shop in the picture is made up.

## What it finds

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

It leaves alone what is done on purpose: ellipses, sliders, boxes that scroll, hyphenated words, and text for screen readers only.

## Use

```bash
npx layoutsnag example.com                          # one page
npx layoutsnag example.com example.com/pricing      # several pages
npx layoutsnag example.com --site                   # the pages in the site's sitemap
npx layoutsnag example.com/docs --site              # only those below /docs
npx layoutsnag example.com --languages de,fr        # the German and French versions
npx layoutsnag localhost:3000 --widths 320,1920     # your own widths
npx layoutsnag example.com/account --login          # you sign in first, in a window
npx layoutsnag example.com --menus                  # opens menus and dialogs too
npx layoutsnag example.com --browser webkit         # as Safari shows it
npx layoutsnag example.com --text-size 200          # for visitors who read with larger text
```

| Option | Default | |
| --- | --- | --- |
| `--site` | off | Takes the pages from the sitemap. A problem that several pages share is told once |
| `--limit` | `25` | The most pages to take from a sitemap. If it lists more, they are spread over the whole list |
| `--languages` | | Follows the page's own links to its translations (`hreflang`), or else asks for the language as a browser does |
| `--compare` | | Another address of the same site. Problems that the same page has there too are left out |
| `--widths` | `360,768,1280` | Screen widths in pixels |
| `--text-size` | `100` | The visitor's text size in percent, as set in their browser. Many people have it larger, and pages that follow it often break. Text sized in pixels doesn't change. Not for `webkit` |
| `--login` | off | Opens a window where you sign in, and checks the pages as you see them then. layoutsnag doesn't get to know your password and forgets the session at the end |
| `--session` | | A file with a session saved by Playwright (`storageState`), for CI. Together with `--login`, the session is saved there. Whoever has the file is signed in, so keep it out of Git |
| `--menus` | off | Also clicks on what opens a menu, a dialog or a closed answer, up to 12 per page, and checks what comes up. Only buttons that are marked as such (`aria-expanded`, `aria-haspopup`, `<summary>`, `popovertarget`), because any other could send something. Takes some seconds per page |
| `--browser` | `chromium` | `chromium`, `firefox`, or `webkit`, which is the engine of Safari. The last two need `npx playwright-core install firefox` or `webkit` once |
| `--out` | `layoutsnag-report` | Folder for the report, one HTML file with everything in it |

The folder also holds `results.json`, the same as data for other programs.

It ends with 0 if nothing was found, 1 if something was, and 2 if a page couldn't be checked, so it can run in CI.

Translations are where layouts break most easily: a German word can be twice as long as the English one it replaces.

## Settings and exceptions

What you would type every time can stand in `layoutsnag.json`, in the folder where you run `npx layoutsnag`. The names are those of the options above.

```json
{
  "pages": ["localhost:3000", "localhost:3000/pricing"],
  "widths": [320, 768, 1440],
  "languages": ["de", "fr"],
  "ignore": [
    { "kind": "overlapping-text", "where": "* > span.badge", "reason": "The badge lies on the title on purpose" },
    { "page": "/legacy/*" }
  ]
}
```

A problem is left out if everything in an exception fits; `*` stands for any text. Copy `kind`, `where` and `text` from `results.json`. The output says how many were left out, and which exceptions fit nothing any more.

## In your Playwright tests

If you have tests with Playwright already, they can look at the layout wherever they are: signed in, in the middle of an order, with a dialog open.

```ts
import { findLayoutProblems } from 'layoutsnag';

test('the basket', async ({ page }) => {
  await page.goto('/basket');
  expect(await findLayoutProblems(page)).toEqual([]);
});
```

It checks the page as it is at that moment, at the size it has. Exceptions go into the second argument: `{ ignore: [{ where: 'span.badge' }] }`.

## In pull requests

The action checks the preview of a pull request and compares it with the site as it is now, so it fails only for problems that are new. The report with the pictures is kept with the run, and a comment lists what was found and links to it.

```yaml
name: Layout
on: pull_request
jobs:
  layout:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      pull-requests: write # for the comment
    steps:
      # … start your site here, or wait for its preview
      - uses: abdullahrather/layoutsnag@v0
        with:
          urls: localhost:3000
          compare: https://example.com
          languages: de,fr
          comment: true
```

It reads `layoutsnag.json` in your repository, and takes the same options as the command: `site`, `limit`, `languages`, `widths`, `session`, `menus`, `text-size`, `browser` and `compare`. The comment is written once and then kept up to date. To be told without the run failing, add `continue-on-error: true` to the step.

You need Node.js 22 or newer, and Chrome or Edge. Without either, `npx playwright-core install chromium` gets a browser. To keep layoutsnag in a project, run `npm install --save-dev layoutsnag`.

## How well it works

I broke 55 real websites in random places, at three widths and 1,220 times in all, and counted what layoutsnag found. None of these sites had been used while writing the checks.

| Planted mistake | Found |
| --- | --- |
| Text past the edge of the screen | 112 of 119 (94 %) |
| Word broken in the middle | 145 of 153 (95 %) |
| Text cut off | 145 of 155 (94 %) |
| Text outside its box | 147 of 153 (96 %) |
| Texts on top of each other | 149 of 154 (97 %) |
| Button or link is covered | 138 of 142 (97 %) |
| Button or link off the screen | 113 of 125 (90 %) |
| Picture is distorted | 99 of 104 (95 %) |
| Picture is missing | 108 of 115 (94 %) |

The same pages as they are gave 18 findings, which I looked at one by one: 17 are real mistakes and one was a false alarm (a moving ticker). The check itself takes about 90 ms per page and width; the rest is loading. Twelve pages of a site at three widths took 7 to 12 seconds on my laptop.

[How this is measured](./bench/README.md), so you can repeat it. Websites change, so your numbers will differ a little.

## Limits

- It checks a page as it is right after loading. Menus are opened with `--menus`, but only those that say that they are one.
- Some sign-ins, such as Google's, refuse a browser that a program has opened. Then `--login` can't help.
- Some sites show a check for robots instead of the page. layoutsnag says so where it recognises it; the page's title in the output shows what was really checked.
- It found [95 % of the mistakes planted in real websites](#how-well-it-works). So it can miss problems, and it can take something for a mistake that is on purpose. If it does, please [open an issue](https://github.com/abdullahrather/layoutsnag/issues) with the address and the width.
- Text lost in dark mode isn't part of the numbers above. On 88 real pages it raised no false alarm, and found nothing either.
- Broken words are found in Latin, Cyrillic, Greek, Hebrew and Arabic script, not in scripts that may break anywhere, such as Chinese, or that write words without spaces, such as Thai.

## Development

```bash
npm install
npm run typecheck
npm test
```

Every check has a page it must find something on and pages it must leave alone, in [`test/checks.test.ts`](./test/checks.test.ts).

## License

[MIT](./LICENSE)
