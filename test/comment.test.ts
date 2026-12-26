import assert from 'node:assert/strict';
import { test } from 'node:test';
import { comment } from '../src/comment.ts';

const page = { url: 'https://example.com/shop?a=1', title: 'Shop', repeated: 0, ignored: 0, errors: [], problems: [] };
const problem = { kind: 'broken-word' as const, where: 'b', text: 'Accepted', detail: '“Accepte/d”', widths: [360, 768], alsoOn: [] };

test('says nothing if there is nothing to say', () => assert.equal(comment({ pages: [page] }, 'https://report'), ''));

test('lists the problems and what could not be checked', () => {
  const pages = [
    { ...page, problems: [problem, { ...problem, alsoOn: ['https://example.com/'] }, problem] },
    { ...page, url: 'https://example.com/old', errors: [{ widths: [360], message: 'The server answered 404.' }] },
  ];
  assert.equal(
    comment({ pages }, 'https://report', 2),
    `**layoutsnag found 3 problems** on 2 pages. [See the report with pictures](https://report)

- **Word broken in the middle** on \`/shop?a=1\` at 360, 768 px: \`Accepted\`<br>\`“Accepte/d”\`
- **Word broken in the middle** on \`/shop?a=1\` at 360, 768 px and on 1 other page: \`Accepted\`<br>\`“Accepte/d”\`
- and 1 more in the report
- **Not checked:** \`/old\`, \`The server answered 404.\``,
  );
});

test('keeps what a page says from calling people or changing the comment', () => {
  const text = comment({ pages: [{ ...page, problems: [{ ...problem, text: '`@everyone`\n\n# ``Hi`` <b>' }] }] }, 'https://report');
  assert.match(text, /: ``` `@everyone` # ``Hi`` <b> ```<br>/);
});
