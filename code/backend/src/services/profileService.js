// The signed-in user's profile, photo, mode and device token, and other people's public profiles (FR06, UC-07, F47).
const { AppError } = require('../lib/errors');
const { iso } = require('../lib/serialize');
const { withTransaction } = require('../db/tx');
const userRepo = require('../db/userRepo');
const driverRepo = require('../db/driverRepo');
const ratingRepo = require('../db/ratingRepo');
const { loadMe } = require('./authService');
const { photoUrl } = require('../serializers/user');

async function getMe(deps, userId) {
  return loadMe(deps.pool, await userRepo.findById(deps.pool, userId));
}

async function updateName(deps, userId, fullName) {
  await withTransaction(deps.pool, conn => userRepo.updateProfile(conn, userId, { fullName }));
  return getMe(deps, userId);
}

// Replaces the photo. The new file is saved first; the old one is removed only after the database points at the new one,
// and the new one is removed again if the database change fails.
async function setPhoto(deps, userId, upload) {
  const newPath = await deps.files.save({ kind: 'photos', userId, buffer: upload.buffer, ext: upload.ext });
  let oldPath;
  try {
    oldPath = await withTransaction(deps.pool, async conn => {
      const [[row]] = await conn.query('SELECT photo_path FROM `user` WHERE id = ? FOR UPDATE', [userId]);
      await userRepo.updateProfile(conn, userId, { photoPath: newPath });
      return row.photo_path;
    });
  } catch (err) {
    await deps.files.remove(newPath);
    throw err;
  }
  if (oldPath) await deps.files.remove(oldPath);
  return { photoUrl: photoUrl({ id: userId, photo_path: newPath }) };
}

async function removePhoto(deps, userId) {
  const oldPath = await withTransaction(deps.pool, async conn => {
    const [[row]] = await conn.query('SELECT photo_path FROM `user` WHERE id = ? FOR UPDATE', [userId]);
    await userRepo.updateProfile(conn, userId, { photoPath: null });
    return row.photo_path;
  });
  if (oldPath) await deps.files.remove(oldPath);
}

// A user's photo file for any signed-in user or admin. 404 when the user is gone or has no photo.
async function openPhoto(deps, userId) {
  const user = await userRepo.findById(deps.pool, userId);
  if (!user || user.status === 'deleted' || !user.photo_path) throw new AppError('NOT_FOUND', 'No photo.');
  return deps.files.open(user.photo_path);
}

// What other people may see: name, photo, ratings, the latest 20 reviews, and the vehicle of an approved driver. Never the phone (F47).
async function publicProfile(deps, userId) {
  const user = await userRepo.findById(deps.pool, userId);
  if (!user || user.status === 'deleted') throw new AppError('NOT_FOUND', 'User not found.');
  const [driver, rating, reviews] = await Promise.all([
    driverRepo.findByUserId(deps.pool, userId),
    ratingRepo.ratingSummary(deps.pool, userId),
    ratingRepo.reviewsForUser(deps.pool, userId, { limit: 20 }),
  ]);
  const approved = driver && driver.driver_status === 'approved';
  return {
    id: user.id,
    fullName: user.full_name,
    photoUrl: photoUrl(user),
    rating,
    reviews: reviews.map(r => ({ rating: r.rating, review: r.review, role: r.role, at: iso(r.at) })),
    isDriver: Boolean(approved),
    vehicle: approved ? { model: driver.vehicle_model, color: driver.vehicle_color, type: driver.vehicle_type } : null,
  };
}

// Driver mode needs an approved (or suspended: the renewal flow lives there) driver role.
async function setMode(deps, userId, mode) {
  if (mode === 'driver') {
    const driver = await driverRepo.findByUserId(deps.pool, userId);
    if (!driver || !['approved', 'suspended'].includes(driver.driver_status)) throw new AppError('DRIVER_NOT_APPROVED', 'You are not an approved driver.');
  }
  await userRepo.setLastMode(deps.pool, userId, mode);
  return getMe(deps, userId);
}

const setDeviceToken = (deps, userId, token) => userRepo.setDeviceToken(deps.pool, userId, token);

module.exports = { getMe, updateName, setPhoto, removePhoto, openPhoto, publicProfile, setMode, setDeviceToken };
