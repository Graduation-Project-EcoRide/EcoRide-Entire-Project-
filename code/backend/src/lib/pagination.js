// Pagination (backend roadmap Part C3): ?page=1&pageSize=20, meta { page, pageSize, hasMore }.
// One extra row is fetched to know whether another page exists, so no COUNT query is needed.
const { z } = require('zod');

const pageQuery = {
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
};

const toLimitOffset = ({ page, pageSize }) => ({ limit: pageSize + 1, offset: (page - 1) * pageSize });

function pageOf(rows, page, pageSize) {
  return { items: rows.slice(0, pageSize), meta: { page, pageSize, hasMore: rows.length > pageSize } };
}

module.exports = { pageQuery, toLimitOffset, pageOf };
