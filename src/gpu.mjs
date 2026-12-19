// The free graphics card budget. The hours are booked BEFORE a job starts and corrected after, so two jobs can't both
// think there is room. Kaggle gives about 30 hours a week; we stop at 25.
import { FREE } from './rules.mjs';
import { mondayOf } from './time.mjs';

const dayOf = (now) => now.toISOString().slice(0, 10);
export async function hoursLeft(db, now = new Date()) {
  const [r] = await db.q(`select coalesce(sum(amount), 0)::float as n from used where what = 'gpu_hours' and day >= $1`, [mondayOf(dayOf(now))]);
  return Math.max(0, FREE.gpuHoursWeekOurs - r.n);
}
export async function book(db, hours, now = new Date()) {
  if (!(hours > 0 && hours <= 12)) throw new Error('a job takes between 0 and 12 hours');
  return db.tx(async (t) => {
    await t.q(`select pg_advisory_xact_lock(742001)`); // one booking at a time
    const [r] = await t.q(`select coalesce(sum(amount), 0)::float as n from used where what = 'gpu_hours' and day >= $1`, [mondayOf(dayOf(now))]);
    if (r.n + hours > FREE.gpuHoursWeekOurs) return null;
    await t.q(`insert into used (day, what, who, amount) values ($1, 'gpu_hours', 'kaggle', $2) on conflict (day, what, who) do update set amount = used.amount + excluded.amount`, [dayOf(now), hours]);
    return { day: dayOf(now), hours };
  });
}
export const settle = (db, booking, really) => db.q(`update used set amount = greatest(0, amount + $2) where day = $1 and what = 'gpu_hours' and who = 'kaggle'`, [booking.day, really - booking.hours]);

/** The exact command, as a list (no shell). Never sent unless the owner said yes to Kaggle's terms (KAGGLE_TERMS_OK=yes). */
export function kaggleCommand(folder, hours, env = process.env) {
  if (env.KAGGLE_TERMS_OK !== 'yes') throw new Error('Kaggle is off: its terms say non-commercial use only, the owner has to decide');
  return ['kaggle', ['kernels', 'push', '-p', folder, '--accelerator', 'NvidiaTeslaT4', '-t', String(Math.round(hours * 3600))]];
}
