// Daily numbers, read only, official APIs. Each function gets ONE baby's login and answers with rows for the table "numbers".
// What isn't given by a platform stays 0 and is never guessed.
import { call } from './adapters/http.mjs';

const bearer = (t) => ({ headers: { Authorization: `Bearer ${t.access_token}` } });
export const readers = {
  // Permission: yt-analytics.readonly
  async youtube({ token, ids, day, fetchFn }) {
    const out = [];
    for (let i = 0; i < ids.length; i += 200) {
      const u = new URL('https://youtubeanalytics.googleapis.com/v2/reports');
      for (const [k, v] of Object.entries({ ids: 'channel==MINE', startDate: day, endDate: day, metrics: 'views,estimatedMinutesWatched,likes,shares,comments', dimensions: 'video', filters: `video==${ids.slice(i, i + 200).join(',')}`, maxResults: 200, sort: '-views' })) u.searchParams.set(k, String(v));
      const { body } = await call(fetchFn, u.href, bearer(token));
      for (const r of body.rows ?? []) out.push({ remote_id: r[0], views: r[1], watch_seconds: Math.round(r[2] * 60), likes: r[3], shares: r[4], comments: r[5] });
    }
    return out;
  },
  // Permission: video.list. TikTok gives totals, not days: the caller turns them into days. Watch time isn't offered.
  async tiktok({ token, ids, fetchFn }) {
    const out = [];
    for (let i = 0; i < ids.length; i += 20) {
      const { body } = await call(fetchFn, 'https://open.tiktokapis.com/v2/video/query/?fields=id,view_count,like_count,share_count,comment_count', { method: 'POST', headers: { ...bearer(token).headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ filters: { video_ids: ids.slice(i, i + 20) } }) });
      for (const v of body.data?.videos ?? []) out.push({ remote_id: v.id, total: true, views: v.view_count, watch_seconds: 0, likes: v.like_count, shares: v.share_count, comments: v.comment_count });
    }
    return out;
  },
  // Permission: instagram_business_manage_insights
  async instagram({ token, ids, fetchFn }) {
    const out = [];
    for (const id of ids) {
      const { body } = await call(fetchFn, `https://graph.instagram.com/v25.0/${id}/insights?metric=views,likes,shares,comments,ig_reels_video_view_total_time`, bearer(token));
      const m = Object.fromEntries((body.data ?? []).map((d) => [d.name, d.values?.[0]?.value ?? d.total_value?.value ?? 0]));
      out.push({ remote_id: id, total: true, views: m.views ?? 0, watch_seconds: Math.round((m.ig_reels_video_view_total_time ?? 0) / 1000), likes: m.likes ?? 0, shares: m.shares ?? 0, comments: m.comments ?? 0 });
    }
    return out;
  },
  // Permission: read_insights
  async facebook({ token, ids, fetchFn }) {
    const out = [];
    for (const id of ids) {
      const { body } = await call(fetchFn, `https://graph.facebook.com/v25.0/${id}/video_insights?metric=blue_reels_play_count,post_video_view_time`, bearer(token));
      const m = Object.fromEntries((body.data ?? []).map((d) => [d.name, d.values?.[0]?.value ?? 0]));
      out.push({ remote_id: id, total: true, views: m.blue_reels_play_count ?? 0, watch_seconds: Math.round((m.post_video_view_time ?? 0) / 1000), likes: 0, shares: 0, comments: 0 });
    }
    return out;
  },
};

/** Saves one baby's rows for one day. Totals become "since the last time we looked". Only this baby's own posts are accepted. */
export async function saveNumbers(db, baby, platform, day, rows) {
  let n = 0;
  for (const r of rows) {
    const [p] = await db.q(`select video from posts where baby = $1 and platform = $2 and remote_id = $3 and status = 'posted'`, [baby, platform, String(r.remote_id)]);
    if (!p) continue;
    const [b] = r.total ? await db.q(`select coalesce(sum(views),0)::int as views, coalesce(sum(watch_seconds),0)::int as watch_seconds, coalesce(sum(likes),0)::int as likes, coalesce(sum(shares),0)::int as shares, coalesce(sum(comments),0)::int as comments from numbers where video = $1 and platform = $2 and day < $3`, [p.video, platform, day]) : [{}];
    const v = (k) => Math.max(0, Math.round(Number(r[k] ?? 0) - (b[k] ?? 0)));
    await db.q(`insert into numbers (day, baby, platform, video, views, watch_seconds, likes, shares, comments) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
      on conflict (day, platform, video) do update set views = excluded.views, watch_seconds = excluded.watch_seconds, likes = excluded.likes, shares = excluded.shares, comments = excluded.comments`, [day, baby, platform, p.video, v('views'), v('watch_seconds'), v('likes'), v('shares'), v('comments')]);
    n++;
  }
  return n;
}

/** What works in a niche right now: official search, at most once a day per baby (100 searches a day for the whole project). */
export async function trends(baby, { key, now = new Date(), fetchFn = fetch }) {
  if (!key) throw new Error('no YouTube key for the trend scout');
  const u = new URL('https://www.googleapis.com/youtube/v3/search');
  for (const [k, v] of Object.entries({ part: 'snippet', type: 'video', videoDuration: 'short', order: 'viewCount', maxResults: 25, relevanceLanguage: baby.config.language, q: baby.config.niche, publishedAfter: new Date(now - 7 * 864e5).toISOString() })) u.searchParams.set(k, String(v));
  const { body } = await call(fetchFn, u.href, { headers: { 'X-Goog-Api-Key': key } });
  const count = {};
  for (const i of body.items ?? []) for (const w of new Set(i.snippet.title.toLowerCase().match(/\p{L}{4,}/gu) ?? [])) count[w] = (count[w] ?? 0) + 1;
  // Only words and how often they show up. We study what people like, we never copy a title or a video.
  return Object.entries(count).filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([word, n]) => ({ word, n }));
}
