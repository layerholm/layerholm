// Creates lib/printers/bambu-ref.json: the Bambu standard profiles "Generic ... @BBL H2C" per nozzle, with all inherited values resolved.
// Only needed on a machine with Bambu Studio (e.g. after a Bambu Studio update):
//   node tools/bambu-ref.mjs ["C:/Program Files/Bambu Studio/resources/profiles/BBL/filament"] [printer name, default "Bambu Lab H2C"]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = process.argv[2] || 'C:/Program Files/Bambu Studio/resources/profiles/BBL/filament';
const PRINTER = process.argv[3] || 'Bambu Lab H2C';
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'lib', 'printers', 'bambu-ref.json');
const META = new Set(['type', 'name', 'inherits', 'from', 'setting_id', 'instantiation', 'include', 'compatible_printers', 'compatible_printers_condition',
  'compatible_prints', 'compatible_prints_condition', 'filament_id', 'version', 'filament_settings_id', 'description']);

const byName = new Map();
for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith('.json'))) {
  try { const j = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')); if (j.name) byName.set(j.name, j); } catch { /* defective */ }
}
const cache = new Map();
function resolve(name, seen = new Set()) {
  if (cache.has(name)) return cache.get(name);
  const j = byName.get(name);
  if (!j || seen.has(name)) return {};
  seen.add(name);
  const out = { ...(j.inherits ? resolve(j.inherits, seen) : {}) };
  for (const inc of [].concat(j.include || [])) Object.assign(out, resolve(inc, seen));
  for (const [k, v] of Object.entries(j)) if (!META.has(k)) out[k] = v;
  cache.set(name, out);
  return out;
}

const NOZ = ['0.2', '0.4', '0.6', '0.8'];
const fam = {};
for (const [name, j] of byName) {
  if (!name.startsWith('Generic ') || j.instantiation !== 'true' || !name.includes(`@BBL ${PRINTER.replace('Bambu Lab ', '')}`)) continue;
  const family = name.replace(/ @.*/, '');
  for (const nz of NOZ) if ((j.compatible_printers || []).includes(`${PRINTER} ${nz} nozzle`)) (fam[family] ||= {})[nz] = { name, values: resolve(name) };
}
// missing nozzle sizes: the nearest existing one (0.2 → 0.4, 0.8 → 0.6 ...)
const near = { '0.2': ['0.4', '0.6'], '0.4': ['0.6', '0.2'], '0.6': ['0.4', '0.8'], '0.8': ['0.6', '0.4'] };
const out = { printer: PRINTER, created: new Date().toISOString().slice(0, 10), families: {} };
for (const [family, byNoz] of Object.entries(fam)) {
  const base = byNoz['0.4'] || Object.values(byNoz)[0];
  const f = { base: base.name, values: base.values, nozzles: {} };
  for (const nz of NOZ) {
    const src = byNoz[nz] || near[nz].map((x) => byNoz[x]).find(Boolean) || base;
    const diff = {};
    for (const [k, v] of Object.entries(src.values)) if (JSON.stringify(v) !== JSON.stringify(base.values[k])) diff[k] = v;
    f.nozzles[nz] = { name: src.name, exact: !!byNoz[nz], diff };
  }
  out.families[family] = f;
}
fs.writeFileSync(OUT, JSON.stringify(out));
console.log(`${Object.keys(out.families).length} standard profiles → ${OUT} (${Math.round(fs.statSync(OUT).size / 1024)} KB)`);
