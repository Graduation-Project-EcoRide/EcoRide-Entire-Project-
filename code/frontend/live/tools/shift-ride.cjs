// Device checks of the trip (integration Phase 9): a ride can only be created 90 minutes ahead, but it starts from 15 minutes before
// its departure. This moves a ride of the TEST database to depart `minutes` from now, so the Start button can be tried on a phone.
//   node live/tools/shift-ride.cjs <rideId> [minutes=5]
// Refuses any database but the test one. Reads the database settings from the project's .env through the backend's config.
const path = require("path");
const backend = path.resolve(__dirname, "..", "..", "..", "backend");
const config = require(path.join(backend, "src", "config"));
const { createPool } = require(path.join(backend, "src", "db", "pool"));

(async () => {
  const [rideId, minutes = "5"] = process.argv.slice(2);
  if (!/^\d+$/.test(rideId || "") || !/^-?\d+$/.test(minutes)) {
    console.error("usage: node live/tools/shift-ride.cjs <rideId> [minutes]");
    process.exit(2);
  }
  const pool = createPool(config.db.testName);
  if (pool.pool.config.connectionConfig.database !== config.db.testName) throw new Error("refused: not the test database");
  // DATETIME columns are UTC (database roadmap Part C): the new departure is UTC now + minutes; the arrival keeps its duration
  const [result] = await pool.query(
    "UPDATE ride SET departure_at = UTC_TIMESTAMP() + INTERVAL ? MINUTE WHERE id = ? AND status IN ('available', 'full')",
    [Number(minutes), Number(rideId)],
  );
  console.log(result.affectedRows === 1 ? `ride ${rideId} now departs in ${minutes} minutes` : `ride ${rideId} not changed (missing, or not available/full)`);
  await pool.end();
})().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
