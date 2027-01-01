'use strict';
/*
 * Layerholm – one entry on the shopping/wish list: search more shops (shop search) and edit the
 * entry.
 */
// Prefix: entry (entry on the shopping list) – global names in this file are named entry… or ENTRY_… (checked by tools/global-names.mjs)

/* ---------- Shop search: find more shops for the entry and adopt them as additional links ---------- */
const ENTRY_MATCH_TXT = { 'sure': '✓ gleiche EAN', 'fits': '✓ passt', 'check': '? prüfen' };
/** Note for a hit that is a multi pack. @param {AppShopFind} f @returns {string} HTML */
const entryPackHtml = (f) => (f.pack_qty > 1 ? `<div class="small">${f.pack_qty} Rollen je Packung</div>` : '');
/**
 * Price column of a shop search hit.
 * @param {AppShopFind} f
 * @param {number|null} kg Price per kg
 * @param {boolean} isBestKg cheapest per kg
 * @returns {string} HTML
 */
function entryFindPriceHtml(f, kg, isBestKg) {
  if (f.price == null) return `<span class="small muted">${f.unsupported ? 'nur Link' : f.readable ? 'Preis liest später die KI' : 'kein Preis lesbar'}</span>`;
  return `<b>${fmtEur(f.price)}</b>${kg != null ? `<div class="small${isBestKg ? ' ok-txt' : ' muted'}">${fmtEur(kg)}/kg${isBestKg
    ? ' · günstigster pro kg' : ''}</div>` : ''}${entryPackHtml(f)}<div class="small">${
      purchaseShipTxt(f.ship, f.ship_known, f.free_from)}</div><div class="small">ges. ${f.ship_known ? '' : '~'}${
      fmtEur(
      f.total)}</div>${f.available === 0 ? '<div class="small bad-txt">ausverkauft</div>' : ''}`;
}
/**
 * One result of the shop search as a checkable row.
 * @param {AppShopFind} f
 * @param {number} i Index in search.found
 * @param {number|null} bestKg best price per kg
 * @returns {string} HTML
 */
function entryFindRowHtml(f, i, bestKg) {
  const level = f.match;
  const kg = purchasePerKg(f.price, purchaseGramsFromText(f.title));
  const isBestKg = bestKg != null && kg != null && Math.abs(kg - bestKg) < PRICE_EPSILON;
  // preselected is what certainly matches and has a price
  const preselect = (level === 'sure' || level === 'fits') && f.price != null;
  return `
        <label class="find-row">
          <input type="checkbox" name="pick" value="${i}" ${preselect ? 'checked' : ''}>
          <span class="grow">
            <div><b>${esc(f.host)}</b> <span class="small mt-${level}">${ENTRY_MATCH_TXT[level] || ''}</span></div>
            <div class="small t">${esc(f.title)}</div>
            ${f.note && level !== 'fits' ? `<div class="small muted">${esc(f.note)}</div>` : ''}
            <div class="small"><a href="${esc(f.url)}" target="_blank" rel="noopener noreferrer">ansehen ↗</a></div>
          </span>
          <span class="p">${entryFindPriceHtml(f, kg, isBestKg)}</span>
        </label>`;
}
/**
 * Result of the shop search: template, warning and hit list.
 * @param {{ ref: { src?: { title?: string, host: string, price?: number|null }, gtin?: string|null }, warning?: string, qty: number, results: AppShopFind[] }} r Response of
 * shopping/:id/find
 * @param {AppShopFind[]} found
 * @returns {string} HTML
 */
function entryFindResultsHtml(r, found) {
  const src = r.ref.src;
  const head = src ? `<p class="small" data-css="margin:10px 0 0">Vorlage: <b>${esc(src.title || src.host)}</b>${src.price != null ? ` · ${fmtEur(src.price)}` : ''}${r.ref.gtin
    ? ` · EAN ${esc(r.ref.gtin)}` : ' · keine EAN gefunden'}</p>` : '';
  const warn = r.warning ? `<p class="small warn-txt">${esc(r.warning)}</p>` : '';
  if (!found.length) return head + warn + '<p class="muted" data-css="margin-top:10px">Keine weiteren passenden Shops gefunden.</p>';
  // “cheapest per kg” only if different spool sizes are included
  const sizes = new Set(found.map((f) => purchaseGramsFromText(f.title)).filter(Boolean));
  const bestKg = sizes.size > 1 ? Math.min(...found.map((f) => purchasePerKg(f.price, purchaseGramsFromText(f.title))).filter((x) => x != null)) : null;
  return head + warn + `<div class="find-list">${found.map((f, i) => entryFindRowHtml(f, i, bestKg)).join('')}</div>
        <p class="muted small" data-css="margin-top:8px">„ges.“ = ${r.qty > 1
          ? `${r.qty} Stück ` : ''}inkl. Versand, ~ = Versand geschätzt. Vorausgewählt ist, was sicher passt und einen Preis hat.</p>`;
}
/**
 * Start the search; results end up in search.found (for “adopt selected”)
 * @param {AppShopItem} it
 * @param {{ found: AppShopFind[] }} search
 * @returns {Promise<void>}
 */
async function entryRunShopSearch(it, search) {
  const out = $('#f-out'), go = buttonEl('#f-go');
  out.innerHTML = '<p class="muted small" data-css="margin-top:10px">Suche läuft, Preise laden …</p>';
  await withBusy(go, async () => {
    try {
      const r = await api('POST', `shopping/${it.id}/find`, { url: inputValue('#modal input[name=src]').trim() });
      search.found = r.results;
      out.innerHTML = entryFindResultsHtml(r, search.found);
    } catch (e) {
      out.innerHTML = `<p class="warn-txt small" data-css="margin-top:10px">${esc(e.message || 'Suche fehlgeschlagen')}</p>`;
    }
  }, 'suche …');
  go.innerHTML = `${iconHtml('search')} Noch einmal suchen`;
}
/** Search more shops for an entry and adopt selected ones as additional links. @param {AppShopItem} it @returns {void} */
function entryFindShops(it) {
  const search = { found: [] };
  formOpenModal({
    title: `Shops suchen: ${purchaseShopTitle(it)}`,
    submitLabel: 'Ausgewählte übernehmen', cancelLabel: 'Schließen',
    body: `<div class="form-grid">${formFieldHtml({ k: 'src', l: 'Herstellerlink oder ein Shop-Link', hint: 'optional', full: true }, it.url || '')}</div>
      <p class="muted small" data-css="margin:6px 0 8px">Mit Link sucht Layerholm dieses Produkt über die EAN, ohne Link nach Hersteller, Material und Farbe.
        Die Suche dauert 10–30 Sekunden.</p>
      <button type="button" class="btn block" id="f-go">${iconHtml('search')} Suchen</button>
      <div id="f-out"></div>`,
    /**
     * Save selected shop results as links on the entry.
     * @returns {Promise<false|void>} false = window stays open
     */
    async onSubmit(_d, form) {
      const picked = /** @type {HTMLInputElement[]} */ ($$('input[name=pick]:checked', form)).map((c) => search.found[Number(c.value)]);
      if (!picked.length) { toast('Nichts ausgewählt'); return false; }
      const r = await api('POST', `shopping/${it.id}/links`, { links: picked });
      toast(r.added ? `${r.added} Shop${r.added === 1 ? '' : 's'} hinzugefügt, Layerholm prüft ihre Preise mit` : 'Waren schon alle drauf');
      renderPurchase();
    },
  });
  $('#f-go').addEventListener('click', () => entryRunShopSearch(it, search));
}

/* ---------- Edit an entry on the shopping/wish list ---------- */
/**
 * Fields of the window for a shopping/wish list entry (filament or other).
 * @param {boolean} spool Filament entry (otherwise accessory/other)
 * @returns {{ k: string, l: string, type?: string, list?: string, req?: boolean, full?: boolean, hint?: string, below?: boolean, options?: Object<string, string> }[]}
 *   Field specifications for formFieldHtml()
 */
function entryFormFields(spool) {
  /** @type {AppField[]} */ const fields = spool
    ? [
      { k: 'manufacturer', l: 'Hersteller', list: 'manufacturer' },
      { k: 'material', l: 'Material', list: 'material', req: true },
      { k: 'color', l: 'Farbe', list: 'color' }, { k: 'qty', l: 'Anzahl', type: 'number' },
    ]
    : [
      { k: 'description', l: 'Was?', req: true, full: true }, { k: 'qty', l: 'Anzahl', type: 'number' },
    ];
  fields.push(
    { k: 'url', l: 'Link zum Shop', full: true, hint: 'Layerholm holt den Preis. Bei Amazon geht das nicht.', below: true },
    { k: 'url2', l: 'Link 2 (anderer Shop)', full: true, hint: 'Freiwillig. Layerholm zeigt den günstigeren Preis.', below: true },
    ...(spool ? ENTRY_PACK_FIELDS : []),
    { k: 'price', l: 'Dein Preis pro Stück (€)', type: 'money', hint: 'Leer: Es gilt der Preis aus dem Shop.', below: true },
    ...(feat('purchase_vat') ? [ENTRY_VAT_FIELD] : []), { k: 'target_price', l: 'Wunschpreis (€)', type: 'money', below: true,
      hint: 'Du bekommst einen Hinweis, sobald der Preis darunter liegt.' },
    { k: 'group_id', l: 'Projekt', type: 'select', options: { '': 'kein Projekt', ...Object.fromEntries(purchaseShopGroups.map((g) => [String(g.id), `📁 ${g.name}`])) } },
    { k: 'prio', l: 'Wichtigkeit', type: 'select', options: PURCHASE_PRIO_OPTS, hint: 'Im Projekt zählt die Wichtigkeit des Projekts.', below: true },
    { k: 'notes', l: 'Notiz', type: 'textarea', full: true },
    { k: 'wish', l: 'Nur Wunschzettel (irgendwann, wenn der Preis stimmt)', type: 'checkbox', full: true },
    ...(spool ? [{ k: 'custom_kind', l: 'Eigene Art', type: 'ownkind' }, { k: 'refill', l: 'Refill (ohne eigene Spule)', type: 'checkbox', full: true }] : []),
  );
  return fields;
}
/** The choice with or without VAT beside the own price (vat.js) @type {AppField} */
const ENTRY_VAT_FIELD = { k: 'vat_mode', l: 'MwSt.', type: 'vat' };
/** Fields for sets: spools per pack for link 1 and link 2 */
const ENTRY_PACK_FIELDS = [{ k: 'pack_qty', l: 'Rollen im Set (Link 1)', type: 'number', hint: '1 bedeutet: einzelne Rolle.', below: true },
  { k: 'pack_qty2', l: 'Rollen im Set (Link 2)', type: 'number', hint: '1 bedeutet: einzelne Rolle.', below: true }];
/** Link field → pack field. A new link counts as one spool: the window shows it, and what it shows is what is saved. */
const ENTRY_LINK_PACKS = { url: 'pack_qty', url2: 'pack_qty2' };
/** A typed link puts its pack size back to 1 (the old link: to the old size), unless the user has typed a size. @returns {void} */
function entryWirePacks() {
  for (const [linkName, packName] of Object.entries(ENTRY_LINK_PACKS)) {
    const [link, pack] = [linkName, packName].map((name) => /** @type {HTMLInputElement|null} */ ($(`#modal input[name=${name}]`)));
    if (!link || !pack) continue;
    pack.addEventListener('input', () => { pack.dataset.typed = '1'; });
    link.addEventListener('input', () => { if (!pack.dataset.typed) pack.value = link.value === link.defaultValue ? pack.defaultValue : '1'; });
  }
}
/**
 * additional shops from the shop search, each removable
 * @param {AppShopLink[]} xlinks only the additional shops (extra)
 * @returns {string} HTML, empty without additional shops
 */
function entryExtraLinksHtml(xlinks) {
  if (!xlinks.length) return '';
  return `<div class="xlinks"><div class="small"><b>Weitere Shops</b> (über die Shop-Suche)</div>${xlinks.map((l) => `
        <div class="xl small"><a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer" title="${esc(l.title || l.url)}">${esc(l.host)}</a>
          <span>${l.price != null ? fmtEur(l.price) : '–'}</span>
          <label class="small">Rollen im Set <input type="number" min="1" max="100" value="${l.pack_qty || 1}" data-xpack="${l.id}" data-css="width:4.5em"></label>
          <button type="button" class="icon-btn" data-xdel="${l.id}" aria-label="Shop entfernen" title="Shop entfernen">${ICON.close}</button></div>`).join('')}</div>`;
}
/**
 * Saves the entry (new or changed) and fetches the price right away for a new link.
 * @param {AppShoppingItem} it previous entry (new: without id)
 * @param {boolean} isNew create new instead of changing
 * @param {Object<string, (string|number|boolean|null)>} d Form values; converted here for the API
 * @param {HTMLFormElement} form
 * @param {AppShoppingItem} stored the entry as the server held it, without the defaults the window fills in
 * @returns {Promise<false|void>}
 */
async function entrySave(it, isNew, d, form, stored) {
  const force = Object.entries(ENTRY_LINK_PACKS).filter(([link]) => (d[link] || '') !== (stored[link] || '')).map(([, pack]) => pack);
  const edit = isNew ? null : await formChangesCheck(form, { build: (x) => entryBody(it, x), seen: stored, load: () => api('GET', `shopping/${it.id}`).then(vatTyped), force });
  if (!isNew && !edit) return false;
  d = entryBody(it, d);
  if (edit) edit.body = vatTogether(edit.body, d);
  let id = it.id;
  if (isNew) {
    const r = await api('POST', 'shopping', d);
    id = r.id;
    toast(r.merged ? 'War schon drauf, Menge erhöht' : d.wish ? 'Auf den Wunschzettel gesetzt' : 'Auf den Einkaufszettel gesetzt');
  } else {
    if (Object.keys(edit.body).length) await api('PUT', `shopping/${it.id}`, edit.body);
    toast('Gespeichert');
  }
  // new or changed link: fetch the price right away
  const linkChanged = (d.url && d.url !== it.url) || (d.url2 && d.url2 !== it.url2);
  if (linkChanged) { try { await api('POST', 'shopping/check', { id }); } catch { /* the price then comes with the next check */ } }
  renderPurchase();
}
/** The window's values as the server takes them. @param {AppShoppingItem} it @param {Object<string, any>} x @returns {Object<string, any>} */
function entryBody(it, x) {
  const d = { ...x };
  d.kind = it.kind;
  d.wish = d.wish === 'on';
  d.group_id = d.group_id ? Number(d.group_id) : null;
  d.prio = Number(d.prio) || PURCHASE_DEFAULT_PRIO;
  if ('custom_kind' in d) d.custom_kind = d.custom_kind ? Number(d.custom_kind) : null;
  if (!d.url2) d.url2 = null;
  for (const key of ['pack_qty', 'pack_qty2']) if (d[key] === '') d[key] = 1;
  if (!d.price) d.price = null;
  if (!d.target_price) d.target_price = null;
  return d;
}
/** Attaches input helpers for the link field and the removal of additional shops to the open form. @param {AppShoppingItem} it @returns {void} */
function entryWireForm(it) {
  const url = $('#modal input[name=url]');
  if (url) { url.setAttribute('inputmode', 'url'); url.setAttribute('placeholder', 'https://…'); }
  entryWirePacks();
  $$('#modal [data-xpack]').forEach((input) => input.addEventListener('change', async () => {
    try {
      const field = /** @type {HTMLInputElement} */ (input);
      /** The value as the server holds it now. */
      const load = async () => (await api('GET', 'shopping')).find((x) => x.id === it.id)?.links?.find((l) => String(l.id) === field.dataset.xpack)?.pack_qty;
      if (!await formChangesOne('Stück je Packung', { typed: field.value, seen: field.defaultValue, load })) return;
      await api('PUT', `shopping/${it.id}/links/${field.dataset.xpack}`, { pack_qty: field.value });
      field.defaultValue = field.value; // the next change is compared with what is stored now
      toast('Gespeichert');
      renderPurchase();
    } catch (e) { fail(e); }
  }));
  $$('#modal [data-xdel]').forEach((b) => b.addEventListener('click', lockedClick(async () => {
    try {
      await api('DELETE', `shopping/${it.id}/links/${b.dataset.xdel}`);
      b.closest('.xl').remove();
      toast('Shop entfernt');
      renderPurchase();
    } catch (e) { fail(e); }
  })));
}
/** Create/edit an entry on the shopping or wish list. @param {AppShoppingItem} it @returns {void} */
function entryEdit(it) {
  const isNew = !it.id;
  const spool = it.kind === 'spool';
  const xlinks = (it.links || []).filter((l) => l.extra);
  const fields = entryFormFields(spool), stored = vatTyped(it);
  it = { ...stored, group_id: it.group_id && purchaseShopGroups.some((g) => g.id === it.group_id) ? String(it.group_id) : '', prio: String(it.prio || PURCHASE_DEFAULT_PRIO) };
  formOpenModal({
    title: (isNew ? 'Neu: ' : '') + (spool ? 'Filament' : 'Zubehör / Sonstiges') + (it.wish ? ' (Wunschzettel)' : ''),
    body: `<div class="form-grid">${fields.map((f) => (f.type === 'vat' ? vatFieldHtml(it) : formFieldHtml(f, it[f.k]))).join('')}</div>
      ${spool ? `<p class="muted small" data-css="margin:8px 0 0">Tipp: Klick im Shop zuerst die Farbe oder Variante an und kopiere dann den Link.
        So holt Layerholm den richtigen Preis.</p>` : ''}
      ${entryExtraLinksHtml(xlinks)}`,
    onSubmit: (d, form) => entrySave(it, isNew, d, form, stored),
    onDelete: isNew ? null : async () => {
      if (!confirm('Vom Einkaufszettel löschen? Der Eintrag liegt 30 Tage im Papierkorb.')) return false;
      const r = await api('DELETE', `shopping/${it.id}`);
      renderPurchase(); undoToast('Gelöscht', r, renderPurchase);
      return true;
    },
  });
  projectPickWire(selectionField('#modal [name=group_id]'));
  entryWireForm(it);
}
