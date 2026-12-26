// Wall display (public/wall-display.js, function wall_display): only when logged in, a "view only" account is enough, nothing to control.
// Counter-check: without login the same addresses return 401; the check for write access fails on a sample with POST.
// Run: node tests/wall-display-test.mjs
import crypto from 'node:crypto';
import fs from 'node:fs';
import { ok, startServer, client } from './helpers.mjs';
import { FEATURES } from '../layerholm/lib/core/features.js';

const S = await startServer();
const call = client(S.H);
const PW = crypto.randomBytes(9).toString('hex');
const SOURCE = fs.readFileSync(new URL('../layerholm/public/wall-display.js', import.meta.url), 'utf8');
/** Writing calls or controls in the source text of a display. @param {string} text @returns {string[]} */
const writes = (text) => [...text.matchAll(/api\('(POST|PUT|DELETE|PATCH)'|method:\s*'(POST|PUT|DELETE)'|<a\s[^>]*href|data-(?:act|do|ctl)=/g)].map((m) => m[0]);

try {
  const feature = FEATURES.find((f) => f.key === 'wall_display');
  ok(!!feature && feature.defaultOn === false && feature.routes.includes('wall'), 'Funktion wall_display ist ab Werk aus und gehört zur Seite wall');
  // source guard: forbidden pattern. The display hangs in the workshop for anyone to touch: no writing call and no link may ever appear in it
  ok(writes(SOURCE).length === 0, `Quelltext: keine schreibenden Aufrufe und keine Links (${writes(SOURCE).join(', ')})`);
  ok(writes("api('POST', 'printer/control', {})").length === 1 && writes('<a href="#x">').length === 1, 'Gegenprobe: die Prüfung erkennt POST und Links');
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  await call('POST', 'users', { name: 'wall', password: PW, role: 'view' });
  await call('POST', 'auth/login', { name: 'wall', password: PW }, 'v');
  for (const route of ['printer/list', 'printer/live?id=1', 'printer/snapshot?id=1']) {
    const anonymous = await fetch(`${S.B}${route}`);
    ok(anonymous.status === 401, `ohne Anmeldung: ${route} → 401 (${anonymous.status})`);
  }
  const list = await call('GET', 'printer/list', undefined, 'v');
  ok(list.status === 200 && Array.isArray(list.body), `Konto „Nur ansehen“ liest printer/list (${list.status})`);
  const live = await call('GET', 'printer/live?id=1', undefined, 'v');
  ok(live.status !== 401 && live.status !== 403, `Konto „Nur ansehen“ darf printer/live abfragen (${live.status})`);
  const control = await call('POST', 'printer/control', { id: 1, action: 'pause' }, 'v');
  ok(control.status === 403, `Konto „Nur ansehen“ darf nicht steuern: printer/control → 403 (${control.status})`);
  ok((await call('GET', 'printer/list', undefined, 'a')).status === 200, 'Gegenprobe: Admin liest printer/list ebenfalls');
} catch (e) { ok(false, `Abbruch: ${e.stack}`); } finally { await S.stop(); }
