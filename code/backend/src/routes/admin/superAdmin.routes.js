const { route } = require('../registry');
const { validate, z, password, reason, id, isoDateTime } = require('../../lib/validate');
const { pageQuery } = require('../../lib/pagination');
const { requireAdmin } = require('../../middleware/auth');
const { ROLES } = require('../../db/adminRepo');
const c = require('../../controllers/admin/superAdmin.controller');

// A setting value may arrive as text or as a number; it is stored as text.
const settingValue = z.union([z.string().trim().min(1).max(20), z.number().finite()]).transform(String);

const schemas = {
  page: z.object(pageQuery).strict(),
  adminId: z.object({ id }).strict(),
  createAdmin: z.object({
    fullName: z.string().trim().min(1).max(100),
    username: z.string().regex(/^[a-z0-9_.]{3,50}$/, 'Use 3 to 50 characters: a-z, 0-9, "_" and "."'),
    password,
    role: z.enum(ROLES),
  }).strict(),
  deactivate: z.object({ reason }).strict(),
  settingKey: z.object({ key: z.string().min(1).max(50) }).strict(),
  setting: z.object({ value: settingValue, reason }).strict(),
  audit: z.object({
    ...pageQuery,
    adminId: id.optional(),
    action: z.string().min(1).max(50).optional(),
    targetType: z.string().min(1).max(30).optional(),
    targetId: id.optional(),
    from: isoDateTime.optional(),
    to: isoDateTime.optional(),
  }).strict(),
  broadcast: z.object({ message: z.string().trim().min(1).max(300), downtimeStartsAt: isoDateTime }).strict(),
};

function register(router) {
  const superAdmin = requireAdmin('super_admin');
  route(router, 'get', '/admin/admins', superAdmin, validate({ query: schemas.page }), c.listAdmins);
  route(router, 'post', '/admin/admins', superAdmin, validate({ body: schemas.createAdmin }), c.createAdmin);
  route(router, 'post', '/admin/admins/:id/deactivate', superAdmin, validate({ params: schemas.adminId, body: schemas.deactivate }), c.deactivateAdmin);
  route(router, 'get', '/admin/settings', superAdmin, c.getSettings);
  route(router, 'put', '/admin/settings/:key', superAdmin, validate({ params: schemas.settingKey, body: schemas.setting }), c.updateSetting);
  route(router, 'get', '/admin/audit-log', superAdmin, validate({ query: schemas.audit }), c.listAudit);
  route(router, 'post', '/admin/broadcasts', superAdmin, validate({ body: schemas.broadcast }), c.sendBroadcast);
}

module.exports = { register };
