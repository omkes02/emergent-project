import { AppError } from '../utils/AppError.js';

/**
 * Validates request parts (body, query, params) using Zod schemas.
 * @param {{ body?: import('zod').ZodTypeAny, query?: import('zod').ZodTypeAny, params?: import('zod').ZodTypeAny }} schemas
 */
export function validate(schemas) {
  return (req, _res, next) => {
    const validated = {};
    const details = [];

    for (const part of ['params', 'query', 'body']) {
      if (!schemas[part]) continue;
      const result = schemas[part].safeParse(req[part]);
      if (!result.success) {
        for (const issue of result.error.issues) {
          details.push({
            field: [part, ...issue.path].join('.'),
            message: issue.message
          });
        }
      } else {
        validated[part] = result.data;
      }
    }

    if (details.length > 0) {
      return next(new AppError(400, 'VALIDATION_ERROR', 'Request validation failed.', details));
    }

    req.validated = validated;
    if (validated.body !== undefined) {
      req.body = validated.body;
    }
    return next();
  };
}
