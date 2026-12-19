// Wall clock times in each audience's own time zone, summer time included.
import { isSabbath, localParts, PLAINFIELD } from './sabbath.mjs';
export { isSabbath, localParts };

const fmt = new Map();
function offsetMs(ms, tz) {
  if (!fmt.has(tz)) fmt.set(tz, new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }));
  const p = Object.fromEntries(fmt.get(tz).formatToParts(ms).map((x) => [x.type, +x.value]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}

/** The instant when the clock in `tz` shows this day ("2027-01-04") and time ("07:00"), plus extra minutes. */
export function at(day, time, tz, plusMin = 0) {
  const want = Date.parse(`${day}T${time}:00Z`);
  let t = want - offsetMs(want, tz);
  t = want - offsetMs(t, tz);
  return new Date(t + plusMin * 60000);
}
export const dayIn = (date, tz) => { const p = localParts(date, tz); return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`; };
export const addDays = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
export const weekday = (day) => new Date(day + 'T00:00:00Z').getUTCDay(); // 0 = Sunday
export const mondayOf = (day) => addDays(day, -((weekday(day) + 6) % 7));

/** The owner's rest: nothing is posted and nobody is pinged from Friday sunset to Saturday sunset, where the owner lives. */
export const resting = (date, place = PLAINFIELD) => isSabbath(date, place);
