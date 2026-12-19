export const cut = (s, n) => ([...String(s ?? '')].length <= n ? String(s ?? '') : `${[...String(s)].slice(0, n - 1).join('')}…`);

/** Calls a platform. Errors carry the platform's own words, never a token. `last` = after this call the post may exist. */
export async function call(fetchFn, url, init = {}, { last = false } = {}) {
  let r;
  try { r = await fetchFn(url, init); } catch { throw Object.assign(new Error('no answer from the platform'), { maybeSent: last }); }
  const text = await r.text();
  let body = {};
  try { body = text ? JSON.parse(text) : {}; } catch { /* not JSON */ }
  if (!r.ok) throw Object.assign(new Error(`${r.status} ${cut(JSON.stringify(body.error ?? body.errors ?? body.title ?? 'error'), 200)}`), { maybeSent: last && r.status >= 500 });
  return { r, body };
}
export const form = (o, headers = {}) => ({ method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers }, body: new URLSearchParams(o).toString() });
export const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
