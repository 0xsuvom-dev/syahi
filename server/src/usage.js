// How many recordings each user made today. Only counts are stored, and only for today (UTC).

const today = () => new Date().toISOString().slice(0, 10);

function prepare(sql, day) {
  sql.exec("DROP TABLE IF EXISTS counts"); // from before there were accounts
  sql.exec(`CREATE TABLE IF NOT EXISTS uses
    (day TEXT, job TEXT, user TEXT, used INTEGER, PRIMARY KEY (day, job, user))`);
  sql.exec("DELETE FROM uses WHERE day <> ?", day);
}

export function used(sql, job, user, day = today()) {
  prepare(sql, day);
  return sql.exec("SELECT COALESCE(SUM(used), 0) AS used FROM uses WHERE job = ? AND user = ?", job, user).one().used;
}

/** Count one use and return true, or return false if the limit is reached. */
export function take(sql, job, user, limit, day = today()) {
  if (used(sql, job, user, day) >= limit) return false;
  sql.exec(`INSERT INTO uses VALUES (?, ?, ?, 1)
    ON CONFLICT DO UPDATE SET used = used + 1`, day, job, user);
  return true;
}

export function forget(sql, user) {
  prepare(sql, today());
  sql.exec("DELETE FROM uses WHERE user = ?", user);
}
