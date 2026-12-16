// Admin-editable settings (rates, emission factors, commission, driver minimum balance, match radius).
// Values are read at the moment they are used and stay strings, as stored (e.g. '0.040').
// `conn` is a pool or a connection.
const { mapErrors } = require('./errors');

async function getAll(conn) {
  const [rows] = await conn.query('SELECT setting_key AS k, setting_value AS v FROM setting ORDER BY setting_key');
  return Object.fromEntries(rows.map(r => [r.k, r.v]));
}

async function get(conn, key) {
  const [rows] = await conn.query('SELECT setting_value AS v FROM setting WHERE setting_key = ?', [key]);
  if (rows.length === 0) throw new Error(`Unknown setting: ${key}`);
  return rows[0].v;
}

// Sets a value and returns the previous one. A value that is not a plain non-negative number gives INVALID_STATE.
// The service writes the audit row (action update_setting) in the same transaction.
async function update(conn, key, value) {
  const previous = await get(conn, key);
  await mapErrors(() => conn.query('UPDATE setting SET setting_value = ? WHERE setting_key = ?', [String(value), key]));
  return previous;
}

module.exports = { getAll, get, update };
