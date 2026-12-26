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

**[Documentation, with a page you can break yourself](https://layoutsnag.abdullahrather.com/)**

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

You need Node.js 22 or newer, and Chrome or Edge. Without either, `npx playwright-core install chromium` gets a browser. To keep layoutsnag in a project, run `npm install --save-dev layoutsnag`.

```bash
npx layoutsnag example.com                          # one page
npx layoutsnag example.com --site                   # the pages in the site's sitemap
npx layoutsnag example.com --languages de,fr        # the German and French versions
npx layoutsnag example.com/account --login          # you sign in first, in a window
npx layoutsnag example.com --menus                  # opens menus and dialogs too
npx layoutsnag example.com --browser webkit         # as Safari shows it
npx layoutsnag example.com --text-size 200          # for visitors who read with larger text
```

It ends with 0 if nothing was found, 1 if something was, and 2 if a page couldn't be checked, so it can run in CI.

- [All options](docs/options.md)
- [Settings and exceptions](docs/settings.md): what is meant to be like that is left out
- [In pull requests](docs/pull-requests.md): a GitHub Action that tells only new problems and comments on the pull request
- [In your Playwright tests](docs/playwright.md): `expect(await findLayoutProblems(page)).toEqual([])`
- [What each problem means and how to fix it](docs/problems.md)

## How well it works

I broke 55 real websites in random places, 1,220 times in all, and layoutsnag found 95 % of it. None of these sites had been used while writing the checks. On the same pages as they are, 17 of 18 findings were real mistakes. [The numbers, and how they are measured](bench/README.md)

## Limits

- It checks a page as it is right after loading. Menus are opened with `--menus`, but only those that say that they are one.
- Some sign-ins, such as Google's, refuse a browser that a program has opened. Then `--login` can't help.
- Some sites show a check for robots instead of the page. layoutsnag says so where it recognises it; the page's title in the output shows what was really checked.
- It found [95 % of the mistakes planted in real websites](bench/README.md). So it can miss problems, and it can take something for a mistake that is on purpose. If it does, please [open an issue](https://github.com/abdullahrather/layoutsnag/issues) with the address and the width.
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
