// Creality CFS (Klipper/Moonraker) with a change of slot during the print (tests/cfs-world.mjs), every spool worked out by hand. The printer
// reports the grams per colour, colour n belongs to CFS slot n.
import { ok } from './helpers.mjs';
import { must, create, rows, noted, go, pause, finish, items, history } from './spool-slot-world.mjs';
import { w, unit, load, begin, left, close } from './cfs-world.mjs';

let ids = [await load(1, 500), await load(2, 900)];
await begin([100]);
await go(w, 40, { tray: 1 });
await finish(w);
await left('CFS wechselt bei 40 % selbst auf Fach B: 40 g und 60 g', ids, [460, 840]);

ids = [await load(1, 500)];
await begin([100]);
await go(w, 30);
await pause(w, 0);
ids.push(await create(w, { rest: 1000 }));
await must(w, 'POST', 'ams/load', { unit_id: unit(), slot: 1, spool_id: ids[1], old_action: 'stock' });
await go(w, 30);
await noted(w, ids[1]);
await finish(w);
await left('CFS pausiert bei 30 %, Rolle in Fach A getauscht', ids, [470, 930]);

ids = [await load(1, 500)];
await begin([100]);
await go(w, 30);
ids.push(await load(1, 1000));
await noted(w, ids[1]);
await finish(w);
await left('CFS ohne Pause: Zuordnung korrigiert', ids, [500, 900]);

ids = [await load(1, 500), await load(2, 900)];
await begin([70, 30]);
for (const [percent, tray] of [[30, 1], [50, 0], [80, 1]]) await go(w, percent, { tray });
await finish(w);
ok(!history(w).some((h) => h.startsWith('Rolle geraten')), 'CFS: das Fach steht durch die Farbe fest, nichts ist geraten');
ok(items(w).length === 2, `zwei Farben bleiben zwei Positionen: ${JSON.stringify(items(w))}`);
await left('CFS mit zwei Farben im Wechsel: jede Rolle zahlt ihre Farbe', ids, [430, 870]);

await close();
