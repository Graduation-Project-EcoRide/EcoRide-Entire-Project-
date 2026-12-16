// Runs fn(conn) in one transaction: commit on success, roll back if fn throws, always release the connection.
async function withTransaction(pool, fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    try { await conn.rollback(); } catch (_) { /* the original error matters more */ }
    throw err;
  } finally {
    conn.release();
  }
}

// Like withTransaction, but first takes the MySQL named lock `name` (GET_LOCK) on the same connection, and releases it only AFTER the
// commit or rollback. Use it to serialise work for something that has no row to lock yet, such as "codes sent to this phone": two callers
// with the same name run one after the other, and the second one's reads see what the first one committed.
// The lock is taken before the transaction starts, so the transaction's snapshot is always newer than the previous holder's commit.
async function withNamedLock(pool, name, fn, { timeoutSec = 10 } = {}) {
  const conn = await pool.getConnection();
  let locked = false;
  try {
    const [[row]] = await conn.query('SELECT GET_LOCK(?, ?) AS got', [name, timeoutSec]);
    if (row.got !== 1) throw new Error(`Could not take the named lock ${name} within ${timeoutSec} s`);
    locked = true;
    await conn.beginTransaction();
    try {
      const result = await fn(conn);
      await conn.commit();
      return result;
    } catch (err) {
      try { await conn.rollback(); } catch (_) { /* the original error matters more */ }
      throw err;
    }
  } finally {
    if (locked) await conn.query('SELECT RELEASE_LOCK(?)', [name]).catch(() => {});
    conn.release();
  }
}

// MySQL error 1213: the database picked this transaction as the victim of a lock cycle and rolled it back, so nothing of it happened.
// Runs `fn` (one whole transaction) once more in that case. `fn` must build its result and its notifications from scratch on every call.
// Only for work that is safe to repeat: no side effects outside the database before the commit.
async function retryOnDeadlock(fn) {
  try { return await fn(); } catch (err) {
    if (err && err.errno === 1213) return fn();
    throw err;
  }
}

module.exports = { withTransaction, withNamedLock, retryOnDeadlock };
