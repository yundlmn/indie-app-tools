// Rank alerts, kept in Cloudflare D1 (binding: DB) next to the site stats.
//   alert_subs     a browser's push subscription: the push service URL and
//                  its two keys. No name, email or IP address.
//   alert_watches  what that browser watches: one row per app (App Store or
//                  Google Play; country, category, chart), up to MAX_PER_SUB
//   alert_state    the last known rank per watch, country and chart
//                  ('cat' = the watched category, 'all' = the overall chart);
//                  a row exists only while the app is in the top 100
//   alert_outbox   notifications waiting to be sent
// A subscription not seen for SUB_TTL (the page refreshes it on every visit to
// App Ranking) is deleted with everything that belongs to it.

export const MAX_PER_SUB = 5;
export const MAX_WATCHES = 5000;
const SUB_TTL = 183 * 24 * 3600e3;
const MOVE = 10; // places moved (since the last notification) worth telling

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS alert_subs (id INTEGER PRIMARY KEY, endpoint TEXT UNIQUE NOT NULL, p256dh TEXT NOT NULL,
     auth TEXT NOT NULL, lang TEXT NOT NULL, seen INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS alert_watches (id INTEGER PRIMARY KEY, sub INTEGER NOT NULL, app TEXT NOT NULL, name TEXT NOT NULL,
     icon TEXT NOT NULL, country TEXT NOT NULL, chart TEXT NOT NULL, genre TEXT NOT NULL, genre_name TEXT NOT NULL,
     primed_hourly INTEGER NOT NULL DEFAULT 0, primed_daily INTEGER NOT NULL DEFAULT 0, last_move TEXT NOT NULL DEFAULT '',
     UNIQUE (sub, app))`,
  `CREATE TABLE IF NOT EXISTS alert_state (watch INTEGER NOT NULL, country TEXT NOT NULL, scope TEXT NOT NULL, rank INTEGER NOT NULL,
     best INTEGER NOT NULL, noted INTEGER NOT NULL, PRIMARY KEY (watch, country, scope))`,
  'CREATE TABLE IF NOT EXISTS alert_outbox (id INTEGER PRIMARY KEY, sub INTEGER NOT NULL, payload TEXT NOT NULL)',
];

let ready = null;

// Columns added after the first version (ALTER TABLE fails once they exist).
const MIGRATIONS = ["ALTER TABLE alert_watches ADD COLUMN store TEXT NOT NULL DEFAULT 'apple'"];

export async function openAlerts(db) {
  ready ??= db
    .batch(SCHEMA.map((sql) => db.prepare(sql)))
    .then(() => Promise.all(MIGRATIONS.map((sql) => db.prepare(sql).run().catch(() => {}))))
    .catch((err) => {
      ready = null;
      throw err;
    });
  await ready;

  const forget = (sub) => [
    db.prepare('DELETE FROM alert_state WHERE watch IN (SELECT id FROM alert_watches WHERE sub = ?1)').bind(sub),
    db.prepare('DELETE FROM alert_watches WHERE sub = ?1').bind(sub),
    db.prepare('DELETE FROM alert_outbox WHERE sub = ?1').bind(sub),
    db.prepare('DELETE FROM alert_subs WHERE id = ?1').bind(sub),
  ];
  const findSub = (endpoint) => db.prepare('SELECT id FROM alert_subs WHERE endpoint = ?1').bind(endpoint).first('id');
  const listWatches = async (sub) =>
    (await db.prepare('SELECT store, app, name, icon, country, chart, genre, genre_name AS genreName FROM alert_watches WHERE sub = ?1 ORDER BY id').bind(sub).all())
      .results;

  return {
    // This browser's watches; also marks it as still in use.
    async list(endpoint) {
      const sub = await findSub(endpoint);
      if (!sub) return [];
      await db.prepare('UPDATE alert_subs SET seen = ?2 WHERE id = ?1').bind(sub, Date.now()).run();
      return listWatches(sub);
    },

    // Adds or replaces the watch for w.app. Returns { watches } or { error }.
    async watch(subscription, lang, w) {
      const { endpoint, keys } = subscription;
      await db
        .prepare(
          `INSERT INTO alert_subs (endpoint, p256dh, auth, lang, seen) VALUES (?1, ?2, ?3, ?4, ?5)
           ON CONFLICT(endpoint) DO UPDATE SET p256dh = ?2, auth = ?3, lang = ?4, seen = ?5`,
        )
        .bind(endpoint, keys.p256dh, keys.auth, lang, Date.now())
        .run();
      const sub = await findSub(endpoint);
      const existing = await db.prepare('SELECT id FROM alert_watches WHERE sub = ?1 AND app = ?2').bind(sub, w.app).first('id');
      if (!existing) {
        const [mine, all] = await db.batch([
          db.prepare('SELECT COUNT(*) AS n FROM alert_watches WHERE sub = ?1').bind(sub),
          db.prepare('SELECT COUNT(*) AS n FROM alert_watches'),
        ]);
        if (mine.results[0].n >= MAX_PER_SUB) return { error: 'limit' };
        if (all.results[0].n >= MAX_WATCHES) return { error: 'full' };
      }
      // A changed store, category or chart starts over: new baseline, no stale ranks.
      await db.batch([
        db.prepare('DELETE FROM alert_state WHERE watch = ?1').bind(existing ?? -1),
        db
          .prepare(
            `INSERT INTO alert_watches (sub, app, name, icon, country, chart, genre, genre_name, store) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
             ON CONFLICT(sub, app) DO UPDATE SET name = ?3, icon = ?4, country = ?5, chart = ?6, genre = ?7, genre_name = ?8, store = ?9,
               primed_hourly = 0, primed_daily = 0, last_move = ''`,
          )
          .bind(sub, w.app, w.name, w.icon, w.country, w.chart, w.genre, w.genreName, w.store),
      ]);
      return { watches: await listWatches(sub) };
    },

    // Stops one app's alerts, or all of this browser's (app = null).
    async unwatch(endpoint, app) {
      const sub = await findSub(endpoint);
      if (!sub) return [];
      const left = await db.prepare('SELECT COUNT(*) AS n FROM alert_watches WHERE sub = ?1 AND app != ?2').bind(sub, app ?? '').first('n');
      if (!app || !left) {
        await db.batch(forget(sub));
        return [];
      }
      await db.batch([
        db.prepare('DELETE FROM alert_state WHERE watch IN (SELECT id FROM alert_watches WHERE sub = ?1 AND app = ?2)').bind(sub, app),
        db.prepare('DELETE FROM alert_watches WHERE sub = ?1 AND app = ?2').bind(sub, app),
      ]);
      return listWatches(sub);
    },

    // Everything the job has to check; drops subscriptions nobody has used in a while.
    async plan() {
      const old = await db.prepare('SELECT id FROM alert_subs WHERE seen < ?1').bind(Date.now() - SUB_TTL).all();
      if (old.results.length) await db.batch(old.results.flatMap((r) => forget(r.id)));
      return (await db.prepare('SELECT id, store, app, country, chart, genre FROM alert_watches').all()).results;
    },

    // Compares fresh ranks with the stored ones and queues notifications.
    //   hourly results: [{ id, cat?, all? }]   rank or null, the watch's own store
    //   daily results:  [{ id, cat: { country: rank or null } }]   every other store
    // A chart that couldn't be loaded is simply absent. Returns how many were queued.
    async report(mode, results, texts) {
      if (!results.length) return 0;
      const ids = results.map((r) => Number(r.id)).filter(Number.isInteger);
      const marks = ids.map((_, i) => `?${i + 1}`).join(',');
      const [watches, states] = await db.batch([
        db.prepare(`SELECT w.*, s.lang FROM alert_watches w JOIN alert_subs s ON s.id = w.sub WHERE w.id IN (${marks})`).bind(...ids),
        db.prepare(`SELECT * FROM alert_state WHERE watch IN (${marks})`).bind(...ids),
      ]);
      const byId = new Map(watches.results.map((w) => [w.id, w]));
      const state = new Map(states.results.map((s) => [`${s.watch}|${s.country}|${s.scope}`, s]));
      const today = new Date().toISOString().slice(0, 10);
      const steps = [];
      let queued = 0;
      const queue = (w, payload) => {
        steps.push(db.prepare('INSERT INTO alert_outbox (sub, payload) VALUES (?1, ?2)').bind(w.sub, JSON.stringify(payload)));
        queued++;
      };
      const save = (w, country, scope, rank, prev, noted) =>
        steps.push(
          rank
            ? db
                .prepare('INSERT OR REPLACE INTO alert_state (watch, country, scope, rank, best, noted) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
                .bind(w.id, country, scope, rank, Math.min(rank, prev?.best ?? rank), noted)
            : db.prepare('DELETE FROM alert_state WHERE watch = ?1 AND country = ?2 AND scope = ?3').bind(w.id, country, scope),
        );

      for (const r of results) {
        const w = byId.get(Number(r.id));
        if (!w) continue;

        if (mode === 'hourly') {
          const events = [];
          for (const scope of ['all', 'cat']) {
            if (!(scope in r)) continue;
            const rank = r[scope] ?? null;
            const prev = state.get(`${w.id}|${w.country}|${scope}`);
            let event = null;
            if (w.primed_hourly) {
              if (rank && !prev) event = { kind: 'enter', rank };
              else if (!rank && prev) event = { kind: 'leave', rank: prev.rank };
              else if (rank && rank < prev.best) event = { kind: 'best', rank, was: prev.noted };
              else if (rank && Math.abs(rank - prev.noted) >= MOVE) event = { kind: rank < prev.noted ? 'up' : 'down', rank, was: prev.noted };
            }
            // Moves are told at most once a day; entering and leaving always.
            const throttled = event && ['best', 'up', 'down'].includes(event.kind) && w.last_move === today;
            if (event && !throttled) events.push({ ...event, scope });
            save(w, w.country, scope, rank, prev, event && !throttled ? rank : (prev?.noted ?? rank));
          }
          // One notification per check: the biggest news. Entering the overall
          // chart beats entering the category; otherwise the category matters more.
          const order = ['enter', 'leave', 'best', 'up', 'down'];
          const weight = (e) => order.indexOf(e.kind) * 2 + (e.kind === 'enter' ? e.scope === 'cat' : e.scope === 'all');
          events.sort((x, y) => weight(x) - weight(y));
          if (events[0]) {
            queue(w, texts.hourly(w, events[0]));
            if (['best', 'up', 'down'].includes(events[0].kind)) {
              steps.push(db.prepare('UPDATE alert_watches SET last_move = ?2 WHERE id = ?1').bind(w.id, today));
            }
          }
          if (!w.primed_hourly) steps.push(db.prepare('UPDATE alert_watches SET primed_hourly = 1 WHERE id = ?1').bind(w.id));
        } else {
          const entered = [];
          const left = [];
          for (const [country, rank] of Object.entries(r.cat ?? {})) {
            if (country === w.country) continue; // the hourly check covers it
            const prev = state.get(`${w.id}|${country}|cat`);
            if (w.primed_daily && rank && !prev) entered.push({ country, rank });
            if (w.primed_daily && !rank && prev) left.push({ country, rank: prev.rank });
            if (rank || prev) save(w, country, 'cat', rank ?? null, prev, rank);
          }
          if (entered.length || left.length) queue(w, texts.daily(w, entered.sort((a, b) => a.rank - b.rank), left));
          if (!w.primed_daily) steps.push(db.prepare('UPDATE alert_watches SET primed_daily = 1 WHERE id = ?1').bind(w.id));
        }
      }
      if (steps.length) await db.batch(steps);
      return queued;
    },

    // The next few queued notifications, with where to send them.
    async outbox(limit) {
      return (
        await db
          .prepare('SELECT o.id, o.payload, s.id AS sub, s.endpoint, s.p256dh, s.auth FROM alert_outbox o JOIN alert_subs s ON s.id = o.sub ORDER BY o.id LIMIT ?1')
          .bind(limit)
          .all()
      ).results;
    },

    // Removes sent rows; `gone` are subscriptions the push service says no longer exist.
    async sent(ids, gone) {
      const steps = gone.flatMap(forget);
      if (ids.length) steps.push(db.prepare(`DELETE FROM alert_outbox WHERE id IN (${ids.map((_, i) => `?${i + 1}`).join(',')})`).bind(...ids));
      // Orphans (their subscription was deleted meanwhile).
      steps.push(db.prepare('DELETE FROM alert_outbox WHERE sub NOT IN (SELECT id FROM alert_subs)'));
      await db.batch(steps);
      return db.prepare('SELECT COUNT(*) AS n FROM alert_outbox').first('n');
    },
  };
}
