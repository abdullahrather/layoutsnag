# <img src="assets/logo.svg" width="40" alt=""> layoutsnag

[![CI](https://github.com/abdullahrather/layoutsnag/actions/workflows/ci.yml/badge.svg)](https://github.com/abdullahrather/layoutsnag/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/github/license/abdullahrather/layoutsnag)](./LICENSE)
[![Last commit](https://img.shields.io/github/last-commit/abdullahrather/layoutsnag)](https://github.com/abdullahrather/layoutsnag/commits/main)

![Node.js 22+](https://img.shields.io/badge/Node.js-22+-5FA04E?logo=nodedotjs&logoColor=white)
![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white)
![Playwright](https://img.shields.io/badge/Playwright-2EAD33)

Finds broken layouts on any website with one command. It opens a page at phone, tablet and desktop width and shows you what is broken, with pictures. There is nothing to set up and there are no baseline screenshots to keep.

> [!NOTE]
> layoutsnag is new and not on npm yet. Until it is, run it from this repository, as shown [below](#run-it-from-the-repository).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/report-dark.png">
  <img src="assets/report-light.png" alt="The report for the German version of a made-up bicycle shop: a long word sticks out of its card, the word on a button is broken in the middle, and a sentence is cut off">
</picture>

```
$ layoutsnag en.wikipedia.org/wiki/Electric_car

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

It leaves alone what is done on purpose: ellipses, sliders, boxes that scroll, hyphenated words, and text for screen readers only.

## Use

```bash
layoutsnag example.com                          # one page
layoutsnag example.com example.com/pricing      # several pages
layoutsnag example.com --site                   # the pages in the site's sitemap
layoutsnag example.com/docs --site              # only those below /docs
layoutsnag example.com --languages de,fr        # the German and French versions
layoutsnag localhost:3000 --widths 320,1920     # your own widths
```

| Option | Default | |
| --- | --- | --- |
| `--site` | off | Takes the pages from the sitemap. A problem that several pages share is told once |
| `--limit` | `25` | The most pages to take from a sitemap. If it lists more, they are spread over the whole list |
| `--languages` | | Follows the page's own links to its translations (`hreflang`), or else asks for the language as a browser does |
| `--compare` | | Another address of the same site. Problems that the same page has there too are left out |
| `--widths` | `360,768,1280` | Screen widths in pixels |
| `--out` | `layoutsnag-report` | Folder for the report, one HTML file with everything in it |

It ends with 0 if nothing was found, 1 if something was, and 2 if a page couldn't be checked, so it can run in CI.

Translations are where layouts break most easily: a German word can be twice as long as the English one it replaces.

## In pull requests

The action checks the preview of a pull request and compares it with the site as it is now, so it fails only for problems that are new. The report with the pictures is kept with the run.

```yaml
name: Layout
on: pull_request
jobs:
  layout:
    runs-on: ubuntu-latest
    steps:
      # … start your site here, or wait for its preview
      - uses: abdullahrather/layoutsnag@main
        with:
          urls: localhost:3000
          compare: https://example.com
          languages: de,fr
```

It takes the same options as the command: `site`, `limit`, `languages`, `widths` and `compare`. To be told without the run failing, add `continue-on-error: true` to the step.

## Run it from the repository

You need Node.js 22 or newer, and Chrome or Edge. Without either, `npx playwright-core install chromium` gets a browser.

```bash
git clone https://github.com/abdullahrather/layoutsnag.git
cd layoutsnag
npm install
npm run build
node dist/cli.js example.com
```

## Limits

- It checks a page as it is right after loading: no menus opened, nobody signed in.
- Some sites show a check for robots instead of the page. layoutsnag says so where it recognises it; the page's title in the output shows what was really checked.
- It can miss problems, and it can take something for a mistake that is on purpose. If it does, please [open an issue](https://github.com/abdullahrather/layoutsnag/issues) with the address and the width.
- Words are checked in Latin script only.

## Development

```bash
npm run typecheck
npm test
```

Every check has a page it must find something on and pages it must leave alone, in [`test/checks.test.ts`](./test/checks.test.ts).

## License

[MIT](./LICENSE)
