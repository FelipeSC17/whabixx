import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { prisma } from './db.js';
import { attachSocket } from './realtime.js';
import { startScheduler } from './services/scheduler.js';

const config = loadConfig();
const app = await buildApp({ config, prisma });
attachSocket(app);
startScheduler(app);

const shutdown = async () => {
  await app.close();
  await prisma.$disconnect();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

await app.listen({ port: config.PORT, host: '0.0.0.0' });
