// Private file storage (NFR03, backend roadmap Part C7). Files are never public: they live under UPLOAD_DIR and are served only
// through authenticated endpoints. A stored path is relative, with forward slashes: <kind>/<userId>/<random>.<ext>.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { AppError } = require('./errors');

const KINDS = ['photos', 'documents', 'proofs', 'evidence'];
const MIME = { jpg: 'image/jpeg', png: 'image/png', pdf: 'application/pdf' };

function createFileStore(uploadDir) {
  const root = path.resolve(uploadDir);

  // The absolute path of a stored file, or null if the stored path could point outside the upload folder.
  function resolveSafe(relPath) {
    if (typeof relPath !== 'string' || relPath === '' || relPath.startsWith('/') || relPath.startsWith('\\') || /^[A-Za-z]:/.test(relPath)) return null;
    if (relPath.split(/[\\/]/).includes('..')) return null;
    const abs = path.resolve(root, relPath);
    return abs.startsWith(root + path.sep) ? abs : null;
  }

  return {
    root,

    // Writes the file and returns its relative path.
    async save({ kind, userId, buffer, ext }) {
      if (!KINDS.includes(kind)) throw new RangeError(`kind must be one of ${KINDS.join(', ')}`);
      if (!Object.prototype.hasOwnProperty.call(MIME, ext)) throw new RangeError(`ext must be one of ${Object.keys(MIME).join(', ')}`);
      if (!Number.isInteger(userId)) throw new TypeError('userId must be an integer');
      const rel = `${kind}/${userId}/${crypto.randomUUID()}.${ext}`;
      const abs = path.join(root, ...rel.split('/'));
      await fs.promises.mkdir(path.dirname(abs), { recursive: true });
      await fs.promises.writeFile(abs, buffer, { flag: 'wx' });
      return rel;
    },

    // { stream, size, ext, contentType } or a 404 FILE_MISSING (for example a seeded row that points at a file that was never uploaded).
    async open(relPath) {
      const abs = resolveSafe(relPath);
      if (!abs) throw new AppError('FILE_MISSING', 'The file is not available.');
      let stat;
      try { stat = await fs.promises.stat(abs); } catch (_err) { throw new AppError('FILE_MISSING', 'The file is not available.'); }
      if (!stat.isFile()) throw new AppError('FILE_MISSING', 'The file is not available.');
      const ext = path.extname(abs).slice(1).toLowerCase();
      return { stream: fs.createReadStream(abs), size: stat.size, ext, contentType: MIME[ext] || 'application/octet-stream' };
    },

    // Deletes a file; a file that is already gone is fine.
    async remove(relPath) {
      const abs = resolveSafe(relPath);
      if (abs) await fs.promises.rm(abs, { force: true });
    },

    async exists(relPath) {
      const abs = resolveSafe(relPath);
      if (!abs) return false;
      try { return (await fs.promises.stat(abs)).isFile(); } catch (_err) { return false; }
    },
  };
}

module.exports = { createFileStore, KINDS, MIME };
