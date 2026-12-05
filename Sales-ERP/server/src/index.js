// Entry point: starts the HTTP server.
import { env } from './config/env.js';
import { createApp } from './app.js';
import { prisma } from './lib/prisma.js';

const app = createApp();

const server = app.listen(env.PORT, () => {
  console.log(`✅ API running on http://localhost:${env.PORT}  (${env.NODE_ENV})`);
});

// Close DB connections cleanly when Render stops/restarts the service.
async function shutdown() {
  server.close();
  await prisma.$disconnect();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
