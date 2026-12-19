// Instagram and Facebook Reels through Meta's Graph API. Meta fetches the file itself from a short lived private link.
import { LIMITS } from '../rules.mjs';
import { call, cut, form, wait } from './http.mjs';

const V = 'v25.0';
async function ready(check, tries, ms) {
  for (let i = 0; i < tries; i++) { const s = await check(); if (s === 'ok') return; if (s !== 'wait') throw new Error(s); await wait(ms); }
  throw new Error('the platform is still working on the file');
}

export const instagram = {
  scopes: ['instagram_business_basic', 'instagram_business_content_publish'],
  build: ({ video }) => ({ media_type: 'REELS', caption: cut(video.meta.caption, LIMITS.instagram.textMax), share_to_feed: 'true', is_ai_generated: 'true' }),
  async send({ payload, token, account, media, fetchFn, pause = 8000 }) {
    const G = `https://graph.instagram.com/${V}`, H = { Authorization: `Bearer ${token.access_token}` };
    const { body: made } = await call(fetchFn, `${G}/${account.external_id}/media`, form({ ...payload, video_url: await media.link() }, H));
    await ready(async () => {
      const { body } = await call(fetchFn, `${G}/${made.id}?fields=status_code`, { headers: H });
      return { FINISHED: 'ok', IN_PROGRESS: 'wait' }[body.status_code] ?? `instagram ${body.status_code}`;
    }, 10, pause);
    const { body } = await call(fetchFn, `${G}/${account.external_id}/media_publish`, form({ creation_id: made.id }, H), { last: true });
    return { id: body.id };
  },
  async refresh(t, fetchFn, now) { // 60 days, and each renewal gives 60 new ones
    const { body } = await call(fetchFn, `https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(t.access_token)}`);
    return { ...t, access_token: body.access_token, expires_at: +now + body.expires_in * 1000 };
  },
};

export const facebook = {
  scopes: ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts'],
  build: ({ video }) => ({ description: cut(video.meta.caption, LIMITS.facebook.textMax), title: cut(video.title, 100), video_state: 'PUBLISHED', is_ai_generated: 'true' }),
  async send({ payload, token, account, media, fetchFn }) {
    const G = `https://graph.facebook.com/${V}/${account.external_id}/video_reels`, H = { Authorization: `Bearer ${token.access_token}` };
    const { body: s } = await call(fetchFn, G, form({ upload_phase: 'start' }, H));
    await call(fetchFn, `https://rupload.facebook.com/video-upload/${V}/${s.video_id}`, { method: 'POST', headers: { Authorization: `OAuth ${token.access_token}`, file_url: await media.link() } });
    await call(fetchFn, G, form({ ...payload, upload_phase: 'finish', video_id: s.video_id }, H), { last: true });
    return { id: s.video_id };
  },
};
