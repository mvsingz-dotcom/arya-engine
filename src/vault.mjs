// Platform tokens at rest: AES-256-GCM, each one tied to its baby, platform and account. Moved to another
// baby's row it simply doesn't open. Web standard code, so it runs in Node and in a Cloudflare Worker.
const enc = new TextEncoder();
const b64 = (u) => btoa(String.fromCharCode(...u));
const un = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
function key(k) {
  const raw = un(k ?? '');
  if (raw.length !== 32) throw new Error('TOKEN_KEY must be 32 bytes in base64');
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
const tie = (a) => enc.encode(`${a.baby}|${a.platform}|${a.external_id}`);

export async function lock(token, account, k) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const c = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: tie(account) }, await key(k), enc.encode(JSON.stringify(token)));
  return `${b64(iv)}.${b64(new Uint8Array(c))}`;
}
export async function unlock(text, account, k) {
  const opened = await key(k);
  try {
    const [iv, c] = String(text).split('.');
    return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: un(iv), additionalData: tie(account) }, opened, un(c))));
  } catch { throw new Error('this login does not belong to this account'); }
}
