const { route } = require('./registry');
const { validate, z, money, isoDateTime } = require('../lib/validate');
const { pageQuery } = require('../lib/pagination');
const { requireUser } = require('../middleware/auth');
const { upload } = require('../middleware/upload');
const c = require('../controllers/wallet.controller');

const schemas = {
  page: z.object(pageQuery).strict(),
  // multipart: every field arrives as text
  topup: z.object({
    amount: money('1.00', '500.00'),
    cliqReference: z.string().trim().regex(/^[A-Za-z0-9-]{1,50}$/, 'Use letters, digits and "-" (up to 50 characters)'),
    transferAt: isoDateTime,
  }).strict(),
  withdrawal: z.object({
    amount: money('0.01', '9999.99'),
    payoutName: z.string().trim().max(150).refine(s => s.split(/\s+/).filter(Boolean).length >= 4, 'Enter the full legal name (four names)'),
    payoutAlias: z.string().trim().min(1).max(50),
  }).strict(),
};
function register(router) {
  route(router, 'get', '/wallet', requireUser, c.getWallet);
  route(router, 'get', '/wallet/transactions', requireUser, validate({ query: schemas.page }), c.getTransactions);
  route(router, 'post', '/wallet/topups', requireUser, upload.single('proof', ['jpeg', 'png']), validate({ body: schemas.topup }), withCents, c.postTopup);
  route(router, 'post', '/wallet/withdrawals', requireUser, validate({ body: schemas.withdrawal }), withCents, c.postWithdrawal);
}

// The money() rule already turned the amount into integer cents; the services call that field amountCents.
function withCents(req, res, next) {
  req.valid.body = { ...req.valid.body, amountCents: req.valid.body.amount };
  next();
}

module.exports = { register };
