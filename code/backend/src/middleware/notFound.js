// Any URL no router handled.
const { AppError } = require('../lib/errors');

module.exports = (req, res, next) => next(new AppError('ROUTE_NOT_FOUND', `No route for ${req.method} ${req.path}`));
