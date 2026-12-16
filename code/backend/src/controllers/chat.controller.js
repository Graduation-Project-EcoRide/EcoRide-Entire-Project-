const service = require('../services/chatService');
const { created, page } = require('../lib/respond');

async function list(req, res) {
  const { messages, chatOpen } = await service.list(req.deps, req.userId, req.valid.params.id, req.valid.query);
  return page(res, messages, { chatOpen });
}

async function send(req, res) {
  const { message, notifications } = await service.send(req.deps, req.userId, req.valid.params.id, req.valid.body.body, req.now);
  req.deps.notifier.dispatch(notifications);
  return created(res, message);
}

module.exports = { list, send };
