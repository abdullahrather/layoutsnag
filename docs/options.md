# Options

One command, one address. You need Node.js 22 or newer, and Chrome or Edge. Without either, `npx playwright-core install chromium` gets a browser. To keep layoutsnag in a project, run `npm install --save-dev layoutsnag`.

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
