# Setting it up

Works on Windows, macOS and Linux, Intel and ARM. Needs Node 22+, Python 3.12, ffmpeg with libass, and `gh` for the bank.

1. `npm ci --ignore-scripts && npm test`
2. Voice: `python -m venv .venv`, then with that Python `pip install --only-binary :all: --require-hashes -r voice/requirements.lock`. Download the two files named in `voice/models.json` into `voice/models/`. The engine refuses any other file.
3. Database: make a NEW Neon project, set its maximum compute to 0.25, copy the direct address (without `-pooler`) into `.env.local` as `ADMIN_DATABASE_URL=...`, then `node --env-file=.env.local tools/setup-db.mjs`. It makes three small logins by itself.
4. Babies and videos: `tools/baby.mjs save`, `tools/bank-finish.mjs` (shorts), `tools/bank-long.mjs` (long videos from the best shorts), `tools/bank-upload.mjs --folder`, `tools/baby.mjs videos`. Faster finishing with a graphics chip: `VIDEO_ENCODER=h264_qsv` (Intel), `h264_nvenc` (NVIDIA) or `h264_videotoolbox` (Mac). Without it the processor does it, everywhere.
5. Mama: `node --env-file=.env.local tools/mama.mjs`. One good line means it worked.
6. Clock: in `clock/`, `wrangler kv namespace create arya-clock-state`, put the id in `wrangler.toml`, set the secrets `CLOCK_DATABASE_URL`, `ENGINE_REPO`, `ENGINE_TOKEN`, `BANK_REPO`, `BANK_TOKEN`, `TOKEN_KEY`, then `wrangler deploy`. Or run `tools/clock.mjs` at home.
7. Disk: plug it in, `node tools/disk-sync.mjs --init <disk>` once, then `--pair "<folder>=<name>"` as often as you like.

Two GitHub tokens, both fine grained and one repo each: ENGINE_TOKEN (this repo, Actions: write) and BANK_TOKEN (bank repo, Contents: read). They last a year at most.
