import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import { checkDatabaseConnection } from './config/db.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { openApiSpec } from './config/swagger.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { globalRateLimiter } from './middleware/rateLimiter.js';
import { requestIdMiddleware } from './middleware/requestId.js';
import adminRoutes from './modules/admin/admin.routes.js';
import authRoutes from './modules/auth/auth.routes.js';
import availabilityRoutes from './modules/availability/availability.routes.js';
import bookingsRoutes from './modules/bookings/bookings.routes.js';
import { hotelsController } from './modules/hotels/hotels.controller.js';
import hotelsRoutes from './modules/hotels/hotels.routes.js';
import managerRoutes from './modules/manager/manager.routes.js';
import notificationsRoutes from './modules/notifications/notifications.routes.js';
import paymentsRoutes from './modules/payments/payments.routes.js';
import reviewsRoutes from './modules/reviews/reviews.routes.js';
import roomsRoutes from './modules/rooms/rooms.routes.js';
import usersRoutes from './modules/users/users.routes.js';
import { AppError } from './utils/AppError.js';
import { asyncHandler } from './utils/asyncHandler.js';
import { sendSuccess } from './utils/response.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(requestIdMiddleware);

  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => req.requestId,
      customLogLevel: (_req, res, err) => {
        if (err || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
      }
    })
  );

  app.use(helmet());

  app.use(
    cors((req, callback) => {
      const origin = req.header('Origin');
      const host = req.get('host');
      const isSameOrigin =
        Boolean(origin && host) &&
        (origin === `https://${host}` || origin === `http://${host}`);

      if (!origin || isSameOrigin || env.corsOrigins.includes(origin)) {
        return callback(null, {
          origin: true,
          credentials: true,
          methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
          allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key', 'X-Request-Id']
        });
      }
      return callback(new AppError(403, 'CORS_ORIGIN_DENIED', `Origin ${origin} is not allowed.`));
    })
  );

  app.use(globalRateLimiter);
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const publicDir = path.resolve(currentDir, '../public');
  app.use(express.static(publicDir));

  const healthHandler = asyncHandler(async (_req, res) => {
    try {
      await checkDatabaseConnection();
      return sendSuccess(res, {
        status: 'ok',
        database: 'connected',
        uptimeSeconds: Math.floor(process.uptime()),
        timestamp: new Date().toISOString()
      });
    } catch (error) {
      logger.error({ err: error }, 'Health check database connectivity failure');
      return res.status(503).json({
        success: false,
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'Database connection unavailable.'
        },
        meta: { requestId: res.locals.requestId ?? null }
      });
    }
  });

  app.get('/health', healthHandler);
  app.get('/api/v1/health', healthHandler);

  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/users', usersRoutes);
  app.get('/api/v1/amenities', hotelsController.listAmenities);
  app.use('/api/v1/hotels', hotelsRoutes);
  app.use('/api/v1/rooms', roomsRoutes);
  app.use('/api/v1/availability', availabilityRoutes);
  app.use('/api/v1/bookings', bookingsRoutes);
  app.use('/api/v1/payments', paymentsRoutes);
  app.use('/api/v1/reviews', reviewsRoutes);
  app.use('/api/v1/manager', managerRoutes);
  app.use('/api/v1/admin', adminRoutes);
  app.use('/api/v1/notifications', notificationsRoutes);

  app.use('/api/docs.json', (_req, res) => res.json(openApiSpec));
  app.use(
    '/api/docs',
    (_req, res, next) => {
      res.removeHeader('Content-Security-Policy');
      next();
    },
    swaggerUi.serve,
    swaggerUi.setup(openApiSpec, { customSiteTitle: 'StayEase API Docs' })
  );

  app.get(/^\/(?!api\/).*/, (_req, res) => {
    res.sendFile(path.join(publicDir, 'index.html'));
  });

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
