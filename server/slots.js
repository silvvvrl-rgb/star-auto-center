const db = require('./db');
const pad = (n) => String(n).padStart(2, '0');
const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const fromMin = (m) => pad(Math.floor(m / 60)) + ':' + pad(m % 60);
const setting = (k, d) => { const r = db.prepare('SELECT value FROM content WHERE key=?').get(k); return r && r.value !== '' ? Number(r.value) : d; };

function slotsFor(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
  const d = new Date(date + 'T12:00:00');
  if (isNaN(d)) return [];
  const now = new Date();
  const maxDays = setting('setting.max_days_ahead', 60);
  if (d - now > maxDays * 864e5) return [];
  const h = db.prepare('SELECT * FROM business_hours WHERE weekday=?').get(d.getDay());
  if (!h || h.closed) return [];
  if (db.prepare('SELECT 1 FROM blocked_slots WHERE date=? AND time IS NULL').get(date)) return [];
  const step = Math.max(15, setting('setting.slot_minutes', 60));
  const cap = Math.max(1, setting('setting.capacity', 1));
  const minAdv = setting('setting.min_advance_hours', 2) * 36e5;
  const blocked = new Set(db.prepare('SELECT time FROM blocked_slots WHERE date=? AND time IS NOT NULL').all(date).map((r) => r.time));
  const taken = {};
  db.prepare("SELECT time, COUNT(*) n FROM appointments WHERE date=? AND status!='cancelled' GROUP BY time").all(date).forEach((r) => { taken[r.time] = r.n; });
  const out = [];
  for (let m = toMin(h.open); m + step <= toMin(h.close); m += step) {
    const t = fromMin(m);
    const future = new Date(`${date}T${t}:00`) - now >= minAdv;
    out.push({ time: t, available: future && !blocked.has(t) && (taken[t] || 0) < cap });
  }
  return out;
}
module.exports = { slotsFor };
