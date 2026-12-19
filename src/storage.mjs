// The working bank, behind one small door: media(asset) -> { bytes, stream(from, to), link(), thumb() }.
//   gh:<asset id>[:<thumb id>]   a file in the PRIVATE bank repo's releases. GitHub hands out a link that dies by itself in minutes.
// Another store later (Hugging Face, R2, a disk at home) = another prefix here. Web standard code, runs in the clock too.
export function githubBank({ repo, token, fetchFn = fetch }) {
  const link = async (id) => {
    if (!/^\d+$/.test(id ?? '')) throw new Error('not a bank file');
    const r = await fetchFn(`https://api.github.com/repos/${repo}/releases/assets/${id}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/octet-stream', 'User-Agent': 'arya-engine' }, redirect: 'manual' });
    const to = r.headers.get('location');
    if (r.status !== 302 || !to) throw new Error(`the bank answered ${r.status}${r.status === 401 ? ' (the token has run out)' : ''}`);
    if (!/\.githubusercontent\.com$/.test(new URL(to).hostname)) throw new Error('the bank sent us somewhere else');
    return to;
  };
  return async (asset, bytes) => {
    const [kind, id, thumb] = String(asset).split(':');
    if (kind !== 'gh') throw new Error(`no bank for ${kind}`);
    const open = async (which, range) => { const r = await fetchFn(await link(which), range ? { headers: { Range: `bytes=${range[0]}-${range[1]}` } } : {}); if (!r.ok) throw new Error(`the bank file answered ${r.status}`); if (range && r.status !== 206) throw new Error('the bank ignored the range'); return r.body; };
    return { bytes, stream: (a, b) => open(id, a === undefined ? null : [a, b]), link: () => link(id), ...(thumb ? { thumb: () => open(thumb) } : {}) };
  };
}
