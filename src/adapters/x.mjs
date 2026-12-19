// X. Built, but OFF: there is no free posting any more ($0.015 a post, $0.20 with a link, prepaid, read 19 Dec 2026).
// To switch it on the owner must put "allow_paid": true inside the login. Never a link in the text.
import { LIMITS } from '../rules.mjs';
import { call, cut } from './http.mjs';

const API = 'https://api.x.com/2', SIZE = 4e6;
export const x = {
  scopes: ['tweet.write', 'media.write', 'users.read'],
  build: ({ video }) => ({ text: cut(`${video.title}\n\n${(video.meta.tags ?? []).slice(0, 2).map((t) => `#${t}`).join(' ')}`.replace(/https?:\/\/\S+/g, ''), LIMITS.x.textMax) }),
  async send({ payload, token, media, fetchFn }) {
    if (token.allow_paid !== true) throw new Error('X costs money and is switched off');
    const auth = { Authorization: `Bearer ${token.access_token}` }, H = { ...auth, 'Content-Type': 'application/json' };
    const { body: i } = await call(fetchFn, `${API}/media/upload/initialize`, { method: 'POST', headers: H, body: JSON.stringify({ media_type: 'video/mp4', total_bytes: media.bytes, media_category: 'tweet_video' }) });
    const id = i.data.id;
    for (let n = 0, from = 0; from < media.bytes; n++, from += SIZE) {
      const f = new FormData();
      f.append('segment_index', String(n));
      f.append('media', new Blob([await new Response(await media.stream(from, Math.min(media.bytes, from + SIZE) - 1)).arrayBuffer()]));
      await call(fetchFn, `${API}/media/upload/${id}/append`, { method: 'POST', headers: auth, body: f });
    }
    await call(fetchFn, `${API}/media/upload/${id}/finalize`, { method: 'POST', headers: H });
    const { body } = await call(fetchFn, `${API}/tweets`, { method: 'POST', headers: H, body: JSON.stringify({ text: payload.text, media: { media_ids: [id] } }) }, { last: true });
    return { id: body.data.id };
  },
};
