export function sendSuccess(res, data, statusCode = 200, extraMeta = {}) {
  return res.status(statusCode).json({
    success: true,
    data,
    meta: {
      requestId: res.locals.requestId ?? null,
      ...extraMeta
    }
  });
}

export function sendPaginated(res, data, pagination, statusCode = 200) {
  return sendSuccess(res, data, statusCode, { pagination });
}
