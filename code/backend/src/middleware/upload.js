// multipart uploads (backend roadmap Part C7): memory storage, at most 5 MB per file and 3 files per request, and the type is decided by
// the file's FIRST BYTES, never by its name or the Content-Type the client claims. Nothing is written to disk here: the service saves
// the files after every check has passed (and removes them again if its transaction fails).
//   upload.single('photo', ['jpeg', 'png'])
//   upload.fields([{ name: 'drivingLicence', types: ['jpeg', 'png', 'pdf'], required: true }, ...])
// Sets req.uploads = { <field>: { buffer, ext, type, size } } for every file that was sent. Text fields are in req.body (strings).
const multer = require('multer');
const { AppError } = require('../lib/errors');

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_FILES = 3;
const EXT = { jpeg: 'jpg', png: 'png', pdf: 'pdf' };

// 'jpeg' | 'png' | 'pdf' | null
function sniff(buffer) {
  const b = buffer;
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b.length >= 5 && b.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf';
  return null;
}

function fields(specs) {
  const parser = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES, files: MAX_FILES } })
    .fields(specs.map(s => ({ name: s.name, maxCount: 1 })));

  return (req, res, next) => parser(req, res, err => {
    // A file over 5 MB is passed on as multer's own error: the error handler answers 413.
    if (err && err.code === 'LIMIT_FILE_SIZE') return next(err);
    if (err) return next(new AppError('VALIDATION_FAILED', `The upload is not valid (${err.code || err.message}).`));
    try {
      const uploads = {};
      for (const spec of specs) {
        const file = req.files && req.files[spec.name] && req.files[spec.name][0];
        if (!file) {
          if (spec.required !== false) throw new AppError('FILE_REQUIRED', `The file "${spec.name}" is required.`, { field: spec.name });
          continue;
        }
        const type = sniff(file.buffer);
        if (!type || !spec.types.includes(type)) {
          throw new AppError('UNSUPPORTED_FILE_TYPE', `"${spec.name}" must be ${spec.types.map(t => t.toUpperCase()).join(', ')}.`, { field: spec.name });
        }
        uploads[spec.name] = { buffer: file.buffer, ext: EXT[type], type, size: file.size };
      }
      req.uploads = uploads;
      return next();
    } catch (e) {
      return next(e);
    }
  });
}

const single = (name, types, { required = true } = {}) => fields([{ name, types, required }]);

module.exports = { upload: { single, fields }, sniff, MAX_BYTES };
