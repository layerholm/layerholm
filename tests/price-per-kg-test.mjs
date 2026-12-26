// Every price per kilo leaves samples out, like the "Ø Preis" tile (finding B7 of check run 14): 20 €/kg from two rolls, not pulled up by a
// sample of 50 g for 5 € (100 €/kg). Over the real server: statistics, "Was kostet das?", stock tools and a project quotation.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { must } from './spool-slot-world.mjs';

const app = await startServer({ keepData: true });
const w = { app, call: client(app.H) };
await must(w, 'POST', 'auth/setup', { name: 'chef', password: 'price-per-kg-123' });
await setFeatures(w.call, { what_costs: true });
const base = { manufacturer: 'Acme', material: 'PLA', color: 'Rot', color_hex: '#ff0000', status: 'opened' };
await must(w, 'POST', 'spools', { ...base, weight_g: 1000, remaining_g: 800, price: 20 });
await must(w, 'POST', 'spools', { ...base, weight_g: 500, remaining_g: 400, price: 10 });
await must(w, 'POST', 'spools', { ...base, weight_g: 50, remaining_g: 50, price: 5, is_sample: 1 });
await must(w, 'POST', 'spools', { ...base, weight_g: 40, remaining_g: 40, price: 4, is_sample: 0 });

const stats = await must(w, 'GET', 'stats');
ok(stats.byMaterial[0].per_kg === 20, `Statistik je Material: 20 €/kg (${stats.byMaterial[0].per_kg})`);
const quote = await must(w, 'POST', 'what-costs', { grams: 1000, minutes: 0, material: 'PLA' });
ok(quote.parts.material === 20, `Was kostet das?: 1000 g = 20 € (${JSON.stringify(quote.parts)})`);
const compared = await must(w, 'GET', 'stockplus/compare?a=Acme%7CPLA%7CRot&b=Acme%7CPLA%7CRot');
ok(JSON.stringify(compared).includes('"per_kg_avg":20,"per_kg_min":20'), `Vergleich der Sorten: 20 €/kg (${JSON.stringify(compared).match(/per_kg[^,]*,[^,]*/)?.[0]})`);
const project = (await must(w, 'POST', 'projects', { name: 'P' })).id;
const db = new DatabaseSync(path.join(app.data, 'layerholm.db'));
db.prepare("INSERT INTO planned_prints (project_id, name, qty, duration_s, filaments, created_at) VALUES (?, 'part', 1, 0, ?, '2026-01-01')")
  .run(project, JSON.stringify([{ type: 'PETG', used_g: 1000 }]));
db.close();
const offer = await must(w, 'GET', `projectquote/${project}`);
ok(offer.planned.material === 20, `Angebot: Schnitt ohne Probe, 1000 g = 20 € (${JSON.stringify(offer.planned)})`);

await app.stop();
fs.rmSync(app.data, { recursive: true, force: true, maxRetries: 5 });
