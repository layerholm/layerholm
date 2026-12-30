// R29 and R31: 'Mehr › Status' (More › Status) warns (never blocks) when the permissions of the files with secrets are too open and when an HMS list is older
// than 30 days. Test with deliberately too open permissions and an old list; control check: the same setup with tight permissions and a fresh list shows
// no warning. Permissions exist only on Linux/macOS (on Windows: skipped).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ok, skip, startServer, client, tempDir } from './helpers.mjs';

const LINUX = process.platform !== 'win32';
if (!LINUX) skip('Dateirechte gibt es nur unter Linux und macOS: dort läuft nur der Teil zur HMS-Liste (Rechte: Einheitentest mit Attrappe)');

/**
 * Start a server with a prefilled data folder and read the status lines.
 * @param {{ fileMode: number, ageInDays: number }} opt Permissions of the files, age of the HMS list in days
 * @returns {Promise<any[]>}
 */
async function lines({ fileMode: mode, ageInDays: ageDays }) {
  const data = tempDir('lh-bh-');
  const env = path.join(data, 'environment.env');
  const files = [env, path.join(data, 'gateway-key.json'), path.join(data, 'gateway-capsule.key')];
  for (const d of files) { fs.writeFileSync(d, 'x'); fs.chmodSync(d, mode); }
  const hms = path.join(data, 'hms-texts.json');
  fs.writeFileSync(hms, JSON.stringify({ de: [], en: [], ts: 1 }));
  const t = new Date(Date.now() - ageDays * 86400000); fs.utimesSync(hms, t, t);
  const s = await startServer({ data, env: { LAYERHOLM_ENV_FILE: env, NO_BOT: '1' } });
  try {
    const call = client(s.H);
    await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') }, 'a');
    return (await call('GET', 'status', undefined, 'a')).body.items;
  } finally { await s.stop(); }
}

const openLines = await lines({ fileMode: 0o644, ageInDays: 45 });
const rights = openLines.filter((i) => i.name.startsWith('Dateirechte:'));
if (LINUX) {
ok(rights.length >= 2, `zu offene Dateien werden gemeldet (${rights.map((r) => r.name).join(' | ')})`);
ok(rights.every((r) => r.state === 'warn'), 'Rechte-Zeilen warnen nur (kein Fehler)');
const setting = rights.find((r) => /Einstellungsdatei/.test(r.name));
ok(!rights.some((r) => /Datenbank/.test(r.name)), 'Datenbank legt die App selbst eng an (0640), auch bei umask 022: keine Warnung');
ok(setting && /0644/.test(setting.text) && /höchstens 0640/.test(setting.text) && /chmod 0640 /.test(setting.text),
  'Einstellungsdatei: Ist 0644, Soll 0640, Abhilfe genannt');
ok(rights.some((r) => /Schlüssel des Gast-Zugangs/.test(r.name) && /höchstens 0600/.test(r.text)), 'Schlüsselkopie der Pforte: höchstens 0600');
}
const hmsOld = openLines.find((i) => i.name === 'Druckerfehler-Texte (HMS)');
ok(hmsOld && hmsOld.state === 'warn' && /45 Tage alt/.test(hmsOld.text), `HMS-Liste 45 Tage alt → Hinweis (${hmsOld && hmsOld.text})`);

const eng = await lines({ fileMode: 0o600, ageInDays: 5 });
if (LINUX) ok(!eng.some((i) => i.name.startsWith('Dateirechte:')), 'Gegenprobe: enge Rechte → keine Rechte-Warnung');
ok(!eng.some((i) => i.name === 'Druckerfehler-Texte (HMS)'), 'Gegenprobe: frische Liste → kein Hinweis');
