// TikTok Content Posting API. Two ways:
//   inbox  (default)  the video lands in the app's inbox and the owner finishes it with a tap. Permission: video.upload
//   direct            fully automatic, but public posts need TikTok's audit. Permission: video.publish
import { LIMITS } from '../rules.mjs';
import { call, cut, form } from './http.mjs';

const API = 'https://open.tiktokapis.com/v2';
export const tiktok = {
  scopes: ['video.upload'],
  build: ({ video }) => ({ post_info: { title: cut(video.meta.caption, LIMITS.tiktok.textMax), privacy_level: 'PUBLIC_TO_EVERYONE', disable_comment: false, disable_duet: false, disable_stitch: false, is_aigc: true } }),
  async send({ payload, token, media, fetchFn }) {
    const direct = token.mode === 'direct', H = { Authorization: `Bearer ${token.access_token}`, 'Content-Type': 'application/json; charset=UTF-8' };
    // One piece up to 64 MB, otherwise pieces of 32 MB with the rest in the last one (their rule).
    const size = media.bytes, chunk = size <= 64e6 ? size : 32e6, count = Math.max(1, Math.floor(size / chunk));
    const source_info = { source: 'FILE_UPLOAD', video_size: size, chunk_size: chunk, total_chunk_count: count };
    if (direct) {
      const { body: c } = await call(fetchFn, `${API}/post/publish/creator_info/query/`, { method: 'POST', headers: H, body: '{}' });
      if (!c.data?.privacy_level_options?.includes('PUBLIC_TO_EVERYONE')) throw new Error('TikTok does not allow public posts for this app yet (audit needed)');
    }
    const { body } = await call(fetchFn, `${API}/post/publish/${direct ? 'video' : 'inbox/video'}/init/`, { method: 'POST', headers: H, body: JSON.stringify(direct ? { ...payload, source_info } : { source_info }) });
    if (body.error?.code && body.error.code !== 'ok') throw new Error(`tiktok ${body.error.code}`);
    const to = body.data?.upload_url;
    if (!to || !/(^|\.)tiktokapis\.com$/.test(new URL(to).hostname)) throw new Error('no upload address');
    for (let i = 0; i < count; i++) {
      const from = i * chunk, end = i === count - 1 ? size - 1 : from + chunk - 1;
      await call(fetchFn, to, { method: 'PUT', headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(end - from + 1), 'Content-Range': `bytes ${from}-${end}/${size}` }, body: await media.stream(from, end), duplex: 'half' }, { last: i === count - 1 });
    }
    return { id: body.data.publish_id, note: direct ? null : 'in the TikTok inbox: finish it in the app' };
  },
  async refresh(t, fetchFn, now) {
    const { body } = await call(fetchFn, `${API}/oauth/token/`, form({ client_key: t.client_key, client_secret: t.client_secret, grant_type: 'refresh_token', refresh_token: t.refresh_token }));
    return { ...t, access_token: body.access_token, refresh_token: body.refresh_token, expires_at: +now + body.expires_in * 1000, refresh_expires_at: +now + body.refresh_expires_in * 1000 };
  },
};
