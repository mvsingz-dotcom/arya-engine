// Every number that comes from a platform, in one place. Read on the official pages on 19 Dec 2026: recheck before trusting.
export const PLATFORMS = ['tiktok', 'youtube', 'instagram', 'facebook', 'x'];
export const STAGGER_MIN = { tiktok: 0, youtube: 5, instagram: 10, facebook: 15, x: 20 };

export const LIMITS = {
  // Per Google Cloud project. ONE project for all babies: their rules ask for exactly one project per app.
  youtube: { uploadsPerProjectDay: 100, unitsPerProjectDay: 10000, perAccountDay: 20, titleMax: 100, textMax: 5000, shortMaxSec: 180 },
  tiktok: { perAccountDay: 15, textMax: 2200, minPayableSec: 61 },       // "typically around 15", shared by all apps
  instagram: { perAccountDay: 50, textMax: 2200, maxSec: 900 },           // their page says 100 and 50: we take 50
  facebook: { perAccountDay: 30, textMax: 2200, maxSec: 90 },             // reels through the API
  x: { perAccountDay: 50, textMax: 280, maxSec: 140 },
};
export const UNITS = { thumbnail: 50, playlist: 50, reply: 50, hide: 50, list: 1 };
export const MIDROLL_SEC = 480;
export const LONG_MIN_SEC = 490, LONG_MAX_SEC = 600;

export const FREE = { gpuHoursWeek: 30, gpuHoursWeekOurs: 25, neonCuHours: 100, neonGb: 1, kvWritesDay: 1000, workerRequestsDay: 100000 };
export const SLOTS = ['07:00', '08:30', '10:00', '11:30', '13:00', '14:30', '16:00', '17:30', '19:00', '20:30'];
export const LONG_SLOT = '19:00';
export const BANK = { wantDays: 7, speedUpDays: 3 };
export const AI_NOTE = 'Made with AI. Story and characters are fictional.';
