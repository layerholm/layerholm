// Update helper: requests of the app it refuses (see update-helper.test.mjs).
// Run: node --test tests/unit/update-helper-request.test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { refused } from '../update-helper-refused.mjs';

refused('riesiger Auftrag', (w) => { w.request('v'.repeat(100000)); }, 'bad-request');
refused('Befehlszeichen im Namen', (w) => { w.request('v2026.12.24; touch pwned\n'); }, 'bad-request');
refused('Befehlsersetzung im Namen', (w) => { w.request('v2026.12.24$(touch pwned)'); }, 'bad-request');
refused('Pfad im Namen', (w) => { w.request('v2026.12.24/../../x'); }, 'bad-request');
refused('zwei Zeilen', (w) => { w.request('v2026.12.24\nv2026.12.25\n'); }, 'bad-request');
refused('alter Auftrag', (w) => {
  const then = new Date(Date.now() - 3600000);
  fs.utimesSync(path.join(w.data, 'update-request'), then, then);
}, 'old-request');
refused('Ordner statt Auftragsdatei', (w) => {
  fs.rmSync(path.join(w.data, 'update-request'));
  fs.mkdirSync(path.join(w.data, 'update-request', 'x'), { recursive: true });
}, 'bad-request');
