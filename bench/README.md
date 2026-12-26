# How the numbers are measured

```bash
npm run bench                                    # the sites used while writing the checks
npm run bench -- --sites bench/unseen.txt        # sites that were not
npm run bench -- --every 5 --from 0              # every fifth site, starting with the first
```

`run.ts` opens each site at 360, 768 and 1280 px. It looks for problems on the page as it is, then `plant.ts` breaks one place at a time, picked by chance: it moves a text past the edge of the screen, narrows a box until a word breaks, cuts a text off, lets one stick out of its box, moves one onto another, covers a button, moves one off the screen, squeezes a picture, or takes its file away. A mistake counts as found if something new is told at that place.

So that the measurement doesn't just repeat what the checks believe, `plant.ts` shares no code with them. It makes sure by itself that the text can be seen and that the page is really broken there.

What was missed and what was found on the pages as they are is written to `bench/out`.

**What the numbers don't say:** planted mistakes are simpler than some real ones, and only these nine kinds are planted. Pages behind a login, open menus and sites that turn robots away aren't part of it.
