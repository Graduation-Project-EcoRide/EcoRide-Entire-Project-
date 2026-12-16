// Turns MySQL errors into stable application error codes.
//   1062 duplicate key            -> CONFLICT
//   3819 CHECK violated           -> INVALID_STATE
//   1644 trigger SIGNAL           -> IMMUTABLE   (append-only audit log / wallet ledger)
//   1452, 1216 missing parent row -> NOT_FOUND_REF  (the same situation is error 1216 on MySQL 8.0.46 and 1452 on 8.4, checked on both)
const CODES = { 1062: 'CONFLICT', 3819: 'INVALID_STATE', 1644: 'IMMUTABLE', 1452: 'NOT_FOUND_REF', 1216: 'NOT_FOUND_REF' };

class DbError extends Error {
  constructor(code, cause) {
    super(cause.sqlMessage || cause.message);
    this.name = 'DbError';
    this.code = code;
    this.errno = cause.errno;
    this.constraint = constraintName(cause);
    this.cause = cause;
  }
}

// "Duplicate entry 'x' for key 'user.uq_user_phone'" -> uq_user_phone ; "Check constraint 'chk_x' is violated." -> chk_x
function constraintName(err) {
  const msg = err.sqlMessage || '';
  const m = msg.match(/for key '(?:[\w]+\.)?([\w]+)'/) || msg.match(/[Cc]onstraint '([\w]+)'/) || msg.match(/CONSTRAINT `([\w]+)`/);
  return m ? m[1] : null;
}

// Returns a DbError for a known MySQL error, otherwise the same error unchanged.
function mapDbError(err) {
  const code = err && CODES[err.errno];
  return code ? new DbError(code, err) : err;
}

// Runs fn and rethrows MySQL errors as DbError.
async function mapErrors(fn) {
  try { return await fn(); } catch (err) { throw mapDbError(err); }
}

module.exports = { DbError, mapDbError, mapErrors, constraintName, CODES };
