import { Prisma } from '@prisma/client';
import { ZodError } from 'zod';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { AppError } from '../utils/AppError.js';

export function notFoundHandler(req, _res, next) {
  next(new AppError(404, 'ROUTE_NOT_FOUND', `Route ${req.method} ${req.originalUrl} does not exist.`));
}

export function errorHandler(err, req, res, _next) {
  const requestId = res.locals.requestId ?? req.requestId ?? null;

  // Malformed JSON body from express.json()
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({
      success: false,
      error: {
        code: 'INVALID_JSON',
        message: 'Malformed JSON request body.'
      },
      meta: { requestId }
    });
  }

  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {})
      },
      meta: { requestId }
    });
  }

  if (err instanceof ZodError) {
    return res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed.',
        details: err.issues.map((issue) => ({
          field: issue.path.join('.'),
          message: issue.message
        }))
      },
      meta: { requestId }
    });
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      return res.status(409).json({
        success: false,
        error: {
          code: 'DUPLICATE_RESOURCE',
          message: 'A resource with the same unique value already exists.'
        },
        meta: { requestId }
      });
    }
    if (err.code === 'P2025') {
      return res.status(404).json({
        success: false,
        error: {
          code: 'RESOURCE_NOT_FOUND',
          message: 'Requested resource was not found.'
        },
        meta: { requestId }
      });
    }
    if (err.code === 'P2003') {
      return res.status(400).json({
        success: false,
        error: {
          code: 'INVALID_REFERENCE',
          message: 'Referenced record does not exist.'
        },
        meta: { requestId }
      });
    }
    if (err.code === 'P2010' && err.meta?.code === '23514') {
      return res.status(409).json({
        success: false,
        error: {
          code: 'INSUFFICIENT_INVENTORY',
          message: 'Inventory constraint prevented overselling.'
        },
        meta: { requestId }
      });
    }
  }

  logger.error({ err, requestId, method: req.method, url: req.originalUrl }, 'Unhandled error');

  return res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: env.isProduction ? 'An unexpected error occurred.' : err.message || 'Internal server error.'
    },
    meta: { requestId }
  });
}
