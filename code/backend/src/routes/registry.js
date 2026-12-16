// Every route goes through route(), so the docs test can compare the registered routes with docs/openapi.yaml.
// Paths are written relative to /api/v1 (every router is mounted there).
const routes = [];
const METHODS = ['get', 'post', 'put', 'patch', 'delete'];

function route(router, method, path, ...handlers) {
  if (!METHODS.includes(method)) throw new RangeError(`Unsupported method: ${method}`);
  router[method](path, ...handlers);
  const entry = { method: method.toUpperCase(), path: '/api/v1' + path };
  if (!routes.some(r => r.method === entry.method && r.path === entry.path)) routes.push(entry);
}

const list = () => routes.map(r => ({ ...r }));

module.exports = { route, list };
