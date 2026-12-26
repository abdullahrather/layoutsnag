# In your Playwright tests

If you have tests with Playwright already, they can look at the layout wherever they are: signed in, in the middle of an order, with a dialog open.

```ts
import { findLayoutProblems } from 'layoutsnag';

test('the basket', async ({ page }) => {
  await page.goto('/basket');
  expect(await findLayoutProblems(page)).toEqual([]);
});
```

It checks the page as it is at that moment, at the size it has. [Exceptions](settings.md#exceptions) go into the second argument: `{ ignore: [{ where: 'span.badge' }] }`.
