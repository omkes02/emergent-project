import { createApp } from './app.js';
import { checkDatabaseConnection, disconnectDatabase } from './config/db.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { startHoldExpirationJob } from './jobs/holdExpirationJob.js';

async function bootstrap() {
  await checkDatabaseConnection();
  logger.info('PostgreSQL connection established');

  const app = createApp();
  const stopHoldJob = startHoldExpirationJob();
  const server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, `${env.APP_NAME} listening`);
  });

  const shutdown = async (signal) => {
    logger.info({ signal }, 'Graceful shutdown initiated');
    stopHoldJob();
    server.close(async () => {
      await disconnectDatabase();
      logger.info('HTTP server and database connections closed');
      process.exit(0);
    });

    setTimeout(() => {
      logger.error('Forced shutdown after timeout');
      process.exit(1);
    }, 10000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

bootstrap().catch((error) => {
  logger.fatal({ err: error }, 'Failed to start StayEase server');
  process.exit(1);
});
