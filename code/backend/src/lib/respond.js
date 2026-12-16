// Success responses in the API format (backend roadmap Part C3): { data } and, for lists, { data, meta }.
const ok = (res, data, status = 200) => res.status(status).json({ data });
const created = (res, data) => ok(res, data, 201);
const accepted = (res, data) => ok(res, data, 202);
const noContent = res => res.status(204).end();
const page = (res, items, meta) => res.status(200).json({ data: items, meta });

module.exports = { ok, created, accepted, noContent, page };
