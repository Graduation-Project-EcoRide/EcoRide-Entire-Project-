// JWT access tokens (backend roadmap Part C5, F20). HS256 only. One token per login, no refresh tokens.
//   user token:  { sub, typ: 'user',  tv }        30 days, JWT_USER_SECRET
//   admin token: { sub, typ: 'admin', role, tv }  8 hours,  JWT_ADMIN_SECRET
// `tv` is the account's token_version: every request compares it with the database, so a ban, a password change,
// "log out everywhere" and so on end all older tokens at once.
const jwt = require('jsonwebtoken');
const { AppError } = require('./errors');

const USER_TTL_SEC = 30 * 24 * 3600;
const ADMIN_TTL_SEC = 8 * 3600;
const ALG = 'HS256';

function createTokens({ userSecret, adminSecret }) {
  const sign = (payload, secret, ttl) => {
    const token = jwt.sign(payload, secret, { algorithm: ALG, expiresIn: ttl });
    return { token, expiresAt: new Date(jwt.decode(token).exp * 1000) };
  };
  const verify = (token, secret, typ) => {
    let payload;
    try { payload = jwt.verify(token, secret, { algorithms: [ALG] }); }
    catch (_err) { throw new AppError('UNAUTHENTICATED', 'Sign in again.'); }
    if (payload.typ !== typ || !Number.isInteger(payload.sub) || !Number.isInteger(payload.tv)) throw new AppError('UNAUTHENTICATED', 'Sign in again.');
    return payload;
  };
  return {
    signUserToken: user => sign({ sub: user.id, typ: 'user', tv: user.token_version }, userSecret, USER_TTL_SEC),
    signAdminToken: admin => sign({ sub: admin.id, typ: 'admin', role: admin.role, tv: admin.token_version }, adminSecret, ADMIN_TTL_SEC),
    verifyUserToken: token => verify(token, userSecret, 'user'),
    verifyAdminToken: token => verify(token, adminSecret, 'admin'),
    // For tests: a token with any payload and lifetime (e.g. already expired).
    signRaw: (payload, kind, expiresIn) => jwt.sign(payload, kind === 'admin' ? adminSecret : userSecret, { algorithm: ALG, expiresIn }),
  };
}

module.exports = { createTokens, USER_TTL_SEC, ADMIN_TTL_SEC };
