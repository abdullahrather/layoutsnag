# Contributing

Thanks for looking at layoutsnag. Reports, ideas and pull requests are welcome.

## Issues

The most useful report is a page where layoutsnag is wrong: it missed something that is broken, or it complains about something that is fine. Use the matching form, with the address and the width. If the page isn't public, a few lines of HTML that show the same are even better.

Security problems don't belong in an issue. Follow [SECURITY.md](SECURITY.md).

## Running it

You need Node.js 22.18 or newer, and Chrome, Edge or `npx playwright-core install chromium`.

```bash
npm install
npm run typecheck
npm test
node src/cli.ts example.com
```

## Pull requests

1. Open an issue first for anything bigger than a small fix, so we can agree on the approach.
2. Branch from `main`, named `feat/…`, `fix/…` or `docs/…`, and keep the change to one thing.
3. A change to a check needs two kinds of tests in `test/checks.test.ts`: a page it must find something on, and a page that looks similar and is fine. A fix comes with a test that fails without it.
4. When in doubt, a check stays quiet. A tool that is wrong too often gets switched off.
5. Use made-up names and texts in tests and examples.

Titles follow [Conventional Commits](https://www.conventionalcommits.org/), such as `fix: leave sliders alone`. Pull requests are squash-merged, so the title becomes the commit on `main`.

## Releases

Every merged pull request is published on npm by itself. The maintainer adds the label `release:minor`, `release:major` or `skip-release` where needed.

## Code of conduct

Taking part means following the [code of conduct](CODE_OF_CONDUCT.md).
