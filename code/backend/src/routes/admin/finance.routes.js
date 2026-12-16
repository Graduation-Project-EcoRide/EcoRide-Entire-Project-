const { route } = require('../registry');
const { validate, z, id, reason, isoDateTime } = require('../../lib/validate');
const { pageQuery } = require('../../lib/pagination');
const { requireAdmin } = require('../../middleware/auth');
const { TOPUP_REJECT } = require('../../config/reasonCodes');
const c = require('../../controllers/admin/finance.controller');

const TYPES = ['topup', 'withdrawal', 'fare', 'deposit_forfeit', 'compensation', 'commission', 'debt_recovery', 'reversal'];
const idParam = z.object({ id }).strict();

const schemas = {
  id: idParam,
  userId: z.object({ userId: id }).strict(),
  reject: z.object({ reasonCode: z.enum(TOPUP_REJECT), note: z.string().trim().max(200).optional() }).strict()
    .refine(b => b.reasonCode !== 'OTHER' || (b.note && b.note.length > 0), { path: ['note'], message: 'Explain the reason when the code is OTHER' }),
  empty: z.object({}).strict(),
  reason: z.object({ reason }).strict(),
  payout: z.object({
    payoutName: z.string().trim().max(150).refine(s => s.split(/\s+/).filter(Boolean).length >= 4, 'Enter the full legal name (four names)'),
    payoutAlias: z.string().trim().min(1).max(50),
    reason,
  }).strict(),
  transactions: z.object({
    ...pageQuery,
    userId: id.optional(),
    type: z.enum(TYPES).optional(),
    status: z.enum(['pending', 'completed', 'rejected']).optional(),
    from: isoDateTime.optional(),
    to: isoDateTime.optional(),
  }).strict(),
};

function register(router) {
  const finance = requireAdmin('finance');
  route(router, 'get', '/admin/finance/topups', finance, c.topups);
  route(router, 'get', '/admin/finance/topups/:id/proof', finance, validate({ params: schemas.id }), c.proof);
  route(router, 'post', '/admin/finance/topups/:id/approve', finance, validate({ params: schemas.id, body: schemas.empty }), c.approveTopup);
  route(router, 'post', '/admin/finance/topups/:id/reject', finance, validate({ params: schemas.id, body: schemas.reject }), c.rejectTopup);
  route(router, 'get', '/admin/finance/withdrawals', finance, c.withdrawals);
  route(router, 'post', '/admin/finance/withdrawals/:id/complete', finance, validate({ params: schemas.id, body: schemas.empty }), c.completeWithdrawal);
  route(router, 'post', '/admin/finance/withdrawals/:id/reject', finance, validate({ params: schemas.id, body: schemas.reason }), c.rejectWithdrawal);
  route(router, 'post', '/admin/finance/withdrawals/:id/transfer-failed', finance, validate({ params: schemas.id, body: schemas.reason }), c.transferFailed);
  route(router, 'get', '/admin/finance/transactions', finance, validate({ query: schemas.transactions }), c.transactions);
  route(router, 'post', '/admin/finance/transactions/:id/reverse', finance, validate({ params: schemas.id, body: schemas.reason }), c.reverse);
  route(router, 'post', '/admin/finance/users/:userId/payout', finance, validate({ params: schemas.userId, body: schemas.payout }), c.payout);
}

module.exports = { register };
