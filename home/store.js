// Everything Decoy remembers, in one SQLite file: runs (the point of it), checks, mornings and daily counters.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const MAX_ROWS = 2000;

/** Pass dataDir ':memory:' for a throwaway store. */
export function createStore({ dataDir, now = Date.now }) {
  if (dataDir !== ':memory:') mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(dataDir === ':memory:' ? dataDir : join(dataDir, 'decoy.db'));
  db.exec(`
    CREATE TABLE IF NOT EXISTS runs(name TEXT, version TEXT, ci INTEGER, data TEXT, at INTEGER, PRIMARY KEY(name, version, ci));
    CREATE TABLE IF NOT EXISTS checks(id TEXT PRIMARY KEY, key TEXT, name TEXT, level TEXT, data TEXT, at INTEGER, listed INTEGER);
    CREATE INDEX IF NOT EXISTS checks_at ON checks(at);
    CREATE TABLE IF NOT EXISTS mornings(n INTEGER PRIMARY KEY, data TEXT, at INTEGER);
    CREATE TABLE IF NOT EXISTS counters(day TEXT, kind TEXT, n INTEGER, PRIMARY KEY(day, kind));
    CREATE TABLE IF NOT EXISTS todo(service TEXT, key TEXT, data TEXT, at INTEGER, due INTEGER, tries INTEGER, PRIMARY KEY(service, key));
    CREATE TABLE IF NOT EXISTS kv(key TEXT PRIMARY KEY, value TEXT);
  `);
  const today = () => new Date(now()).toISOString().slice(0, 10);
  const trim = (table) => db.prepare(`DELETE FROM ${table} WHERE rowid NOT IN (SELECT rowid FROM ${table} ORDER BY at DESC, rowid DESC LIMIT ?)`).run(MAX_ROWS);
  // Each kind makes room among its own, so a flood of failed or unlisted checks can't push the public ones out.
  const trimChecks = () => {
    for (const [which, keep] of [['listed=1 AND level IS NOT NULL', MAX_ROWS], ['listed=0 AND level IS NOT NULL', MAX_ROWS], ['level IS NULL', 200]]) {
      db.prepare(`DELETE FROM checks WHERE ${which} AND rowid NOT IN (SELECT rowid FROM checks WHERE ${which} ORDER BY at DESC, rowid DESC LIMIT ?)`).run(keep);
    }
  };

  db.prepare('DELETE FROM counters WHERE day < ?').run(today());

  return {
    getRun(name, version, ci) {
      const row = db.prepare('SELECT data FROM runs WHERE name=? AND version=? AND ci=?').get(name, version, ci ? 1 : 0);
      return row ? JSON.parse(row.data) : undefined;
    },
    /** When a run was saved, or 0. */
    runAt(name, version, ci) {
      return db.prepare('SELECT at FROM runs WHERE name=? AND version=? AND ci=?').get(name, version, ci ? 1 : 0)?.at ?? 0;
    },
    saveRun(name, version, ci, run) {
      db.prepare('INSERT OR REPLACE INTO runs(name,version,ci,data,at) VALUES(?,?,?,?,?)').run(name, version, ci ? 1 : 0, JSON.stringify(run), now());
      trim('runs');
    },
    counts() {
      return db.prepare('SELECT COUNT(DISTINCT name) AS tried, COUNT(DISTINCT name || \'@\' || version) AS versions FROM runs').get();
    },

    /** `listed` is false for the owner's morning checks of nothing new, so they stay out of /api/recent. */
    saveCheck(key, view, listed = true) {
      db.prepare('INSERT OR REPLACE INTO checks(id,key,name,level,data,at,listed) VALUES(?,?,?,?,?,?,?)')
        .run(view.id, key, view.name, view.verdict?.level ?? null, JSON.stringify(view), now(), listed ? 1 : 0);
      trimChecks();
    },
    getCheck(id) {
      const row = db.prepare('SELECT data FROM checks WHERE id=?').get(id);
      return row ? JSON.parse(row.data) : undefined;
    },
    isListed: (id) => db.prepare('SELECT listed FROM checks WHERE id=?').get(id)?.listed === 1,
    /** The latest check of this version that anyone may see. */
    publicCheck(name, version) {
      return db.prepare('SELECT data FROM checks WHERE name=? AND listed=1 AND level IS NOT NULL ORDER BY at DESC LIMIT 20').all(name)
        .map((r) => JSON.parse(r.data)).find((v) => v.to === version);
    },
    /** Newest first, one per name and versions. */
    recent(limit = 30) {
      return db.prepare('SELECT data, MAX(at) AS at FROM checks WHERE listed=1 AND level IS NOT NULL GROUP BY key ORDER BY at DESC LIMIT ?')
        .all(limit).map((r) => ({ view: JSON.parse(r.data), at: r.at }));
    },

    saveMorning(morning) {
      db.prepare('INSERT INTO mornings(data,at) VALUES(?,?)').run(JSON.stringify(morning), now());
      db.prepare('DELETE FROM mornings WHERE n NOT IN (SELECT n FROM mornings ORDER BY n DESC LIMIT 100)').run();
    },
    /** The ones anyone may see. */
    mornings(limit = 14) {
      return db.prepare('SELECT data FROM mornings ORDER BY n DESC').all().map((r) => JSON.parse(r.data)).filter((m) => !m.hidden).slice(0, limit);
    },

    /** Counts one against today's cap; false when the cap is used up. */
    reserve(kind, cap) {
      if (cap <= 0) return false;
      return db.prepare(`INSERT INTO counters(day,kind,n) VALUES(?,?,1)
        ON CONFLICT(day,kind) DO UPDATE SET n=n+1 WHERE n < ?`).run(today(), kind, cap).changes > 0;
    },
    used(kind) {
      return db.prepare('SELECT n FROM counters WHERE day=? AND kind=?').get(today(), kind)?.n ?? 0;
    },
    /** Work that has to survive a restart. The same key again replaces what was waiting. */
    addTodo(service, key, data) {
      db.prepare('INSERT OR REPLACE INTO todo(service,key,data,at,due,tries) VALUES(?,?,?,?,0,0)').run(service, key, JSON.stringify(data), now());
      // A service nobody connected would gather work for ever.
      db.prepare('DELETE FROM todo WHERE service=? AND rowid NOT IN (SELECT rowid FROM todo WHERE service=? ORDER BY at DESC, rowid DESC LIMIT 500)').run(service, service);
    },
    nextTodo(services) {
      if (!services.length) return undefined;
      const row = db.prepare(`SELECT * FROM todo WHERE due <= ? AND service IN (${services.map(() => '?').join()}) ORDER BY key LIKE 'morning %' DESC, at, rowid LIMIT 1`).get(now(), ...services);
      return row && { ...row, data: JSON.parse(row.data) };
    },
    // Only the row that was worked on: a newer one under the same key stays.
    finishTodo: ({ service, key, at }) => { db.prepare('DELETE FROM todo WHERE service=? AND key=? AND at=?').run(service, key, at); },
    putOff: ({ service, key, at }, due, tries) => { db.prepare('UPDATE todo SET due=?, tries=? WHERE service=? AND key=? AND at=?').run(due, tries, service, key, at); },
    todo: () => db.prepare('SELECT COUNT(*) AS n FROM todo').get().n,
    get(key) {
      const row = db.prepare('SELECT value FROM kv WHERE key=?').get(key);
      return row ? JSON.parse(row.value) : undefined;
    },
    set(key, value) {
      db.prepare('INSERT INTO kv(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, JSON.stringify(value));
    },
    close() { db.close(); },
  };
}
