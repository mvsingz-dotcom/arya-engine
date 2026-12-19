// The database over the network. Alone in this file so the Cloudflare clock doesn't have to carry the test database.
import postgres from 'postgres';

export function connect(url) {
  if (!url) throw new Error('the database address is not set');
  const sql = postgres(url, { max: 3, prepare: false, connect_timeout: 15, idle_timeout: 5, onnotice: () => {} });
  const wrap = (s) => ({ q: async (t, p = []) => [...(await s.unsafe(t, p))], tx: (f) => s.begin((x) => f(wrap(x))), end: () => sql.end({ timeout: 5 }) });
  return wrap(sql);
}
