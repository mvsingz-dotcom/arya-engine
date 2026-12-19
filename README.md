# arya-engine

Runs any number of video channel sets ("babies") from one form each. One program, Mama, plans, checks and reports. A small clock posts what is due and watches over Mama.

This repo holds **code only**: no videos, no stories, no style guides, no account names, no keys. Those live in private places. Everything starts as a **rehearsal**: real posting needs five separate yeses (see `src/poster.mjs`).

| Part | File | Job |
|---|---|---|
| Mama | `src/mama.mjs` | Every hour: gates, calendar, bank, learning, reports, the Sunday question |
| Clock and watchdog | `clock/`, `src/watch.mjs` | Every 5 minutes: posts what is due, restarts Mama, raises the alarm |
| Gates | `src/gates.mjs`, `src/prints.mjs` | Quality, and originality against every baby's videos |
| Platforms | `src/adapters/` | One file per platform, official APIs only |
| Video and voice | `src/media.mjs`, `voice/` | Looks, narrator (Kokoro, on the processor), captions, levels, long videos |
| Database | `migrations/` | Postgres. Three logins, each with the least it needs |

```
npm ci --ignore-scripts
npm test                  # everything, in a Postgres in memory
npm run stress            # 2, 5, 10 and 50 made up babies through a week, and the break-it tests
node tools/leak-scan.mjs  # before every push
```

* [Where each part runs, and the free limits](docs/WHERE_IT_RUNS.md)
* [Setting it up, step by step](docs/SETUP.md)
* [Adding a baby](docs/NEW_BABY.md)

What it will never do: scrape, fake engagement, hide that it is automatic, pretend to be in another country, clone a real person's voice, or change its own code, limits or style guides.

Fonts: Anton and Courier Prime, SIL Open Font License 1.1 (`fonts/`). Voice model: Kokoro-82M, Apache 2.0, downloaded separately and checked by SHA-256.
