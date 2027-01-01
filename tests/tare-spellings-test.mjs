// "Bambu Lab" (the rolls) and "BambuLab" (the preset of a new installation) are one line, and a saved value reaches both spellings.
import { startServer, client, ok } from './helpers.mjs';

const server = await startServer();
try {
  const call = client(server.H, { strictMode: true });
  await call('POST', 'auth/setup', { name: 'Test', password: 'long-password-123' });
  await call('POST', 'spools', { manufacturer: 'Bambu Lab', material: 'PLA Basic', color: 'Schwarz', weight_g: 1000 });
  const bambu = (await call('GET', 'spool_tare')).filter((t) => t.manufacturer.toLowerCase().replace(/ /g, '') === 'bambulab' && t.weight_g === 1000);
  ok(bambu.length === 1 && bambu[0].manufacturer === 'Bambu Lab' && bambu[0].spools === 1, `one line, spelled like the rolls (${JSON.stringify(bambu)})`);
  const after = await call('PUT', 'spool_tare', { items: [{ manufacturer: 'Bambu Lab', weight_g: 1000, grams: 244 }] });
  ok(after.filter((t) => /bambu ?lab/i.test(t.manufacturer)).every((t) => t.own === 244), 'the value is the one saved');
  const cleared = await call('PUT', 'spool_tare', { items: [{ manufacturer: 'Bambu Lab', weight_g: 1000, grams: '' }] });
  ok(cleared.find((t) => t.manufacturer === 'Bambu Lab').own === null, 'emptying the field clears every spelling');
} finally { await server.stop(); }
