# Adding a baby

No code. One folder with three files.

1. `node tools/baby.mjs new <folder>/my_new_baby`
2. Open `form.json` and fill it in: name, niche, language, audience, angle, timezone, voice, caption look, title pattern, how many videos a day. Write how it looks in `guide.md` and its world in `bible.md`.
3. `node tools/baby.mjs check <folder>/my_new_baby` tells you what is missing.
4. `node --env-file=.env.local tools/baby.mjs save <folder>/my_new_baby`. It steps 15 minutes aside from sisters on the same clock by itself.
5. Set `"status": "dry_run"` and save again: from then on it rehearses.
6. Put finished videos in its bank, watch the first ones, and answer the Sunday tap.
7. Connect its accounts (`connect`), decide "made for kids", then `golive`. It refuses as long as something is missing.

Voices ready today: `af_heart`, `af_bella`, `af_nicole`, `am_adam`, `am_michael`, `am_fenrir`, `am_puck`, `bf_emma`, `bm_george`, `ff_siwis` (French). Looks ready today: `full` and `casefile`. A new look is the one thing that does need code, once, and then every baby can use it.
