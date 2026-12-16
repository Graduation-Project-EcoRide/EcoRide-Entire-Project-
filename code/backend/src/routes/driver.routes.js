const { route } = require('./registry');
const { validate, z } = require('../lib/validate');
const { AppError } = require('../lib/errors');
const { requireUser } = require('../middleware/auth');
const { upload } = require('../middleware/upload');
const c = require('../controllers/driver.controller');

const DOCS = ['jpeg', 'png', 'pdf']; // licences and insurance may be photos or a PDF
const upper = s => s.toUpperCase();

// Multipart sends every text field as a string, so numbers are coerced and acceptTerms may be the text "true".
const vehicle = {
  plateNumber: z.string().trim().transform(upper).pipe(z.string().regex(/^[0-9A-Z-]{1,15}$/, 'Use capital letters, digits and "-" (up to 15 characters)')),
  vehicleModel: z.string().trim().min(1).max(60),
  vehicleColor: z.string().trim().min(1).max(30),
  vehicleType: z.enum(['electric', 'hybrid']),
  seatCapacity: z.coerce.number().int().min(2).max(9),
};
const date = z.iso.date({ message: 'Use the format YYYY-MM-DD' });
const terms = z.union([z.boolean(), z.string()]).optional(); // checked by the service: TERMS_NOT_ACCEPTED

const schemas = {
  apply: z.object({ ...vehicle, drivingLicenceExpiry: date, vehicleLicenceExpiry: date, acceptTerms: terms }).strict(),
  vehicleChange: z.object({ ...vehicle, vehicleLicenceExpiry: date }).strict(),
  renewal: z.object({ drivingLicenceExpiry: date.optional(), vehicleLicenceExpiry: date.optional() }).strict(),
};

// A renewal needs at least one licence, and every licence file comes with its expiry date (and the other way round).
function renewalPairs(req, res, next) {
  const body = req.valid.body;
  const pairs = [['drivingLicence', 'drivingLicenceExpiry'], ['vehicleLicence', 'vehicleLicenceExpiry']];
  const sent = pairs.filter(([file]) => req.uploads[file]);
  if (!sent.length) return next(new AppError('FILE_REQUIRED', 'Send at least one renewed licence (drivingLicence or vehicleLicence).'));
  const details = [];
  for (const [file, expiry] of pairs) {
    if (req.uploads[file] && !body[expiry]) details.push({ path: expiry, message: `Send the expiry date of the ${file} you uploaded` });
    if (!req.uploads[file] && body[expiry]) details.push({ path: file, message: `Upload the ${file} that goes with ${expiry}` });
  }
  return details.length ? next(new AppError('VALIDATION_FAILED', 'Some fields are missing or invalid.', details)) : next();
}

function register(router) {
  route(router, 'get', '/driver/profile', requireUser, c.getProfile);
  route(router, 'post', '/driver/application', requireUser,
    upload.fields([{ name: 'drivingLicence', types: DOCS }, { name: 'vehicleLicence', types: DOCS }, { name: 'insurance', types: DOCS }]),
    validate({ body: schemas.apply }), c.apply);
  route(router, 'post', '/driver/renewal', requireUser,
    upload.fields([{ name: 'drivingLicence', types: DOCS, required: false }, { name: 'vehicleLicence', types: DOCS, required: false }]),
    validate({ body: schemas.renewal }), renewalPairs, c.renew);
  route(router, 'post', '/driver/vehicle-change', requireUser,
    upload.fields([{ name: 'vehicleLicence', types: DOCS }, { name: 'insurance', types: DOCS }]),
    validate({ body: schemas.vehicleChange }), c.changeVehicle);
}

module.exports = { register };
