const { route } = require('../registry');
const { validate, z, id } = require('../../lib/validate');
const { pageQuery } = require('../../lib/pagination');
const { requireAdmin } = require('../../middleware/auth');
const { VERIFICATION_REJECT } = require('../../config/reasonCodes');
const c = require('../../controllers/admin/verification.controller');

const note = z.string().trim().max(200);
const schemas = {
  page: z.object(pageQuery).strict(),
  driver: z.object({ driverId: id }).strict(),
  document: z.object({ id }).strict(),
  approve: z.object({ note: note.optional() }).strict(),
  reject: z.object({ reasonCode: z.enum(VERIFICATION_REJECT), note: note.optional() }).strict()
    .refine(b => b.reasonCode !== 'OTHER' || (b.note && b.note.length > 0), { path: ['note'], message: 'Explain the reason when the code is OTHER' }),
};

function register(router) {
  const verification = requireAdmin('verification');
  route(router, 'get', '/admin/verification/items', verification, validate({ query: schemas.page }), c.list);
  route(router, 'get', '/admin/verification/items/:driverId', verification, validate({ params: schemas.driver }), c.get);
  route(router, 'get', '/admin/documents/:id/file', verification, validate({ params: schemas.document }), c.file);
  route(router, 'post', '/admin/verification/items/:driverId/approve', verification, validate({ params: schemas.driver, body: schemas.approve }), c.approve);
  route(router, 'post', '/admin/verification/items/:driverId/reject', verification, validate({ params: schemas.driver, body: schemas.reject }), c.reject);
}

module.exports = { register };
