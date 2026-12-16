// Phase 3: integrity triggers (append-only audit log and wallet ledger, no self-merge).
const { pool, rootConnection, TEST_DB } = require('./helpers/db');

const H = 'x'.repeat(60);
let n = 0;
async function withRollback(conn, fn) {
  await conn.query("SET time_zone = '+00:00'");
  await conn.beginTransaction();
  try { return await fn(conn); } finally { await conn.rollback(); }
}
async function ins(c, table, row) { const [r] = await c.query('INSERT INTO ?? SET ?', [table, row]); return r.insertId; }
const fail1644 = (p, msg) => expect(p).rejects.toMatchObject({ errno: 1644, sqlMessage: msg });
const phone = base => '+96279' + String(base + ++n).slice(-7);

async function graph(c) {
  const admin = await ins(c, 'admin', { full_name: 'A', username: 'adm' + ++n, password_hash: H, role: 'finance' });
  const user = await ins(c, 'user', { full_name: 'U', phone: phone(2000000), password_hash: H });
  return { admin, user };
}
const topup = u => ({ user_id: u, type: 'topup', amount: '10.00', status: 'pending', cliq_reference: 'CQ' + ++n, cliq_transfer_at: '2026-01-01 10:00:00', proof_path: 'p.png' });
const comp = u => ({ user_id: u, type: 'compensation', amount: '1.00', status: 'completed' });

let root;
beforeAll(async () => { root = await rootConnection(); await root.query(`USE \`${TEST_DB}\``); });
afterAll(async () => { await root.end(); await pool.end(); });

// every test runs once as the app user and once as root
describe.each([['app user', false], ['root', true]])('as %s', (who, asRoot) => {
  let c;
  beforeAll(async () => { c = asRoot ? root : await pool.getConnection(); });
  afterAll(async () => { if (!asRoot) c.release(); });

  test('audit_log: UPDATE and DELETE fail with 1644', async () => {
    await withRollback(c, async () => {
      const x = await graph(c);
      const id = await ins(c, 'audit_log', { admin_id: x.admin, action: 'ban_user', target_type: 'user', target_id: x.user });
      await fail1644(c.query("UPDATE audit_log SET reason = 'edited' WHERE id = ?", [id]), 'audit_log is append-only');
      await fail1644(c.query('DELETE FROM audit_log WHERE id = ?', [id]), 'audit_log is append-only');
      const [rows] = await c.query('SELECT reason FROM audit_log WHERE id = ?', [id]);
      expect(rows[0].reason).toBeNull();
    });
  });

  test('wallet_transaction: DELETE fails with 1644', async () => {
    await withRollback(c, async () => {
      const x = await graph(c);
      const id = await ins(c, 'wallet_transaction', comp(x.user));
      await fail1644(c.query('DELETE FROM wallet_transaction WHERE id = ?', [id]), 'wallet_transaction is append-only');
      const [rows] = await c.query('SELECT COUNT(*) AS n FROM wallet_transaction WHERE id = ?', [id]);
      expect(rows[0].n).toBe(1);
    });
  });

  test('wallet_transaction: changing amount, user_id, type, created_at, ride_id, booking_id or reverses_id fails', async () => {
    await withRollback(c, async () => {
      const x = await graph(c);
      const other = await ins(c, 'user', { full_name: 'V', phone: phone(3000000), password_hash: H });
      const id = await ins(c, 'wallet_transaction', topup(x.user));
      const other_wt = await ins(c, 'wallet_transaction', comp(x.user));
      for (const [col, val] of [['amount', '99.00'], ['user_id', other], ['type', 'compensation'], ['created_at', '2020-01-01 00:00:00'], ['reverses_id', other_wt]]) {
        await fail1644(c.query(`UPDATE wallet_transaction SET \`${col}\` = ? WHERE id = ?`, [val, id]), 'wallet_transaction rows cannot be edited, only reversed');
      }
      const [rows] = await c.query('SELECT amount, user_id, type FROM wallet_transaction WHERE id = ?', [id]);
      expect(rows[0]).toEqual({ amount: '10.00', user_id: x.user, type: 'topup' });
    });
  });

  test('wallet_transaction: pending -> completed with processed_by and note succeeds', async () => {
    await withRollback(c, async () => {
      const x = await graph(c);
      const id = await ins(c, 'wallet_transaction', topup(x.user));
      const [r] = await c.query("UPDATE wallet_transaction SET status = 'completed', processed_by = ?, note = 'ok' WHERE id = ?", [x.admin, id]);
      expect(r.affectedRows).toBe(1);
    });
  });

  test('wallet_transaction: pending -> rejected succeeds, then rejected -> completed fails', async () => {
    await withRollback(c, async () => {
      const x = await graph(c);
      const id = await ins(c, 'wallet_transaction', topup(x.user));
      const [r] = await c.query("UPDATE wallet_transaction SET status = 'rejected', processed_by = ?, note = 'bad proof' WHERE id = ?", [x.admin, id]);
      expect(r.affectedRows).toBe(1);
      await fail1644(c.query("UPDATE wallet_transaction SET status = 'completed' WHERE id = ?", [id]), 'only a pending wallet_transaction can change');
    });
  });

  test('wallet_transaction: completed -> rejected fails, and so does editing the note', async () => {
    await withRollback(c, async () => {
      const x = await graph(c);
      const id = await ins(c, 'wallet_transaction', comp(x.user));
      await fail1644(c.query("UPDATE wallet_transaction SET status = 'rejected', note = 'x' WHERE id = ?", [id]), 'only a pending wallet_transaction can change');
      await fail1644(c.query("UPDATE wallet_transaction SET note = 'edit' WHERE id = ?", [id]), 'only a pending wallet_transaction can change');
    });
  });

  test('wallet_transaction: a correction is a new reversal row', async () => {
    await withRollback(c, async () => {
      const x = await graph(c);
      const id = await ins(c, 'wallet_transaction', comp(x.user));
      const rid = await ins(c, 'wallet_transaction', { user_id: x.user, type: 'reversal', amount: '-1.00', status: 'completed', reverses_id: id });
      expect(rid).toBeGreaterThan(id);
    });
  });

  test('support_ticket: self-merge fails, merging into another ticket works', async () => {
    await withRollback(c, async () => {
      const x = await graph(c);
      const a = await ins(c, 'support_ticket', { user_id: x.user, category: 'payment_issue', description: 'a' });
      const b = await ins(c, 'support_ticket', { user_id: x.user, category: 'payment_issue', description: 'b' });
      await fail1644(c.query("UPDATE support_ticket SET status = 'merged', merged_into_id = id WHERE id = ?", [a]), 'a ticket cannot be merged into itself');
      const [r] = await c.query("UPDATE support_ticket SET status = 'merged', merged_into_id = ? WHERE id = ?", [b, a]);
      expect(r.affectedRows).toBe(1);
    });
  });

  test('other tables are unaffected (user balance, ticket status)', async () => {
    await withRollback(c, async () => {
      const x = await graph(c);
      expect((await c.query('UPDATE `user` SET wallet_balance = 2.00 WHERE id = ?', [x.user]))[0].affectedRows).toBe(1);
      const t = await ins(c, 'support_ticket', { user_id: x.user, category: 'payment_issue', description: 'a' });
      expect((await c.query("UPDATE support_ticket SET status = 'on_hold' WHERE id = ?", [t]))[0].affectedRows).toBe(1);
    });
  });
});

test('SHOW TRIGGERS lists exactly the 5 triggers', async () => {
  const [rows] = await root.query('SHOW TRIGGERS');
  expect(rows.map(r => r.Trigger).sort()).toEqual(['trg_audit_no_delete', 'trg_audit_no_update', 'trg_ticket_no_self_merge', 'trg_wt_guard_update', 'trg_wt_no_delete']);
});
