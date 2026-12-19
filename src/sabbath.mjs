// Sunset from the NOAA solar equations, so "Friday sunset to Saturday sunset" is real, not a guess.
// Default place: Plainfield, Illinois. Accurate to about a minute, which is all we need.
export const PLAINFIELD = { lat: 41.627, lon: -88.204, tz: 'America/Chicago' };

const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;

// Returns sunset as a Date (UTC instant) for the calendar day y-m-d at that place.
export function sunset(y, m, d, { lat, lon } = PLAINFIELD) {
  const jd = Date.UTC(y, m - 1, d) / 86400000 + 2440587.5;
  const n = Math.ceil(jd - 2451545.0 + 0.0008); // whole days since J2000 (the equation wants a day number)
  const Jstar = n - lon / 360;
  const M = (357.5291 + 0.98560028 * Jstar) % 360;
  const C = 1.9148 * Math.sin(rad(M)) + 0.02 * Math.sin(rad(2 * M)) + 0.0003 * Math.sin(rad(3 * M));
  const L = (M + C + 180 + 102.9372) % 360;
  const Jtransit = 2451545.0 + Jstar + 0.0053 * Math.sin(rad(M)) - 0.0069 * Math.sin(rad(2 * L));
  const sinDec = Math.sin(rad(L)) * Math.sin(rad(23.4397));
  const dec = Math.asin(sinDec);
  const cosH = (Math.sin(rad(-0.833)) - Math.sin(rad(lat)) * sinDec) / (Math.cos(rad(lat)) * Math.cos(dec));
  const H = deg(Math.acos(cosH));
  const Jset = Jtransit + H / 360;
  return new Date((Jset - 2440587.5) * 86400000);
}

// Local calendar parts of an instant in a time zone.
export function localParts(date, tz) {
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, wd: p.weekday, hh: +p.hour, mm: +p.minute };
}

// True if the instant falls between Friday sunset and Saturday sunset at that place.
export function isSabbath(date, place = PLAINFIELD) {
  const t = localParts(date, place.tz);
  if (t.wd === 'Fri') return date >= sunset(t.y, t.m, t.d, place);
  if (t.wd === 'Sat') return date < sunset(t.y, t.m, t.d, place);
  return false;
}
