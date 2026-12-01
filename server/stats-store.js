// The anonymous site stats, kept in Cloudflare D1 (binding: DB). Only totals:
//   counters   name → value (visits and the EVENTS below)
//   countries  two-letter code → visits (from Cloudflare's country header)
//   presence   random per-tab id → last seen (ms); rows older than 10 minutes
//              are pruned. The id lives in the visitor's sessionStorage only.
// No IP addresses or other personal data are stored.

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS counters (name TEXT PRIMARY KEY, value INTEGER NOT NULL DEFAULT 0)',
  'CREATE TABLE IF NOT EXISTS countries (code TEXT PRIMARY KEY, visits INTEGER NOT NULL DEFAULT 0)',
  'CREATE TABLE IF NOT EXISTS presence (sid TEXT PRIMARY KEY, seen INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS presence_seen ON presence (seen)',
];

export const EVENTS = ['video', 'icon', 'screenshots', 'carousels', 'niches', 'ranking', 'reviews', 'keywords'];

let ready = null;

export async function openStore(db) {
  // Tables are created on first use (once per worker instance).
  ready ??= db.batch(SCHEMA.map((sql) => db.prepare(sql))).catch((err) => {
    ready = null;
    throw err;
  });
  await ready;

  const inc = (name, n) =>
    db.prepare('INSERT INTO counters (name, value) VALUES (?1, ?2) ON CONFLICT(name) DO UPDATE SET value = value + ?2').bind(name, n);

  return {
    async visit(country) {
      const steps = [inc('visits', 1)];
      if (country) {
        steps.push(
          db.prepare('INSERT INTO countries (code, visits) VALUES (?1, 1) ON CONFLICT(code) DO UPDATE SET visits = visits + 1').bind(country),
        );
      }
      await db.batch(steps);
    },

    async count(name, n) {
      await inc(name, n).run();
    },

    async touch(sid, now) {
      await db.prepare('INSERT INTO presence (sid, seen) VALUES (?1, ?2) ON CONFLICT(sid) DO UPDATE SET seen = ?2').bind(sid, now).run();
      // Occasionally drop tabs that are long gone.
      if (Math.random() < 0.1) await db.prepare('DELETE FROM presence WHERE seen < ?1').bind(now - 10 * 60_000).run();
    },

    async summary(onlineSince) {
      const [counters, online, countries] = await db.batch([
        db.prepare('SELECT name, value FROM counters'),
        db.prepare('SELECT COUNT(*) AS n FROM presence WHERE seen > ?1').bind(onlineSince),
        db.prepare('SELECT COUNT(*) AS n FROM countries'),
      ]);
      const c = Object.fromEntries(counters.results.map((r) => [r.name, r.value]));
      return {
        enabled: true,
        visits: c.visits ?? 0,
        online: online.results[0]?.n ?? 0,
        countries: countries.results[0]?.n ?? 0,
        events: Object.fromEntries(EVENTS.map((e) => [e, c[e] ?? 0])),
      };
    },
  };
}
