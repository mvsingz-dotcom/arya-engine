// The watchdog. It lives somewhere else than Mama (a Cloudflare cron), so it still works when her machine doesn't.
import { alert } from './poster.mjs';

export const HOUR = 60 * 60000, LATE = 75 * 60000, SILENT = 135 * 60000;

/**
 * start() asks Mama's machine to run her now. Every full hour she is started anyway. If no GOOD run finished for
 * 75 minutes she is started again; after 135 minutes the owner is told. A red run doesn't count as a heartbeat.
 */
export async function watch(db, now, start) {
  const [s] = await db.q('select stop_all from settings');
  if (s.stop_all) return { stopped: true };
  const [r] = await db.q(`select max(finished_at) filter (where ok) as beat, max(started_at) as tried, min(started_at) as born,
    (select reason from runs where job = 'mama' and ok = false order by id desc limit 1) as reason from runs where job = 'mama'`);
  const [asked] = await db.q(`select max(started_at) as at from runs where job = 'start_mama'`);
  const since = (t) => (t ? now - new Date(t) : Infinity), quiet = r.beat ? since(r.beat) : since(r.born), out = { minutesSinceBeat: Number.isFinite(quiet) ? Math.round(quiet / 60000) : null };
  const due = since(r.tried) >= HOUR - 5 * 60000, late = quiet > LATE;
  if ((due || late) && since(asked?.at) >= 14 * 60000) {
    out.started = true;
    let reason = null;
    try { await start(); } catch (e) { reason = String(e.message).slice(0, 200); out.startFailed = reason; }
    await db.q(`insert into runs (job, started_at, finished_at, ok, reason) values ('start_mama', $1, $1, $2, $3)`, [now, !reason, reason]);
    if (reason && late) await alert(db, 'critical', 'mama_start', `The watchdog can't start Mama: ${reason}`);
  }
  if (quiet > SILENT && Number.isFinite(quiet)) { out.alerted = true; await alert(db, 'critical', 'mama_silent', `Mama has been silent for ${Math.round(quiet / 60000)} minutes. The watchdog tried to restart her.${r.reason ? ` Last reason: ${r.reason}` : ''}`); }
  if (quiet <= LATE) await db.q(`update alerts set closed_at = $1 where kind in ('mama_silent','mama_start') and closed_at is null`, [now]);
  return out;
}

/** Asks GitHub to run Mama's workflow. The token may do exactly this, in exactly one repo. */
export const startOnGitHub = ({ repo, token, workflow = 'mama.yml', fetchFn = fetch }) => async () => {
  if (!repo || !token) throw new Error('ENGINE_REPO or ENGINE_TOKEN is missing');
  const r = await fetchFn(`https://api.github.com/repos/${repo}/actions/workflows/${workflow}/dispatches`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json', 'User-Agent': 'arya-engine' }, body: JSON.stringify({ ref: 'main' }) });
  if (!r.ok) throw new Error(`GitHub answered ${r.status}${r.status === 401 ? ' (the token has run out)' : ''}`);
};
