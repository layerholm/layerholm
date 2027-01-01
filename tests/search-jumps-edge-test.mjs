// Every place the search and the help lead into the settings is opened the same way, on a phone and on a PC: the target is marked, what
// is folded around it is open, and nobody has to unfold the part they asked for by hand.
import './offline.mjs';
import fs from 'node:fs';
import { ok } from './helpers.mjs';
import { ownerServer, requireEdge, edgeSession } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';

requireEdge();
const { S, call } = await ownerServer({});
const PUBLIC = new URL('../layerholm/public/', import.meta.url);
/** Every settings address the help and the search name. */
const PLACES = [...new Set(['help-faq-1.js', 'help-faq-2.js', 'help-data.js', 'help-targets.js']
  .flatMap((f) => fs.readFileSync(new URL(f, PUBLIC), 'utf8').match(/#settings\?g=[a-z_]+(&f=[a-z0-9_-]+)?/g) || []))];
/** Places that name a part of a group: its own fold has to be open, not only the group. */
const PART = { '#settings?g=display&f=theme': 'Hell oder dunkel', '#settings?g=display&f=device-view': 'Ansicht für dieses Gerät',
  '#settings?g=display&f=wallpaper': 'Hintergrundbild' };
/** What stands at the end of a jump: the mark, or the window that explains why the place is not there. */
const STATE = `(() => { const t = document.querySelector('.jump-target'); const fold = t?.closest('details');
  return { marked: !!t && t.checkVisibility(), shut: !!t && !!t.parentElement.closest('details:not([open])'),
    part: fold?.querySelector('summary')?.textContent.trim() || '', open: !!fold?.open, window: !!document.querySelector('dialog[open]') }; })()`;

await edgeSession('edge-search-jumps-', S, call, async (page, edge) => {
  await eachScreen(edge, async ({ tag }) => {
    const wrong = [];
    for (const place of PLACES) {
      await page.open('#help', `document.querySelector('#view > *')`);
      await page.open(place, `document.querySelector('.jump-target, dialog[open]')`);
      const now = await page.inPage(STATE);
      if (!(now.window || (now.marked && !now.shut))) wrong.push(`${place} ${JSON.stringify(now)}`);
      if (PART[place] && !(now.open && now.part.startsWith(PART[place]))) wrong.push(`${place} leaves ${PART[place]} closed ${JSON.stringify(now)}`);
      if (PART[place]) await page.shot(`search-jump-${place.split('f=')[1]}-${tag.replaceAll(' ', '-')}`);
    }
    ok(!wrong.length, `${tag}: all ${PLACES.length} places open (${wrong.join(' | ')})`);
  });
});
