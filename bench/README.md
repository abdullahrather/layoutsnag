# How well it works

I broke real websites in random places, 1,837 times in all, and counted what layoutsnag found: 1,763 of them, or 96 %. The list holds 60 sites that had not been used while writing the checks. Of their 180 pages (three widths each), 129 could be measured; the others turned automated visits away or didn't open in time.

| Planted mistake | Found |
| --- | --- |
| Text past the edge of the screen | 182 of 190 (96 %) |
| Word broken in the middle | 218 of 222 (98 %) |
| Text cut off | 228 of 233 (98 %) |
| Text outside its box | 226 of 229 (99 %) |
| Texts on top of each other | 216 of 228 (95 %) |
| Button or link is covered | 200 of 221 (90 %) |
| Button or link off the screen | 174 of 182 (96 %) |
| Picture is distorted | 143 of 145 (99 %) |
| Picture is missing | 176 of 187 (94 %) |

The same pages as they are gave 26 findings, which I looked at one by one. 24 are real mistakes. The other two didn't show up a second time; one was a picture whose download had failed. A first run on this list also showed that layoutsnag didn't wait long enough for pictures. That was corrected before these numbers were taken; the checks themselves stayed as they were. The check itself takes about 90 ms per page and width; the rest is loading. Twelve pages of a site at three widths took 7 to 12 seconds on my laptop. Websites change, so your numbers will differ a little.

## Limits

- It checks a page as it is right after loading. Menus are opened with `--menus`, but only those that say that they are one.
- Some sign-ins, such as Google's, refuse a browser that a program has opened. Then `--login` can't help.
- Some sites show a check for robots instead of the page. layoutsnag says so where it recognises it; the page's title in the output shows what was really checked.
- It can miss problems, and it can take something for a mistake that is on purpose. If it does, please [open an issue](https://github.com/abdullahrather/layoutsnag/issues) with the address and the width.
- Text lost in dark mode isn't part of the numbers on this page. On 88 real pages it raised no false alarm, and found nothing either.
- Broken words are found in Latin, Cyrillic, Greek, Hebrew and Arabic script, not in scripts that may break anywhere, such as Chinese, or that write words without spaces, such as Thai.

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
