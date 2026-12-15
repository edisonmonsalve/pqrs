import { createServer } from 'node:http';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { createContainer } from './container.js';
import { closeDb } from './infra/db/client.js';
import { logger } from './infra/logger.js';

const container = createContainer();
const app = createApp(container);
const server = createServer(app);

server.listen(env.PORT, () => {
  logger.info({ port: env.PORT, nodeEnv: env.NODE_ENV }, 'PQR API escuchando');
  container.mailIngestWorker.start();
});

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  logger.info({ signal }, 'Apagando API');

  const forceExit = setTimeout(() => {
    logger.error('Apagado forzado por tiempo de espera');
    process.exit(1);
  }, 10_000);
  forceExit.unref();

  server.close(async (error) => {
    if (error) {
      logger.error({ err: error }, 'Error al cerrar el servidor HTTP');
      process.exitCode = 1;
    }

    try {
      await container.mailIngestWorker.stop();
      await closeDb();
    } catch (dbError) {
      logger.error({ err: dbError }, 'Error durante el apagado ordenado (worker o base de datos)');
      process.exitCode = 1;
    }

    clearTimeout(forceExit);
    process.exit();
  });
}

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});

process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});

process.on('unhandledRejection', (reason) => {
  logger.error({ err: reason }, 'Promesa rechazada sin manejar');
});

process.on('uncaughtException', (error) => {
  logger.fatal({ err: error }, 'Excepción no capturada');
  process.exit(1);
});
