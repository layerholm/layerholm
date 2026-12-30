// A fresh app with an admin account for a browser test.
import { client, startServer } from './helpers.mjs';
import { requireEdge } from './edge-page.mjs';

/**
 * Start the app and create the admin.
 * @param {{ noPrinter?: boolean }} [opt] for startServer
 * @returns {Promise<{ app: Awaited<ReturnType<typeof startServer>>, call: ReturnType<typeof client> }>}
 */
export async function freshEdgeApp(opt = {}) {
  requireEdge();
  const app = await startServer(opt);
  const call = client(app.H);
  await call('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });
  return { app, call };
}
