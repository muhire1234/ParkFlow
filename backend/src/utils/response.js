export function ok(res, data, status = 200) {
  return res.status(status).json(data);
}

export function listResponse(items, { page = 1, pageSize = items.length, total = items.length } = {}) {
  return { items, page: Number(page), pageSize: Number(pageSize), total: Number(total) };
}
