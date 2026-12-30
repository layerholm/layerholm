// The list addresses of the app read the database a fixed number of times, however many entries there are: one query per entry
// (each over the whole stock) made the queue and the shopping list take seconds. Counts reads, not seconds: the same address on a
// small and on an eight times larger invented data set (tests/list-data.mjs, counted by tests/query-count.mjs).
import { pathToFileURL, fileURLToPath } from 'node:url';
import { startServer, client, setFeatures } from './helpers.mjs';
import { listDataFill } from './list-data.mjs';
import { FEATURES } from '../layerholm/lib/core/features.js';

const COUNTER = pathToFileURL(fileURLToPath(new URL('./query-count.mjs', import.meta.url))).href;
// switches that would reach for the network or another program are left off
const OUTSIDE = /gateway|^ai|cloud|ha_|homeassistant|pv|scale|plug|power|camera|notify|mail|demo|mode|offsite|telemetry|update/;
const URLS = ['queue/fit', 'planned', 'planned?project_id=1', 'alerts', 'shopping', 'shelfwarmers', 'partial-spools', 'order/suggest', 'spools', 'prints',
  'prints?limit=20', 'expenses', 'projects', 'projects?fields=pick', 'customers', 'hotends', 'plates', 'locations', 'printers', 'sorts', 'sales/board',
  'sales/customers', 'invoices/open', 'invoices/ledger?year=2026', 'invoices/selection?project_id=1', 'library', 'accessories', 'maintenance', 'repairs',
  'parts', 'wishes', 'projectsummary', 'costs', 'insights?period=all', 'forecast', 'badges', 'glance', 'planned/parts-needs', 'planned/count',
  'shopping/count', 'wishes/count', 'stats', 'prints/stats?year=2026', 'waiting', 'waiting/count'];
/** more reads on the larger set than this means: it grows with the entries */
const SLACK = 3;
const SMALL = { spools: 30, planned: 8, shopping: 8, projects: 4, expenses: 8, printers: 2, office: 6 };
const BIG = { spools: 240, planned: 64, shopping: 64, projects: 32, expenses: 64, printers: 2, office: 48 };

/** Reads and status per address on one data set. @param {typeof SMALL} size */
async function readsOn(size) {
  const first = await startServer({ keepData: true });
  const setup = client(first.H);
  await setup('POST', 'auth/setup', { name: 'chef', password: 'probe-password-1' });
  await setup('PUT', 'settings', { price_check_enabled: 0 });
  await setFeatures(setup, Object.fromEntries(FEATURES.filter((f) => !OUTSIDE.test(f.key)).map((f) => [f.key, true])));
  await first.stop();
  listDataFill(first.data, size, 3);
  const server = await startServer({ data: first.data, args: ['--import', COUNTER] });
  const call = client(server.H), got = new Map();
  try {
    await call('POST', 'auth/login', { name: 'chef', password: 'probe-password-1' });
    for (const url of URLS) {
      await call('GET', url); // the first visit may create rows that are missing (stock places of new purchases); counted is every later one
      const answer = await call('GET', url);
      got.set(url, { status: answer.status, reads: Number(answer.headers.get('x-db-reads')) });
    }
  } finally { await server.stop(); }
  return got;
}

let failed = 0;
const small = await readsOn(SMALL), big = await readsOn(BIG);
for (const url of URLS) {
  const a = small.get(url), b = big.get(url);
  const fine = a.status === 200 && b.status === 200 && b.reads - a.reads <= SLACK;
  if (!fine) failed++;
  console.log(`${fine ? 'OK' : 'FAIL'} ${url}: ${a.reads} reads with few entries, ${b.reads} with many (status ${a.status}/${b.status})`);
}
process.exit(failed ? 1 : 0);
