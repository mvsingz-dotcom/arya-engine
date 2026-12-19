// YouTube Data API v3. Permission asked: youtube.upload only (upload + thumbnail). It can't delete anything.
import { LIMITS } from '../rules.mjs';
import { call, cut, form } from './http.mjs';

const UP = 'https://www.googleapis.com/upload/youtube/v3';
export const youtube = {
  scopes: ['https://www.googleapis.com/auth/youtube.upload'],
  build({ baby, video }) {
    const m = video.meta, chapters = m.chapters?.length ? `\n\n${m.chapters.join('\n')}` : '';
    return {
      snippet: { title: cut(video.title, LIMITS.youtube.titleMax), description: cut(`${m.description}${chapters}`, LIMITS.youtube.textMax), tags: (m.tags ?? []).slice(0, 15), categoryId: '24', defaultLanguage: baby.language, defaultAudioLanguage: baby.language },
      // Always said out loud: left empty, YouTube picks "public" and guesses the rest.
      status: { privacyStatus: 'public', selfDeclaredMadeForKids: baby.madeForKids, containsSyntheticMedia: true, embeddable: true, license: 'youtube' },
    };
  },
  async send({ payload, token, media, fetchFn }) {
    if (typeof payload.status.selfDeclaredMadeForKids !== 'boolean') throw new Error('made for kids is not decided');
    const auth = { Authorization: `Bearer ${token.access_token}` };
    const { r } = await call(fetchFn, `${UP}/videos?uploadType=resumable&part=snippet,status`, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json', 'X-Upload-Content-Type': 'video/mp4', 'X-Upload-Content-Length': String(media.bytes) }, body: JSON.stringify(payload) });
    const to = r.headers.get('location');
    if (!to || new URL(to).hostname !== 'www.googleapis.com') throw new Error('no upload address');
    const { body } = await call(fetchFn, to, { method: 'PUT', headers: { ...auth, 'Content-Type': 'video/mp4', 'Content-Length': String(media.bytes) }, body: await media.stream(), duplex: 'half' }, { last: true });
    let units = 1, note = null;
    if (body.id && media.thumb) { // a missing thumbnail is a pity, not a failed post
      try { await call(fetchFn, `${UP}/thumbnails/set?videoId=${encodeURIComponent(body.id)}`, { method: 'POST', headers: { ...auth, 'Content-Type': 'image/jpeg' }, body: await media.thumb() }); units += 50; } catch (e) { note = `thumbnail: ${e.message}`; }
    }
    return { id: body.id, units, note };
  },
  async refresh(t, fetchFn, now) {
    const { body } = await call(fetchFn, 'https://oauth2.googleapis.com/token', form({ client_id: t.client_id, client_secret: t.client_secret, refresh_token: t.refresh_token, grant_type: 'refresh_token' }));
    return { ...t, access_token: body.access_token, expires_at: +now + body.expires_in * 1000 };
  },
};
