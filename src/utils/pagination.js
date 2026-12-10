export function parsePagination(query = {}, defaults = { page: 1, limit: 10, maxLimit: 50 }) {
  const rawPage = Number(query.page ?? defaults.page);
  const rawLimit = Number(query.limit ?? defaults.limit);

  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : defaults.page;
  const limit =
    Number.isInteger(rawLimit) && rawLimit >= 1
      ? Math.min(rawLimit, defaults.maxLimit)
      : defaults.limit;

  return {
    page,
    limit,
    skip: (page - 1) * limit
  };
}

export function buildPaginationMeta({ page, limit, totalItems }) {
  const totalPages = Math.max(1, Math.ceil(totalItems / limit));
  return {
    page,
    limit,
    totalItems,
    totalPages,
    hasNextPage: page < totalPages,
    hasPrevPage: page > 1
  };
}
