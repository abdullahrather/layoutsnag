# How well it works

I broke 55 real websites in random places, at three widths and 1,220 times in all, and counted what layoutsnag found. None of these sites had been used while writing the checks.

| Planted mistake | Found |
| --- | --- |
| Text past the edge of the screen | 112 of 119 (94 %) |
| Word broken in the middle | 145 of 153 (95 %) |
| Text cut off | 145 of 155 (94 %) |
| Text outside its box | 147 of 153 (96 %) |
| Texts on top of each other | 149 of 154 (97 %) |
| Button or link is covered | 138 of 142 (97 %) |
| Button or link off the screen | 113 of 125 (90 %) |
| Picture is distorted | 99 of 104 (95 %) |
| Picture is missing | 108 of 115 (94 %) |

The same pages as they are gave 18 findings, which I looked at one by one: 17 are real mistakes and one was a false alarm (a moving ticker). The check itself takes about 90 ms per page and width; the rest is loading. Twelve pages of a site at three widths took 7 to 12 seconds on my laptop. Websites change, so your numbers will differ a little.

## How this is measured

```bash
npm run bench                                    # the sites used while writing the checks
npm run bench -- --sites bench/unseen.txt        # sites that were not
npm run bench -- --every 5 --from 0              # every fifth site, starting with the first
```

`run.ts` opens each site at 360, 768 and 1280 px. It looks for problems on the page as it is, then `plant.ts` breaks one place at a time, picked by chance: it moves a text past the edge of the screen, narrows a box until a word breaks, cuts a text off, lets one stick out of its box, moves one onto another, covers a button, moves one off the screen, squeezes a picture, or takes its file away. A mistake counts as found if something new is told at that place.

So that the measurement doesn't just repeat what the checks believe, `plant.ts` shares no code with them. It makes sure by itself that the text can be seen and that the page is really broken there.

What was missed and what was found on the pages as they are is written to `bench/out`.

**What the numbers don't say:** planted mistakes are simpler than some real ones, and only these nine kinds are planted. Pages behind a login, open menus and sites that turn robots away aren't part of it.
