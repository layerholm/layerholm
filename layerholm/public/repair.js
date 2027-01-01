'use strict';
/* Layerholm – Repairs (feature "repairs", server: lib/core/repair.js): report a device as defective, advance the state until
   "OK again", notes, spare parts (they land in incoming orders), warranty yes/no and costs. History per device:
   filter at the top. Open cases are listed first; a printer with an open case counts as "defective" (the queue does not suggest
   it). Button "🛠 Report defect" or "🛠 Repair open" for printer and AMS cards: repButtonHtml,
   repWireButtons (formerly repLoadOpen); the repairs page with the case id parameter opens a case. Ticket at the manufacturer (number and link,
   http/https only, opens in a new tab) in list and case; search across device, fault, description and ticket number. */
// Prefix: rep (repair) – global names in this file are called rep… or REP_… (tools/global-names.mjs checks this)

const repUi = { device: '' }; // filter "history per device": '' = all, otherwise 'printer:3' / 'ams:2' / 'other:Name'
const REP_ICON = { defective: '🔴', checking: '🔍', waiting_part: '📦', in_repair: '🛠', ok: '✅' }; // options are plain text
const REP_DRAWING = { defective: 'alert', checking: 'search', waiting_part: 'goods-receipt', in_repair: 'repairs', ok: 'checkbox' };

/**
 * Repair case (server: repair endpoint)
 * @typedef {object} RepCase
 * @property {number} id
 * @property {'printer'|'ams'|'other'} device_kind
 * @property {number|null} device_id
 * @property {string} device_name
 * @property {string} title
 * @property {string} status see REP_ICON
 * @property {boolean|null} warranty null = not clear yet
 * @property {number|null} cost
 * @property {string} [description]
 * @property {string} opened_at
 * @property {string|null} [closed_at]
 * @property {Array<{qty:number,description:string,at:string,shop?:string,price?:number}>} parts
 * @property {Array<{ts:string,status?:string,note?:string,user?:string}>} log
 * @property {RepReceipt|null} [receipt] purchase receipt of the device (feature "purchase_receipts")
 * @property {string|null} [ticket_no] ticket number at the manufacturer (e.g. Bambu support)
 * @property {string|null} [ticket_url] link to the ticket (http/https only)
 */
/**
 * Response of the repair GET endpoint
 * @typedef {object} RepData
 * @property {RepCase[]} items
 * @property {Array<[string, string]>} states [key, display name] per state
 * @property {Array<{kind:'printer'|'ams',id:number,name:string,receipt?:RepReceipt|null}>} devices devices that can be reported
 */
/**
 * Warranty according to the purchase receipt (date only, no prices)
 * @typedef {object} RepReceipt
 * @property {string|null} warranty_until
 * @property {boolean} expired
 * @property {boolean} has_file
 */

/** Key of the device for the filter: other devices have no id, so the name counts. @param {RepCase} r @returns {string} */
const repDeviceKey = (r) => (r.device_kind === 'other' ? `other:${r.device_name}` : `${r.device_kind}:${r.device_id}`);

/**
 * "Repairs" page: open and completed cases, optionally for one device; the case id parameter opens that case right away.
 * @param {URLSearchParams|null} [params] query of the address (from the router); own calls without
 * @returns {Promise<void>}
 */
async function renderRepairs(params = null) {
  routerSetTitle('Reparaturen'); routerSetTopinfo('');
  if (!feat('repairs')) { view.innerHTML = '<div class="empty">Reparaturen sind ausgeschaltet.<br>' +
    `${featSwitchHtml('#settings?g=features&amp;f=f_repairs')}</div>`; return; }
  const d = await api('GET', 'repairs'), stateName = Object.fromEntries(d.states);
  const devices = [...new Map(d.items.map((r) => [repDeviceKey(r), r.device_name])).entries()];
  const shown = d.items.filter((r) => !repUi.device || repDeviceKey(r) === repUi.device);
  const open = shown.filter((r) => r.status !== 'ok'), done = shown.filter((r) => r.status === 'ok');
  const cards = (list) => list.map((r) => repCardHtml(r, stateName)).join('');
  view.innerHTML = `<div class="board-bar"><button class="btn primary" id="rep-add">${iconHtml('alert')} Defekt melden</button>
      ${repDeviceFilterHtml(devices)}<input type="search" id="rep-search" placeholder="Suchen: Gerät, Fehler, Ticket …" aria-label="Reparaturen durchsuchen"></div>
    <div class="section-title"><span>Offen</span><span>${open.length}</span></div>
    <div class="card">${cards(open) || illustrationsEmptyHtml('Nichts kaputt.')}</div>
    ${done.length ? `<div class="section-title"><span>Erledigt</span><span>${done.length}</span></div><div class="card">${cards(done)}</div>` : ''}
    <p class="muted small" data-css="margin:8px 2px">Die Warteschlange schlägt einen Drucker mit offenem Vorgang nicht vor. Ersatzteile kommen nach „Unterwegs“;
      beim Buchen stehen sie als Kosten beim Drucker. Ohne Garantie bucht die App weitere Kosten beim Abschluss auf den Drucker.</p>`;
  $('#rep-add').addEventListener('click', () => repNewDialog(d));
  $('#rep-dev')?.addEventListener('change', (e) => {
    repUi.device = /** @type {HTMLInputElement} */ (e.target).value;
    renderRepairs();
  });
  $$('[data-rep]', view).forEach((b) => b.addEventListener('click', () => repDialog(d, d.items.find((r) => r.id === Number(b.dataset.rep)))));
  $('#rep-search').addEventListener('input', (e) => repFilter(/** @type {HTMLInputElement} */ (e.target).value));
  if (params instanceof URLSearchParams && legacyParam(params, 'case')) repDialog(d, d.items.find((r) => r.id === Number(legacyParam(params, 'case'))));
}
ROUTES.repairs = renderRepairs;

/* ---- "Report defect" button on printer and AMS cards ---- */
/** Open cases per device ('printer:3' / 'ams:2' → case ID), filled by repLoadOpen @type {Map<string, number>} */
let repOpen = new Map();
/** May this user report something here? Feature "repairs" on and not signed in as view-only. @returns {boolean} */
const repMayReport = () => feat('repairs') && !viewerOnly();
/** Loads the open cases for the buttons (without the feature or on an error: none). @returns {Promise<void>} */
async function repLoadOpen() {
  repOpen = new Map();
  if (!repMayReport()) return;
  try {
    /** @type {RepData} */
    const d = await api('GET', 'repairs');
    d.items.filter((r) => r.status !== 'ok' && r.device_id).forEach((r) => { if (!repOpen.has(repDeviceKey(r))) repOpen.set(repDeviceKey(r), r.id); });
  } catch { /* without the list the cards simply show "report defect" – a second case does no harm */ }
}
/**
 * Button for a device card: "report defect" or, with an open case, the link "repair open".
 * @param {'printer'|'ams'} kind
 * @param {number} id
 * @returns {string} HTML (empty without the feature or write permission)
 */
function repButtonHtml(kind, id) {
  if (!repMayReport() || !id) return '';
  const fall = repOpen.get(`${kind}:${id}`);
  if (fall) return `<a class="btn sm" href="#repairs?case=${fall}" title="Vorgang öffnen">${iconHtml('repairs')} Reparatur offen</a>`;
  return `<button type="button" class="btn sm" data-repmeld="${kind}:${id}">${iconHtml('repairs')} Defekt melden</button>`;
}
/**
 * Wires up the "report defect" buttons in an area.
 * @param {ParentNode} root
 * @param {function(): any} after after reporting (redraw the page)
 * @returns {void}
 */
function repWireButtons(root, after) {
  $$('[data-repmeld]', root).forEach((b) => b.addEventListener('click', async (ev) => {
    ev.preventDefault(); ev.stopPropagation(); // sits in forms and collapsible headers
    try { repNewDialog(await api('GET', 'repairs'), b.dataset.repmeld, async () => { await repLoadOpen(); after(); }); } catch (e) { fail(e); }
  }));
}

/**
 * History per device: selection only useful from two devices on
 * @param {Array<[string, string]>} devices [key, device name]
 * @returns {string} HTML
 */
function repDeviceFilterHtml(devices) {
  if (devices.length <= 1) return '';
  return `<select id="rep-dev" aria-label="Gerät filtern"><option
        value="">Alle Geräte</option>${devices.map(([k, n]) => `<option value="${esc(k)}"${repUi.device === k ? ' selected' : ''}>${esc(
    n)}: Verlauf</option>`).join('')}</select>`;
}
/** Addition to the warranty for the row of the case. @param {boolean|null} warranty @returns {string} */
const repWarrantyText = (warranty) => (warranty === true ? ' · Garantie' : warranty === false ? ' · keine Garantie' : '');
/** Search: hide cases whose device, fault, description or ticket number does not contain the text. @param {string} text @returns {void} */
function repFilter(text) {
  const q = text.trim().toLowerCase();
  $$('[data-search]', view).forEach((el) => { /** @type {HTMLElement} */ (el).hidden = !!q && !el.getAttribute('data-search').includes(q); });
}
/**
 * Link to the ticket (http/https only – other addresses are never shown as a link), opens in a new tab.
 * @param {string|null|undefined} url
 * @returns {string} HTML
 */
const repTicketLinkHtml = (url) => (url && /^https?:\/\//i.test(url)
  ? `<a class="purchase-receipt-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer">Ticket öffnen ↗</a>` : '');
/**
 * Row "Ticket 12345 · open ticket" (empty without a ticket).
 * @param {RepCase} r
 * @returns {string} HTML
 */
function repTicketHtml(r) {
  const parts = [r.ticket_no ? `Ticket <b>${esc(r.ticket_no)}</b>` : '', repTicketLinkHtml(r.ticket_url)].filter(Boolean);
  return parts.length ? `<div class="small rep-ticket">${parts.join(' · ')}</div>` : '';
}
/** Search text of a case (lowercase). @param {RepCase} r @returns {string} */
const repSuchText = (r) => [r.device_name, r.title, r.description, r.ticket_no].filter(Boolean).join(' ').toLowerCase();
/**
 * Spare parts and further costs of a case, each named; the amount on the right of the entry is their sum.
 * @param {number} count number of spare parts
 * @param {number} partsSum their price
 * @param {number} further further costs (workshop, shipping …)
 * @returns {string} text after the dates
 */
function repCostsText(count, partsSum, further) {
  const parts = count ? ` · ${count} Ersatzteil${count === 1 ? '' : 'e'}${partsSum ? ` ${fmtEur(partsSum)}` : ''}` : '';
  return `${parts}${further ? ` · weitere Kosten ${fmtEur(further)}` : ''}`;
}
/**
 * List entry of a case with state, dates and costs.
 * @param {RepCase} r
 * @param {Object<string, string>} stateName display name per status
 * @returns {string} HTML
 */
function repCardHtml(r, stateName) {
  const partsSum = r.parts.reduce((sum, p) => sum + (Number(p.price) || 0) * (Number(p.qty) || 1), 0);
  const partsText = repCostsText(r.parts.length, partsSum, Number(r.cost) || 0);
  const total = partsSum + (Number(r.cost) || 0);
  return `<div class="rep-case" data-search="${esc(repSuchText(r))}"><button class="item pick" data-rep="${r.id}">
      <span class="grow"><b>${iconHtml(REP_DRAWING[r.status] || '')} ${esc(r.device_name)}: ${esc(r.title)}</b>
      <div class="line2">${esc(stateName[r.status] || r.status)} · gemeldet ${fmtDate(r.opened_at)}${r.closed_at ? ` · OK seit ${fmtDate(r.closed_at)}` : ''}${repWarrantyText(
        r.warranty)}${partsText}</div></span>
      ${total ? `<span class="price">${fmtEur(total)}</span>` : ''}</button>${repTicketHtml(r)}</div>`;
}

/**
 * Form "report defect".
 * @param {string} deviceOptions options of the known devices (HTML)
 * @returns {string} HTML
 */
function repNewBodyHtml(deviceOptions) {
  return `<div class="form-grid">
      <label class="field full">Gerät<select name="device">${deviceOptions}<option value="other:">Anderes Gerät …</option></select></label>
      <label class="field full" id="rep-other-w" hidden>Name des Geräts<input type="text" name="other_name" maxlength="80" placeholder="z. B. Filamenttrockner, Kamera"></label>
      <label class="field full">` +
        `Was ist kaputt?<input type="text" name="title" maxlength="120" required
          placeholder="z. B. Düse verstopft, Lüfter laut, ${terms('Mehrfarb-Einheit')} zieht nicht ein"></label>
      <label class="field full">Beschreibung <small class="muted">optional</small><textarea name="description" rows="3"></textarea></label>
      <label class="field">Garantiefall?<select name="warranty"><option value="">noch unklar</option><option value="yes">ja, Garantie</option><option value="no">` +
        `nein, selbst zahlen</option></select></label>
      ${repTicketFieldsHtml(null)}
    </div>`;
}
/**
 * New case: device (printer, AMS or other), what is broken, warranty
 * @param {RepData} d
 * @param {string|null} [preset=null] preselected device, e.g. 'printer:3'
 * @param {function(): any} [after] after reporting; without it = redraw the "repairs" page
 * @returns {void}
 */
function repNewDialog(d, preset = null, after = renderRepairs) {
  const deviceOptions = d.devices.map((x) => `<option value="${x.kind}:${x.id}"${preset === `${x.kind}:${x.id}` ? ' selected' : ''}>${x.kind === 'printer' ? '🖨' : '🧩'} ${esc(
    x.name)}</option>`).join('');
  formOpenModal({
    title: 'Defekt melden', submitLabel: 'Melden',
    body: repNewBodyHtml(deviceOptions),
    /**
     * Report a defect on the chosen device.
     * @param {Object<string, any>} f form values
     * @returns {Promise<void>}
     */
    async onSubmit(f) {
      const [kind, id] = f.device.split(':');
      await api('POST', 'repairs', { device_kind: kind, device_id: Number(id) || null, other_name: f.other_name, title: f.title, description: f.description, warranty: f.warranty
        || null, ticket_no: f.ticket_no, ticket_url: f.ticket_url });
      toast('Gemeldet'); after();
    },
  });
  // name field only for "other device …"
  const deviceSelect = selectionField('#modal [name="device"]');
  const syncOtherName = () => { $('#rep-other-w').hidden = !deviceSelect.value.startsWith('other:'); };
  deviceSelect.addEventListener('change', syncOtherName); syncOtherName();
  repWireWarrantySuggestion(d, deviceSelect);
}
/**
 * Suggest warranty from the purchase receipt: still valid → "yes", expired → "no"; note with link to the receipt.
 * @param {RepData} d
 * @param {HTMLSelectElement} deviceSelect
 * @returns {void}
 */
function repWireWarrantySuggestion(d, deviceSelect) {
  const warrantySelect = selectionField('#modal [name="warranty"]');
  const hint = document.createElement('div');
  hint.className = 'small full';
  warrantySelect.closest('.field').after(hint);
  /** Show the purchase receipt for the chosen device and suggest the warranty. */
  const sync = () => {
    const dev = d.devices.find((x) => `${x.kind}:${x.id}` === deviceSelect.value);
    const b = dev && dev.receipt;
    hint.innerHTML = b ? repReceiptHtml(dev.kind, dev.id, b) : '';
    if (b && b.warranty_until) warrantySelect.value = b.expired ? 'no' : 'yes';
  };
  deviceSelect.addEventListener('change', sync); sync();
}
/**
 * "Warranty until … per purchase receipt" and link to the receipt (not for "view only").
 * @param {string} kind
 * @param {number} id
 * @param {RepReceipt} b
 * @returns {string} HTML
 */
function repReceiptHtml(kind, id, b) {
  const until = b.warranty_until ? `<span class="${b.expired ? 'purchase-receipt-expired' : ''}">${b.expired ? 'Garantie abgelaufen am' : 'Garantie bis'} ${fmtDate(
    b.warranty_until)}</span> <span class="muted">(laut Kaufbeleg)</span>` : '';
  const link = b.has_file && !purchaseReceiptIsViewer() ? `<a class="purchase-receipt-link" href="${purchaseReceiptFileUrl(kind, id)}" download>${
    iconHtml('invoices')} Beleg ansehen</a>` : '';
  return [until, link].filter(Boolean).join(' · ');
}

/** The fields of a case. @param {Object<string, any>} x @returns {Object<string, any>} */
const repBody = (x) => ({ status: x.status, warranty: x.warranty || null, cost: x.cost, note: x.note, description: x.description,
  ticket_no: x.ticket_no, ticket_url: x.ticket_url });
/** Send what was changed in a case. @returns {Promise<boolean>} false = stay in the window */
async function repSend(r, f, form) {
  /** The case as the server holds it now. @returns {Promise<any>} */
  const load = () => formChangesRow(api('GET', 'repairs').then((all) => all.items), r.id);
  const edit = await formChangesCheck(form, { build: repBody, seen: r, load });
  if (edit && Object.keys(edit.body).length) await api('PUT', `repairs/${r.id}`, edit.body);
  return !!edit;
}
/** Edit case: state, note, warranty, costs, order spare part, history @param {RepData} d @param {RepCase|undefined} r @returns {void} */
function repDialog(d, r) {
  if (!r) return;
  const stateName = Object.fromEntries(d.states);
  formOpenModal({ title: `${r.device_name}: ${r.title}`, submitLabel: 'Speichern',
    body: `${r.receipt && r.device_id ? `<p class="small" data-css="margin:0 0 8px">${repReceiptHtml(r.device_kind, r.device_id, r.receipt)}</p>` : ''}
    ${repTicketHtml(r)}${repEditFormHtml(d, r)}
    <div class="section-title"><span>Ersatzteile</span><button type="button" class="linkbtn" id="rep-part" data-leave>+ Ersatzteil bestellen</button></div>
    ${repPartsHtml(r)}
    <div class="section-title"><span>Verlauf</span></div>
    ${repLogHtml(r, stateName)}`,
    onDelete: isAdmin() ? async () => { if (!confirm('Vorgang löschen? Das geht nicht rückgängig.')) return false; await api('DELETE', `repairs/${r.id}`); toast('Gelöscht');
      renderRepairs(); return true; } : null,
    /** Save the state of the repair case. @returns {Promise<false|void>} */
    async onSubmit(f, form) {
      if (!(await repSend(r, f, form))) return false;
      toast(f.status === 'ok' && r.status !== 'ok' ? 'Wieder OK ✅' : 'Gespeichert'); renderRepairs();
    },
  });
  // with warranty there are no further costs – hide the field
  const warrantySelect = selectionField('#modal [name="warranty"]');
  const syncCost = () => { $('#rep-cost-w').hidden = warrantySelect.value === 'yes'; };
  warrantySelect.addEventListener('change', syncCost); syncCost();
  $('#rep-part').addEventListener('click', () => { formModal.close(); setTimeout(() => repPartDialog(r), 0); });
}
/**
 * Form fields for editing a case.
 * @param {RepData} d
 * @param {RepCase} r
 * @returns {string} HTML
 */
function repEditFormHtml(d, r) {
  const selected = (on) => (on ? ' selected' : '');
  return `<div class="form-grid">
      <label class="field">Stand<select name="status">${d.states.map(([k, l]) => `<option value="${k}"${selected(k === r.status)}>${REP_ICON[k] || ''} ${esc(l)}</option>`).join(
        '')}</select></label>
      <label class="field">Garantiefall?<select name="warranty"><option value=""${selected(r.warranty == null)}>noch unklar</option><option value="yes"${selected(
        r.warranty === true)}>ja, Garantie</option><option value="no"${selected(r.warranty === false)}>nein, selbst zahlen</option></select></label>
      <label class="field full" id="rep-cost-w">Weitere Kosten (€) <small class="muted">` +
        `Werkstatt, Versand … ohne Ersatzteile aus „Unterwegs“. Die App bucht sie beim Abschluss auf den Drucker</small>` +
          `<input type="text" inputmode="decimal" name="cost" value="${r.cost != null ? String(r.cost).replace('.', ',') : ''}"></label>
      <label class="field full">Notiz zum Verlauf <small class="muted">optional</small>` +
        `<input type="text" name="note" maxlength="300" placeholder="z. B. Support angeschrieben, Ticket 12345"></label>
      <label class="field full">Beschreibung<textarea name="description" rows="2">${esc(r.description || '')}</textarea></label>
      ${repTicketFieldsHtml(r)}
    </div>`;
}
/**
 * Fields "ticket number at the manufacturer" and "link to the ticket".
 * @param {RepCase|null} r existing case (null = new)
 * @returns {string} HTML
 */
function repTicketFieldsHtml(r) {
  return `<label class="field">Ticketnummer beim Hersteller <small class="muted">z. B. Bambu-Support</small>` +
      `<input type="text" name="ticket_no" maxlength="60" autocomplete="off" value="${esc((r && r.ticket_no) || '')}"></label>
    <label class="field full">Link zum Ticket <small class="muted">https://… (öffnet in neuem Tab)</small>` +
      `<input type="url" name="ticket_url" maxlength="500" inputmode="url" placeholder="https://" value="${esc((r && r.ticket_url) || '')}"></label>`;
}
/**
 * List of the ordered spare parts.
 * @param {RepCase} r
 * @returns {string} HTML
 */
function repPartsHtml(r) {
  const price = (p) => (p.price ? fmtEur(p.price * p.qty) : r.warranty ? 'Garantie' : '–');
  /** Row of a spare part. */
  const row = (p) => `<div class="item"><span class="grow">${p.qty > 1 ? `${p.qty} × ` : ''}${esc(p.description)}<div class="line2">${fmtDate(p.at)}${p.shop ? ` · ${esc(
    p.shop)}` : ''} · unterwegs</div></span><span class="price">${price(p)}</span></div>`;
  return `<div class="card">${r.parts.map(row).join('') || '<div class="empty small">Noch keine</div>'}</div>`;
}
/**
 * History of the case (state changes and notes).
 * @param {RepCase} r
 * @param {Object<string, string>} stateName display name per status
 * @returns {string} HTML
 */
function repLogHtml(r, stateName) {
  /** Row in the history. */
  const row = (l) => {
    const status = l.status ? `<b>${iconHtml(REP_DRAWING[l.status] || '')} ${esc(stateName[l.status] || l.status)}</b>${l.note ? ': ' : ''}` : '';
    const when = new Date(l.ts).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
    return `<div class="item"><span class="grow">${status}${esc(l.note || '')}<div class="line2">${when}${l.user ? ` · ${esc(l.user)}` : ''}</div></span></div>`;
  };
  return `<div class="card">${r.log.map(row).join('')}</div>`;
}
/** Spare part into incoming orders; with warranty it costs nothing @param {RepCase} r @returns {void} */
function repPartDialog(r) {
  formOpenModal({
    title: 'Ersatzteil bestellen', submitLabel: 'Nach Unterwegs',
    body: `<div class="form-grid"><label class="field full">` +
      `Ersatzteil<input type="text" name="description" maxlength="120" required placeholder="z. B. Hotend 0,4 mm, Lüfter, Schneidmesser"></label>
        <label class="field">Anzahl<input type="number" name="qty" min="1" max="99" value="1"></label>
        <label class="field">Preis je Stück (€)${r.warranty ? ' <small class="muted">Garantie: 0 €</small>' : ''}<input type="text" inputmode="decimal" name="price"${r.warranty
          ? ' value="0" readonly' : ''}></label>
        <label class="field full">Shop / Händler <small class="muted">optional</small><input type="text" name="shop" maxlength="80" list="dl-shop"></label></div>
        <p class="small muted">Das Teil steht danach unter Einkauf › Unterwegs. Beim Buchen (Ware angekommen) erfasst die App es als Kosten beim Drucker.</p>`,
    /**
     * Put a spare part for the case into incoming orders.
     * @param {Object<string, any>} p form values
     * @returns {Promise<void>}
     */
    async onSubmit(p) {
      const seen = `${r.parts.length}|${r.closed_at || ''}`;
      if (!await formChangesOvertaken(() => api('POST', `repairs/${r.id}/part`, { ...p, seen }), renderRepairs)) return;
      toast('Unterwegs');
      renderRepairs();
    },
  });
}
