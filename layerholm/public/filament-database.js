'use strict';
/*
 * Layerholm – filament database (SpoolmanDB) in the spool form: while typing manufacturer/material suggest matching
 * filaments and take values (color, weight, temperatures …) into the form.
 */
// Prefix: fdb (filament database) – global names in this file are called fdb… or FDB_… (tools/global-names.mjs checks this)

/* ---------- Filament database (SpoolmanDB) in the spool form ---------- */
/** Comparison key for names: only lowercase letters and digits ("Bambu Lab" = "BambuLab") @param {string|null|undefined} s @returns {string} */
const fdbLooseKey = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
/**
 * Write the manufacturer name the way it already appears in the app ("Bambu Lab" → "BambuLab")
 * @param {string} maker manufacturer name from the filament database
 * @returns {string}
 */
function fdbMakerName(maker) {
  const k = fdbLooseKey(maker);
  const known = [...new Set(state.spools.map((s) => s.manufacturer))];
  return known.find((x) => fdbLooseKey(x) === k || fdbLooseKey(x).startsWith(k.slice(0, 5))) || maker;
}
/**
 * Set a field in the open window and fire events so that dependent displays (color picker, suggestions) follow
 * @param {string} name name attribute
 * @param {string|number|null|undefined} value empty = change nothing
 * @returns {void}
 */
function fdbSetField(name, value) {
  const el = inputEl(`#modal [name="${name}"]`);
  if (!el || value === null || value === undefined || value === '') return;
  el.value = numberText(value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}
/**
 * A hit of the filament database as a choice button (color, name, weight, empty spool, temperatures).
 * @param {AppFdbItem} f
 * @param {number} i index in the hit list
 * @returns {string} HTML
 */
function fdbItemHtml(f, i) {
  const details = [f.flow ? `Fluss ${fmtNum(f.flow, 3)}` : '', f.w ? `${f.w} g` : '', f.sw ? `Leerspule ${f.sw} g${f.st === 'cardboard' ? ' (Pappe)' : ''}` : '', f.et
    ? `Düse ${f.et[0]}–${f.et[1]} °C` : '', f.bt ? `Bett ${f.bt[0]}–${f.bt[1]} °C` : ''].filter(Boolean).join(' · ');
  return `<button type="button" class="item pick" data-fdb="${i}">${dot('', 'sm', f.hex, f.more)}
      <span class="grow">${f.own ? '<span class="pill new">Eigenes Profil</span> ' : ''}${f.src === 'template'
        ? '<span class="pill" title="Aus dem Sortiment des Herstellers (ohne Farbcode)">Vorlage</span> ' : ''}<b>${esc(f.m)} ${esc(f.mat)}</b> · ${esc(
          f.n)}<div class="line2">${details}</div></span></button>`;
}
/**
 * Temperature range as text ("220–240 °C", equal values only once); empty if not given.
 * @param {number[]|null|undefined} r [from, to]
 * @returns {string}
 */
const fdbTempRange = (r) => (r ? (r[0] === r[1] ? `${r[0]} °C` : `${r[0]}–${r[1]} °C`) : '');
/** Temperatures and density: on request into the variety's profile (tick that formSaveEditRecord evaluates) @param {AppFdbItem} f @returns {void} */
function fdbOfferSortValues(f) {
  const vals = { nozzle_temp: fdbTempRange(f.et) || null, bed_temp: fdbTempRange(f.bt) || null, density: f.d || null };
  const txt = [vals.nozzle_temp && `Düse ${vals.nozzle_temp}`, vals.bed_temp && `Bett ${vals.bed_temp}`, vals.density && `Dichte ${fmtNum(vals.density, 2)} g/cm³`].filter(Boolean);
  $('#fdb-sort')?.remove();
  if (!txt.length) return;
  $('#modal .form-grid').insertAdjacentHTML('beforeend', `<label class="check full" id="fdb-sort"><input type="checkbox" id="fdb-sort-chk" checked data-vals="${esc(JSON.stringify(
    vals))}"> Auch für den Steckbrief übernehmen: ${esc(txt.join(' · '))} <small class="muted">(nur leere Felder)</small></label>`);
}
/** Take the values of a hit into the fields of the spool form and collapse the search. @param {AppFdbItem} f @returns {void} */
function fdbApplyItem(f) {
  fdbSetField('manufacturer', fdbMakerName(f.m)); fdbSetField('material', f.mat);
  if (!f.own) fdbSetField('color', String(f.n).replace(/[™®]/g, '').trim()); // own profile: the name is not a color
  fdbSetField('color_hex', f.hex);
  moreColorsSet($('#modal'), f.more || '');
  fdbSetField('weight_g', f.w); fdbSetField('tare_g', isSampleSize(f.w) ? '' : f.sw); // a sample has no spool
  /** @type {HTMLDetailsElement} */ ($('details.fdb')).open = false;
}
/** State of the search: fdb = { q: search field, items: hits, picking: just taken over, auto: searched automatically } @param {AppFdbState} fdb @returns {void} */
function fdbDrawList(fdb) {
  const list = $('#fdb-list'); if (!list) return; // the window was closed meanwhile
  list.innerHTML = fdb.items.map(fdbItemHtml).join('') || (fdb.q.value.trim() ? '<div class="empty">Nichts gefunden</div>' : '');
  $$('#fdb-list [data-fdb]').forEach((b) => b.addEventListener('click', () => {
    const f = fdb.items[Number(b.dataset.fdb)];
    // picking: the fields that were set trigger "change" – that must not start a new automatic search
    fdb.picking = true;
    fdbApplyItem(f);
    fdb.picking = false;
    fdbOfferSortValues(f);
    toast('Übernommen');
  }));
}
/** Search the filament database (from FDB_MIN_QUERY characters) and show the hits. @param {AppFdbState} fdb @returns {Promise<void>} */
async function fdbRunSearch(fdb) {
  const term = fdb.q.value.trim();
  if (term.length < FDB_MIN_QUERY) {
    fdb.items = [];
    fdbDrawList(fdb);
    return;
  }
  try {
    const r = await api('GET', `filamentdb?q=${encodeURIComponent(term)}`);
    fdb.items = r.items; fdbDrawList(fdb);
    // automatic search (while typing manufacturer/material/color): errors silent – only the manual search explains it in plain words (L7b-04)
    if (r.error && !r.total && !fdb.auto && $('#fdb-list')) {
      $('#fdb-list').innerHTML = `<div class="empty">${esc(r.error)} Du kannst die Felder auch selbst ausfüllen.</div>`;
    }
  } catch (e) { fail(e); }
  // searched automatically and found something → expand the suggestions
  if (fdb.auto && fdb.items.length && $('details.fdb')) /** @type {HTMLDetailsElement} */ ($('details.fdb')).open = true;
}
/** Suggestions by themselves: as soon as manufacturer and material are entered (only as long as you are not searching yourself) @param {AppFdbState} fdb @returns {void} */
function fdbAutoSearch(fdb) {
  if (fdb.picking || (fdb.q.value.trim() && !fdb.auto)) return;
  const v = (n) => (/** @type {{ value?: string }} */ ($(`#modal [name="${n}"]`) || {}).value || '').trim();
  const man = v('manufacturer'), mat = v('material');
  if (!man || !mat) return;
  fdb.auto = true;
  fdb.q.value = [man, mat, v('color')].filter(Boolean).join(' ');
  fdb.q.dispatchEvent(new Event('input'));
}
/** Search in the filament database → fill form fields @returns {void} */
function fdbWire() {
  const q = inputEl('#fdb-q');
  if (!q) return;
  /** @type {AppFdbState} */
  const fdb = { q, items: [], picking: false, auto: false };
  let timer = null;
  q.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => fdbRunSearch(fdb), FDB_SEARCH_DELAY_MS);
  });
  q.addEventListener('keydown', () => { fdb.auto = false; });
  ['manufacturer', 'material', 'color'].forEach((n) => {
    const el = $(`#modal [name="${n}"]`);
    if (el) el.addEventListener('change', () => fdbAutoSearch(fdb));
  });
}
