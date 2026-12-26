# <img src="assets/logo.svg" width="40" alt=""> layoutsnag

[![CI](https://github.com/abdullahrather/layoutsnag/actions/workflows/ci.yml/badge.svg)](https://github.com/abdullahrather/layoutsnag/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/layoutsnag)](https://www.npmjs.com/package/layoutsnag)
[![Documentation](https://img.shields.io/badge/docs-guides%20and%20results-F6512F)](https://layoutsnag.abdullahrather.com)
[![License: MIT](https://img.shields.io/github/license/abdullahrather/layoutsnag)](./LICENSE)
[![Last commit](https://img.shields.io/github/last-commit/abdullahrather/layoutsnag)](https://github.com/abdullahrather/layoutsnag/commits/main)

![Node.js 22+](https://img.shields.io/badge/Node.js-22+-5FA04E?logo=nodedotjs&logoColor=white)
![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white)
![Playwright](https://img.shields.io/badge/Playwright-2EAD33)

Finds broken layouts on any website with one command. It opens a page at phone, tablet and desktop width and shows you what is broken, with pictures. There is nothing to set up and there are no baseline screenshots to keep.

```bash
npx layoutsnag example.com
```

**[Documentation, with a page you can break yourself](https://layoutsnag.abdullahrather.com)** · [See a report](https://layoutsnag.abdullahrather.com/demo/report.html) · [How well it works](https://layoutsnag.abdullahrather.com/results/)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/report-dark.png">
  <img src="assets/report-light.png" alt="The report for the German version of a made-up bicycle shop: a long word sticks out of its card, the word on a button is broken in the middle, and a sentence is cut off">
</picture>

The report is one HTML file with all pictures inside. The shop is made up.

## What it does

- **Finds [ten kinds of problems](docs/problems.md):** pages that scroll sideways, broken words, text that is cut off or outside its box, buttons nobody can click, missing pictures, text lost in dark mode and more.
- **Leaves alone what is done on purpose,** such as sliders, "…" and hyphenated words. For the rest there are [exceptions](docs/settings.md).
- **Checks whole sites:** the pages of a sitemap, other languages, menus, and pages behind a sign-in.
- **Fits into your work:** a [GitHub Action](https://github.com/marketplace/actions/layoutsnag) that tells only what is new in a pull request, and a [function for Playwright tests](docs/playwright.md).
- **Is measured:** it found 96 % of 1,837 mistakes planted in real websites that had not been used while writing the checks. [The numbers and the limits](bench/README.md)

## Use

You need Node.js 22 or newer, and Chrome or Edge. Without either, `npx playwright-core install chromium` gets a browser. If you use it often, install it with `npm install -g layoutsnag` and leave out `npx`.

```bash
npx layoutsnag example.com                      # one page
npx layoutsnag localhost:3000                   # a site on your computer
npx layoutsnag example.com --site               # the pages in the site's sitemap
npx layoutsnag example.com --languages de,fr    # the German and French versions
```

It ends with 0 if nothing was found, 1 if something was, and 2 if a page couldn't be checked, so it can run in CI. [All options](docs/options.md)

In a pull request, the action compares the preview with the live site and reports only what is new:

```yaml
- uses: abdullahrather/layoutsnag@v1
  with:
    urls: localhost:3000
    compare: https://example.com
```

[The whole workflow, with a comment on the pull request](docs/pull-requests.md)

## Contributing

The most useful report is a page where layoutsnag is wrong. [Open an issue](https://github.com/abdullahrather/layoutsnag/issues) with the address and the width, or see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
