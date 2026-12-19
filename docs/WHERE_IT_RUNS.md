# Where each part runs

| Part | Where | Why there |
|---|---|---|
| Clock, watchdog, posting | Cloudflare Worker (`clock/`), or `tools/clock.mjs` on a computer that stays on | Punctual, free, no address for strangers |
| Mama's hour | `tools/mama.mjs`: GitHub Actions for rehearsals, `--loop` on your own computer for daily life | See the warning |
| Making videos | A computer with the bank folder (`tools/bank-finish.mjs`) | Heavy work |
| Memory | Postgres (Neon) | One source of truth |
| Working bank | Releases of a private GitHub repo | Free, no card, private |
| Archive | External disk (`tools/disk-sync.mjs`) | Found by a marker file, never by its letter |

**Warning about GitHub Actions.** Their terms don't allow Actions as a free server for something else than building and testing the repo's software. Tests and rehearsals are fine. A business running there every hour for months is a risk, and a suspension would hit the whole account. So the posting part doesn't run there at all, and Mama can move to any computer without a code change.

**Warning about Kaggle.** Its terms say non-commercial use. The adapter exists and stays off until the owner sets `KAGGLE_TERMS_OK=yes`.

# The free limits (read on 19 Dec 2026)

| Service | Free | 2 babies | When it gets tight |
|---|---|---|---|
| Cloudflare Worker | 5 cron triggers per account, 100,000 calls a day, 50 web calls per wake up | 1 trigger, 288 wake ups a day, at most 4 posts each | Never by count |
| Neon | 100 compute hours a month, 1 GB | about 70 hours, an estimate (asleep between posts) | From the 4th baby the clock uses quarter hours to stay inside |
| GitHub Actions, public repo | Unlimited minutes | about 720 a month | Their terms, not the minutes |
| GitHub releases | 2 GB a file, 1,000 files a release | 14 GB originals and about 9 GB finished | Their "reasonable use" |
| YouTube | 100 uploads a day for the whole Google project | 22 a day | 5 babies: all 11 each still fit. 10 babies: 9 each. 50 babies: 1 each, until Google raises it |
| Kaggle | about 30 GPU hours a week, we stop at 25 | 0 | Off |
