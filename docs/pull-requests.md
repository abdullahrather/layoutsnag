# In pull requests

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

For pages behind a login, let a step before this one sign in with Playwright and save its `storageState`, and give that file to `session`.

The action also has an output, `results`: the path of the results as JSON, for steps of your own. Pull requests from forks don't get the permission to comment. Their run says so and goes on.
