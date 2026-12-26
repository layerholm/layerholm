// Which locked buttons did the double-tap sweeps never tap? Call after them: node tests/double-tap-missing.mjs <file of DOUBLE_PRESSED>
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { sendingClicks } from './unit/click-lock.helpers.mjs';

const pressed = new Set(fs.readFileSync(process.argv[2], 'utf8').split(/\s+/));
const locked = sendingClicks(fileURLToPath(new URL('../layerholm/public', import.meta.url))).filter((c) => c.locked);
const missing = locked.filter((c) => !pressed.has(c.site));
for (const c of missing) console.log(`${c.site}  ${c.key}`);
console.log(`${missing.length} of ${locked.length} locked buttons never tapped`);
