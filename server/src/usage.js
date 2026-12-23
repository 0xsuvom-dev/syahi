// Daily limits. Only counts are stored, and only for today (UTC).

const today = () => new Date().toISOString().slice(0, 10);

/** Count one use and return null, or return which limit is used up and count nothing. */
export function take(sql, job, device, limits, day = today()) {
  sql.exec(`CREATE TABLE IF NOT EXISTS counts
    (day TEXT, job TEXT, device TEXT, used INTEGER, PRIMARY KEY (day, job, device))`);
  sql.exec("DELETE FROM counts WHERE day <> ?", day);

  const { total, mine } = sql.exec(
    `SELECT COALESCE(SUM(used), 0) AS total,
            COALESCE(SUM(CASE WHEN device = ? THEN used END), 0) AS mine
     FROM counts WHERE job = ?`, device, job).one();
  if (mine >= limits.device) return "device-limit";
  if (total >= limits.total) return "total-limit";

  sql.exec(`INSERT INTO counts VALUES (?, ?, ?, 1)
    ON CONFLICT DO UPDATE SET used = used + 1`, day, job, device);
  return null;
}
