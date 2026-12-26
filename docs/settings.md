# Settings and exceptions

What you would type every time can stand in `layoutsnag.json`, in the folder where you run `npx layoutsnag`. The names are those of the [options](options.md).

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

## Exceptions

An exception can have these parts, and needs at least one besides the reason:

| Part | |
| --- | --- |
| `kind` | The kind of problem, such as `broken-word`. [All kinds](problems.md) |
| `where` | The path to the element, as the output shows it |
| `text` | The text it is about |
| `page` | The address of the page, or its path |
| `reason` | For whoever reads it later |

A problem is left out if everything in an exception fits; `*` stands for any text. Copy `kind`, `where` and `text` from `results.json`. The output says how many were left out, and which exceptions fit nothing any more.
