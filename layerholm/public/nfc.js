'use strict';
/* Layerholm – NFC (Web NFC, Chrome on Android only): read chips, write stickers, assign filament chips (OpenSpool,
   OpenPrintTag) and the NFC stickers section on the labels page.
   Prefix: nfc */
/**
 * Types for NFC chips and stickers.
 * @typedef {{ uid: string|null, url: string|null, opt: string|null, ospool: object|null }} NfcReadTag scanned chip (nfcReadOnce)
 * @typedef {{ uid: string, kind: string, target: string, last_seen?: string|null }} NfcTagEntry assigned chip from GET nfc/tags
 * @typedef {{ format: string, brand?: string, material?: string, color_hex?: string, weight_g?: number, remaining_g?: number|null, diameter?: number, nozzle_min?: number,
 *   nozzle_max?: number, bed_min?: number, bed_max?: number, dry_temp?: number, dry_min?: number, density?: number, empty_spool_g?: number, note?: string }} SpoolTagData
 *   filament data of a chip (server: spooltag/decode)
 */

/* ================= NFC ================= */
/** Web NFC exists only in Chrome on Android and only over HTTPS (or localhost) @returns {boolean} */
const nfcAvailable = () => 'NDEFReader' in window;
/** Hint why NFC does not work here and what helps instead. @returns {string} */
const nfcHint = () => (!window.isSecureContext
  ? 'Lesen und Beschreiben direkt in der App geht nur über HTTPS (Chrome auf Android). Ohne HTTPS schreibst du den Link mit der App „NFC Tools“.'
  : 'Dieser Browser kann kein NFC (nur Chrome auf Android). Schreib den Link mit der App „NFC Tools“. Auf dem iPhone öffnet Antippen den Link trotzdem.');
const NFC_READ_TIMEOUT_MS = 30000;
const NFC_LINK_RECORD_TYPES = ['url', 'absolute-url', 'text'];
/** Any web address, or a link of the app without address @param {string} text @returns {boolean} */
const nfcLooksLikeLink = (text) => /^https?:\/\//i.test(text) || !!parseQrLink(text);
/** OpenSpool: JSON record with protocol "openspool" → object, otherwise null @param {NDEFRecord} rec @returns {object|null} */
function nfcOpenSpoolFromRecord(rec) {
  if (rec.recordType !== 'mime' || rec.mediaType !== 'application/json' || !rec.data) return null;
  try {
    const parsed = JSON.parse(new TextDecoder().decode(rec.data));
    return parsed && String(parsed.protocol || '').toLowerCase() === 'openspool' ? parsed : null;
  } catch { return null; /* other or broken JSON does not belong to OpenSpool */ }
}
/**
 * OpenPrintTag (Prusa): filament data as its own record → Base64 for the server, otherwise null
 * @param {NDEFRecord} rec
 * @returns {string|null} Base64
 */
function nfcOpenPrintTagFromRecord(rec) {
  if (rec.recordType !== 'mime' || rec.mediaType !== 'application/vnd.openprinttag' || !rec.data) return null;
  const bytes = new Uint8Array(rec.data.buffer, rec.data.byteOffset, rec.data.byteLength);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
/** Link from a URL or text record, otherwise null @param {NDEFRecord} rec @returns {string|null} */
function nfcLinkFromRecord(rec) {
  if (!NFC_LINK_RECORD_TYPES.includes(rec.recordType)) return null;
  try {
    const text = new TextDecoder(rec.encoding || 'utf-8').decode(rec.data);
    return nfcLooksLikeLink(text) ? text : null;
  } catch { return null; /* unreadable – then simply the next record */ }
}
/**
 * Evaluate the records of a chip: first link, last OpenPrintTag or OpenSpool record.
 * @returns {{ url: string|null, opt: string|null, ospool: object|null }}
 * @param {ReadonlyArray<NDEFRecord>} records
 */
function nfcParseRecords(records) {
  let url = null, opt = null, ospool = null;
  for (const rec of records) {
    const openSpool = nfcOpenSpoolFromRecord(rec);
    if (openSpool) { ospool = openSpool; continue; }
    const printTag = nfcOpenPrintTagFromRecord(rec);
    if (printTag !== null) { opt = printTag; continue; }
    if (!url) url = nfcLinkFromRecord(rec);
  }
  return { url, opt, ospool };
}
/**
 * Read one chip.
 * @param {number} timeoutMs wait this long, then "No chip detected"
 * @param {AbortSignal|null} outer signal from outside (dialog closed → abort reading, see nfcModal)
 * @returns {Promise<{ uid: string|null, url: string|null, opt: string|null, ospool: object|null }>}
 */
function nfcReadOnce(timeoutMs = NFC_READ_TIMEOUT_MS, outer = null) {
  return new Promise((resolve, reject) => {
    const ctl = new AbortController();
    const reader = new NDEFReader();
    const timer = setTimeout(() => { ctl.abort(); reject(new Error('Kein Chip erkannt')); }, timeoutMs);
    const stop = () => { clearTimeout(timer); ctl.abort(); };
    if (outer) outer.addEventListener('abort', () => {
      stop();
      reject(new DOMException('aborted', 'AbortError'));
    }, { once: true });
    reader.addEventListener('reading', (ev) => {
      stop();
      resolve({ uid: ev.serialNumber || null, ...nfcParseRecords(ev.message.records) });
    }, { once: true });
    reader.addEventListener('readingerror', () => {
      stop();
      reject(new Error('Chip nicht lesbar, noch einmal halten'));
    }, { once: true });
    reader.scan({ signal: ctl.signal }).catch((e) => {
      clearTimeout(timer);
      reject(e);
    });
  });
}
/**
 * Writes a link to the chip (overwrites everything).
 * @param {string} url Link
 * @param {AbortSignal} signal aborts the writing
 * @returns {Promise<void>}
 */
async function nfcWriteUrl(url, signal) {
  const w = new NDEFReader();
  await w.write({ records: [{ recordType: 'url', data: url }] }, { overwrite: true, signal });
}
/**
 * Open the "hold the phone to the chip" window. Returns { signal, done }:
 * - signal aborts reading/writing as soon as the window is closed (cancel) – otherwise it would run on for up to 30 s
 *   and later close a completely different window that has been opened in the meantime, or write a chip unasked.
 * - done() closes the window only if it is still this NFC window.
 * @param {string} title title
 * @param {string} body content (HTML)
 * @returns {{ signal: AbortSignal, done: function(): void }}
 */
function nfcModal(title, body) {
  formOpenModal({ title, body, submitLabel: 'Abbrechen', cancelLabel: 'Schließen', onSubmit() {} });
  const ctl = new AbortController();
  const mine = formModal.querySelector('form') || formModal.firstElementChild;
  formAfterClose(() => ctl.abort());
  const done = () => { if (!ctl.signal.aborted && formModal.open && (formModal.querySelector('form') || formModal.firstElementChild) === mine) formModal.close(); };
  return { signal: ctl.signal, done };
}
/** Dialog: hold the chip to the phone → open the target or assign an unknown chip @returns {Promise<void>} */
async function nfcScanDialog() {
  if (!nfcAvailable()) { formOpenModal({ title: 'NFC', body: `<p data-css="margin-top:0">${esc(nfcHint())}</p>`, submitLabel: 'OK', cancelLabel: 'Schließen',
    onSubmit() {} }); return; }
  const m = nfcModal('NFC lesen', '<div class="empty" data-css="padding:24px 0">' + iconHtml('nfc') + ' Handy an den Aufkleber halten …</div>');
  try {
    const tag = await nfcReadOnce(NFC_READ_TIMEOUT_MS, m.signal);
    const r = await api('POST', 'nfc/resolve', { uid: tag.uid, url: tag.url });
    if (m.signal.aborted) return; // cancelled meanwhile
    m.done();
    if (r.known) {
      location.hash = r.hash;
      toast(r.label);
      return;
    }
    if (tag.opt) { nfcSpoolTagDialog(tag, await api('POST', 'spooltag/decode', { opt: tag.opt })); return; }
    if (tag.ospool) { nfcSpoolTagDialog(tag, await api('POST', 'spooltag/decode', { openspool: tag.ospool })); return; }
    await ensureSpools();
    nfcAssignDialog(tag);
  } catch (e) { m.done(); if (e.name !== 'AbortError') toast(e.message); }
}
// Filament chip with data (OpenPrintTag, TigerTag): show, create as a new spool or assign to a spool
const NFC_SPOOLTAG_DEFAULT_WEIGHT_G = 1000;
const NFC_SPOOLTAG_FULL_SHARE = 0.98; // from 98 % remaining the spool still counts as new (measurement inaccuracy of the chip)
/**
 * One "label – value" row; empty values do not appear
 * @param {string} label
 * @param {string|number|null|undefined} value
 * @returns {string} HTML
 */
function nfcSpoolTagRowHtml(label, value) {
  if (value === null || value === undefined || value === '') return '';
  return `<div class="item" data-css="padding:4px 0"><span class="grow muted small">${label}</span><b class="small">${esc(String(value))}</b></div>`;
}
/** "from–to °C" range if at least one value is present @param {number|null|undefined} min @param {number|null|undefined} max @returns {string|null} */
const nfcSpoolTagRange = (min, max) => (min || max ? `${min ?? '?'}–${max ?? '?'} °C` : null);
/**
 * Print and drying values of the chip (empty rows are omitted).
 * @param {SpoolTagData} d
 * @returns {string} HTML
 */
function nfcSpoolTagDetailsHtml(d) {
  const drying = d.dry_temp ? `${d.dry_temp} °C${d.dry_min ? ` · ${pagesFmtDur(d.dry_min * 60)}` : ''}` : null;
  return `<div class="card card-pad" data-css="margin-top:8px">${nfcSpoolTagRowHtml('Düse', nfcSpoolTagRange(d.nozzle_min, d.nozzle_max))}${nfcSpoolTagRowHtml('Bett',
    nfcSpoolTagRange(d.bed_min, d.bed_max))}
        ${nfcSpoolTagRowHtml('Trocknen', drying)}${nfcSpoolTagRowHtml('Dichte', d.density ? `${fmtNum(d.density, 2)} g/cm³` : null)}${nfcSpoolTagRowHtml('Leerspule',
          d.empty_spool_g ? `${fmtNum(d.empty_spool_g)} g` : null)}${nfcSpoolTagRowHtml('Notiz', d.note)}</div>`;
}
/**
 * Content of the "… detected" window: kind, amounts, values and the two buttons.
 * @param {SpoolTagData} d
 * @returns {string} HTML
 */
function nfcSpoolTagBodyHtml(d) {
  const amounts = `${d.weight_g ? `${fmtNum(d.weight_g, 0)} g` : ''}${d.remaining_g != null ? ` · Rest ${fmtNum(d.remaining_g, 0)} g` : ''}${d.diameter ?
    ` · ${fmtNum(d.diameter, 2)} mm` : ''}`;
  return (`<div class="info-box">${dot('', '', d.color_hex)}<span class="grow"><b>${esc([d.brand, d.material].filter(Boolean).join(' ') || 'Filament')}</b>
        <div class="small muted">${amounts}</div></span></div>
      ${nfcSpoolTagDetailsHtml(d)}
      <div class="btn-row" data-css="margin-top:10px;flex-wrap:wrap"><button type="button" class="btn primary" id="stg-new">＋ Als neue Rolle anlegen</button><button type="but`
        + `ton" class="btn" id="stg-assign">Vorhandene Rolle</button></div>`);
}
/**
 * Prefill of a new spool from the chip data
 * @param {SpoolTagData} d
 * @returns {{ manufacturer: string, material: string, color: string, color_hex: string, weight_g: number, status: string, remaining_g: number|string }} fields for
 *   formEditRecord('spools')
 */
function nfcSpoolTagNewSpool(d) {
  const used = d.remaining_g != null && d.weight_g && d.remaining_g < d.weight_g * NFC_SPOOLTAG_FULL_SHARE;
  return { manufacturer: d.brand || '', material: d.material || '', color: '', color_hex: d.color_hex || '', weight_g: d.weight_g || NFC_SPOOLTAG_DEFAULT_WEIGHT_G,
    status: used ? 'opened' : 'new', remaining_g: d.remaining_g ?? '' };
}
/**
 * Assigns the chip to the spool that was just created.
 * @param {NfcReadTag} tag
 * @param {Spool|null} saved saved spool
 * @returns {Promise<void>}
 */
async function nfcSpoolTagAssignToSaved(tag, saved) {
  if (!saved || !saved.id || !tag.uid) return;
  try {
    await api('POST', 'nfc/tags', { uid: tag.uid, kind: 'spool', ref: String(saved.id) });
    toast('Rolle angelegt und Chip zugeordnet');
  } catch { /* spool is created; the chip can still be assigned later */ }
}
/** Shows the data of a filament chip and offers a new spool or an assignment. @param {NfcReadTag} tag @param {SpoolTagData} d @returns {void} */
function nfcSpoolTagDialog(tag, d) {
  formOpenModal({ title: `${d.format} erkannt`, body: nfcSpoolTagBodyHtml(d), submitLabel: 'Schließen', cancelLabel: 'Abbrechen', onSubmit() {} });
  $('#stg-new').addEventListener('click', () => {
    formModal.close();
    // after creating, assign the chip straight to the new spool
    formEditRecord('spools', nfcSpoolTagNewSpool(d), (saved) => nfcSpoolTagAssignToSaved(tag, saved));
  });
  $('#stg-assign').addEventListener('click', () => {
    formModal.close();
    nfcAssignDialog(tag);
  });
}
/** Write OpenPrintTag with the data of a spool to a chip (experimental; intended for NFC-V/ICODE SLIX2) @param {Spool} s @returns {Promise<void>} */
async function nfcWriteOpenPrintTag(s) {
  if (!nfcAvailable()) { toast(nfcHint()); return; }
  const d = await api('GET', `spooltag/encode?id=${s.id}`);
  const bin = Uint8Array.from(atob(d.data), (c) => c.charCodeAt(0));
  const m = nfcModal('OpenPrintTag schreiben',
    `<div class="empty" data-css="padding:24px 0">${iconHtml('nfc')} Handy an den Chip halten …</div><p class="small muted">Überschreibt alles auf dem Chip. Gedacht für
      OpenPrintTag-Chips (NFC-V); NTAG-Aufkleber gehen auch, dann lesen sie aber nur Apps mit OpenPrintTag.</p>`);
  try {
    await new NDEFReader().write({ records: [{ recordType: 'mime', mediaType: d.mime, data: bin }] }, { overwrite: true, signal: m.signal });
    m.done(); toast('OpenPrintTag geschrieben ✓');
  } catch (e) { m.done(); if (e.name !== 'AbortError') toast(`Schreiben fehlgeschlagen: ${e.message}`); }
}
/**
 * Write OpenSpool with the data of a spool (NTAG215/216; material, color, manufacturer, nozzle temperature from the profile)
 * @param {Spool} s
 * @returns {Promise<void>}
 */
async function nfcWriteOpenSpool(s) {
  if (!nfcAvailable()) { toast(nfcHint()); return; }
  const d = await api('GET', `spooltag/encode?id=${s.id}&format=openspool`);
  const m = nfcModal('OpenSpool schreiben',
    `<div class="empty" data-css="padding:24px 0">${iconHtml('nfc')} Handy an den Chip halten …</div><p class="small muted">Überschreibt alles auf dem Chip. Inhalt:
      <code>${esc(d.text)}</code>. Leser und Firmware mit OpenSpool-Unterstützung stellen das Fach damit selbst ein.</p>`);
  try {
    await new NDEFReader().write({ records: [{ recordType: 'mime', mediaType: d.mime, data: new TextEncoder().encode(d.text) }] }, { overwrite: true, signal: m.signal });
    m.done(); toast('OpenSpool geschrieben ✓');
  } catch (e) { m.done(); if (e.name !== 'AbortError') toast(`Schreiben fehlgeschlagen: ${e.message}`); }
}
const NFC_ASSIGN_MAX_HITS = 60; // more hits only make the list cluttered on the phone
/**
 * A spool in the selection list for a new chip.
 * @param {Spool} s
 * @returns {string} HTML
 */
const nfcAssignItemHtml = (s) => `<button type="button" class="item pick" data-nfa="${s.id}">${spoolDot(s, 'sm')}
  <span class="grow"><b>${esc(stockSpoolTitle(s))}</b><div class="line2">${esc(pfSpoolWhere(s))}</div></span></button>`;
/** Assign an unknown chip (e.g. the Bambu chip in the spool) to a spool @param {NfcReadTag} tag @returns {void} */
function nfcAssignDialog(tag) {
  const cands = state.spools.filter((s) => s.status !== 'empty').sort((a, b) => sortAZ(stockSpoolTitle(a), stockSpoolTitle(b)));
  formOpenModal({
    title: 'Neuer Chip',
    body: `<p class="muted small" data-css="margin-top:0">Chip ${esc(tag.uid || '?')} kennt die App noch nicht. Wähle die zugehörige Rolle.</p>
      <input type="search" id="nfa-q" aria-label="Rolle suchen" placeholder="Suchen …" data-css="margin-bottom:8px"><div class="card pick-list" id="nfa-list"></div>`,
    submitLabel: 'Schließen', cancelLabel: 'Abbrechen', onSubmit() {},
  });
  /** Redraw the hit list for the search text and wire the assign buttons. @returns {void} */
  const draw = () => {
    const query = inputValue('#nfa-q').trim();
    const none = `<div class="empty">${query ? 'Keine Rolle passt zur Suche.' : 'Keine Rolle'}</div>`;
    $('#nfa-list').innerHTML = cands.filter((s) => spoolPickHit(s, query)).slice(0, NFC_ASSIGN_MAX_HITS).map(nfcAssignItemHtml).join('') || none;
    $$('#nfa-list [data-nfa]').forEach((b) => b.addEventListener('click', lockedClick(async () => {
      const close = formOwnWindow();
      try { await api('POST', 'nfc/tags', { uid: tag.uid, kind: 'spool', ref: b.dataset.nfa }); close(); toast('Chip zugeordnet'); } catch (e) { fail(e); }
    })));
  };
  $('#nfa-q').addEventListener('input', draw);
  draw();
}
/**
 * Write a link directly onto a sticker (Chrome/Android); otherwise instructions for NFC Tools
 * @param {string} url Link
 * @param {string} what addition in the hint, e.g. lid number
 * @returns {Promise<boolean>} false if the browser cannot do NFC
 */
async function nfcWriteDialog(url, what) {
  if (!nfcAvailable()) return false;
  const m = nfcModal('NFC beschreiben', `<div class="empty" data-css="padding:24px 0">${iconHtml('nfc')} Handy an den Aufkleber ${esc(what || '')} halten …</div>`);
  try {
    await nfcWriteUrl(url, m.signal);
    m.done();
    toast('Aufkleber beschrieben ✓');
  }
  catch (e) { m.done(); if (e.name !== 'AbortError') toast(e.name === 'NotAllowedError' ? 'NFC nicht erlaubt' : `Schreiben fehlgeschlagen: ${e.message}`); }
  return true;
}

/**
 * NFC stickers section on the labels page: read chip, write stickers, assigned chips.
 * @returns {string} HTML
 */
function nfcSettingsHtml() {
  return (`<p class="muted small" data-css="margin-top:0">Auf deine Aufkleber (NTAG213/215, 25 mm) kommt derselbe Link wie im QR-Code. Antippen mit dem Handy öffnet dann `
    + `Deckel bzw. Fach. Das geht auf Android und iPhone ohne App. Die gedruckten Deckel und Fach-Clips haben dafür eine Aussparung auf der Rückseite.</p>
    <div class="btn-row"><button type="button" class="btn" id="nfc-read">${iconHtml('nfc')} Chip lesen</button></div>
    <div class="section-title"><span>Aufkleber beschreiben</span></div>
    <div class="form-grid">
      <label class="field">Für<select id="nfw-kind"><option value="R">Deckel-Nummer</option><option value="F">Fach-Code</option><option value="T">Sorte (Farbmuster, Nummer `
        + `ohne „T“)</option></select></label>
      <label class="field">Nummer / Code<input type="text" id="nfw-ref" placeholder="antippen: deine Nummern" autocomplete="off" list="nfw-list">`
        + `<datalist id="nfw-list"></datalist><small class="muted" id="nfw-was"></small></label>
    </div>
    <div class="info-box small" data-css="display:flex;gap:8px;align-items:center;margin-top:8px"><code class="grow" id="nfw-url" data-css="word-break:break-all">–</code><but`
      + `ton type="button" class="btn sm" id="nfw-copy">Kopieren</button>${nfcAvailable()
        ? '<button type="button" class="btn sm primary" id="nfw-write">' + iconHtml('nfc') + ' Auf Aufkleber schreiben</button>' : ''}</div>
    <p class="muted small" data-css="margin:6px 0 0">Ohne NFC in der App: Link kopieren, in „NFC Tools“ → Schreiben → URL einfügen. Nicht sperren („Lock“), sonst lässt er `
      + `sich nie mehr ändern.</p>
    <p class="muted small" data-css="margin:8px 0 0">${nfcAvailable() ? 'Dieses Gerät kann NFC direkt in der App lesen und beschreiben.' : esc(nfcHint())}</p>
    <div class="section-title"><span>Zugeordnete Chips</span><span id="nfc-n"></span></div>
    <div class="card" id="nfc-tags" data-css="margin:0"><div class="empty">Lädt …</div></div>
    <p class="muted small" data-css="margin:6px 0 0">Hier stehen Chips ohne Link, z. B. der Bambu-Chip in der Rolle, die du einmal zugeordnet hast. Aufkleber mit Link `
      + `brauchen keinen Eintrag.</p>`);
}
const NFC_TAG_KIND_LABELS = { spool: 'Rolle', cap: 'Deckel', loc: 'Fach', sort: 'Sorte', print: 'Druck', part: 'Kleinteil', printer: 'Drucker' };
/**
 * One row of the assigned chips with a delete button.
 * @param {NfcTagEntry} t
 * @returns {string} HTML
 */
function nfcTagItemHtml(t) {
  const lastSeen = t.last_seen ? ` · zuletzt ${esc(fmtDate(t.last_seen.slice(0, 10)))}` : '';
  return `<div class="item"><span class="grow"><b>${esc(t.target)}</b><div class="line2">${NFC_TAG_KIND_LABELS[t.kind] || t.kind} · Chip ${esc(t.uid)}${lastSeen}</div></span>
      <button class="icon-btn" data-nfdel="${esc(t.uid)}" aria-label="Löschen">${ICON.trash}</button></div>`;
}
/**
 * Draw the list of assigned chips; deleting redraws with the server's response
 * @param {HTMLElement} box
 * @param {NfcTagEntry[]} list
 * @returns {void}
 */
function nfcDrawTags(box, list) {
  if (!box.isConnected) return; // #nfc-n now belongs to another drawing of the page
  $('#nfc-n').textContent = String(list.length || '');
  box.innerHTML = list.map(nfcTagItemHtml).join('') || '<div class="empty">Noch keine</div>';
  $$('[data-nfdel]', box).forEach((b) => b.addEventListener('click', lockedClick(async () => {
    if (!confirm('Zuordnung löschen? Das geht nicht rückgängig.')) return;
    try { nfcDrawTags(box, await api('DELETE', `nfc/tags/${encodeURIComponent(b.dataset.nfdel)}`)); } catch (e) { fail(e); }
  })));
}
/**
 * Compose the link for lid/compartment/kind (same form as in the QR code).
 * @param {string} kind R = lid, F = compartment, T = variety
 * @returns {string|null} null if the number or code does not fit
 * @param {string} rawRef typed number or compartment code
 */
function nfcStickerUrl(kind, rawRef) {
  const ref = rawRef.trim().toUpperCase();
  const number = ref.replace(/^T/, '');
  const valid = ['R', 'T'].includes(kind) ? /^\d{1,5}$/.test(number) : /^[A-Z0-9][A-Z0-9-]{0,7}$/.test(ref);
  if (!valid) return null;
  return kind === 'T' ? `${qrBase()}/T/${number}` : `${qrBase()}/${kind}/${ref}`;
}
/** Existing entries per type (R = lid, F = compartment, T = kind), loaded once. @type {Record<string, { value: string, text: string }[]>} */
const nfcStickerSupply = {};
/**
 * Loads what already exists for this type: lids with spool or free, compartment codes with location, kinds with number.
 * @param {string} kind R, F or T
 * @returns {Promise<{ value: string, text: string }[]>}
 */
async function nfcStickerEntries(kind) {
  if (nfcStickerSupply[kind]) return nfcStickerSupply[kind];
  /** @type {{ value: string, text: string }[]} */ let items = [];
  try {
    if (kind === 'R') items = (await api('GET', 'caps/info')).caps.map((/** @type {any} */ c) => ({ value: String(c.no), text: c.spool || 'frei' }));
    if (kind === 'F') items = (await api('GET', 'labels/codes')).map((/** @type {any} */ c) => ({ value: String(c.code), text: c.location || '' }));
    if (kind === 'T') items = (await api('GET', 'sort-card/list')).map((/** @type {any} */ s) => ({ value: String(s.id),
      text: [s.manufacturer, s.material, s.color].filter(Boolean).join(' ') }));
  } catch { items = []; } // without a list, free typing remains
  nfcStickerSupply[kind] = items;
  return items;
}
/**
 * Suggestions for the chosen type in the "Number / code" field (selection list on tap).
 * @param {string} kind R, F or T
 * @returns {Promise<void>}
 */
async function nfcStickerSuggestions(kind) {
  const options = $('#nfw-list'), ref = inputEl('#nfw-ref');
  const items = await whenShown(options, nfcStickerEntries(kind));
  options.innerHTML = items.map((e) => `<option value="${esc(e.value)}">${esc(e.text)}</option>`).join('');
  ref.placeholder = items.length ? 'antippen: deine Nummern' : 'z. B. 7 oder 1-01';
}
/** What belongs to the typed number? Shows it below the field – or warns if the number does not exist. @returns {void} */
function nfcStickerShowWas() {
  const kind = inputValue('#nfw-kind'), roh = inputValue('#nfw-ref').trim().toUpperCase();
  const ref = kind === 'T' ? roh.replace(/^T/, '') : roh; // variety: „T12“ and „12“ mean the same
  const items = nfcStickerSupply[kind] || [];
  const hit = items.find((e) => e.value.toUpperCase() === ref);
  const hint = !ref ? '' : hit ? `✓ ${hit.text || 'vorhanden'}` : items.length ? '⚠ Diese Nummer gibt es bei dir (noch) nicht' : '';
  $('#nfw-was').textContent = hint;
}
/** Shows the link for the input right away and wires up copying or writing. @returns {void} */
function nfcWireStickerWriter() {
  const currentUrl = () => nfcStickerUrl(inputValue('#nfw-kind'), inputValue('#nfw-ref'));
  const showUrl = () => { $('#nfw-url').textContent = currentUrl() || '–'; nfcStickerShowWas(); };
  nfcStickerSuggestions(inputValue('#nfw-kind'));
  $('#nfw-kind').addEventListener('change', () => { nfcStickerSuggestions(inputValue('#nfw-kind')).then(showUrl); });
  $('#nfw-ref').addEventListener('input', showUrl);
  $('#nfw-copy').addEventListener('click', async () => {
    const url = currentUrl();
    if (!url) { toast('Nummer bzw. Code eintragen'); return; }
    try {
      await navigator.clipboard.writeText(url);
      toast('Link kopiert');
    } catch { toast(url); /* without a clipboard, at least show the link */ }
  });
  $('#nfw-write')?.addEventListener('click', () => {
    const url = currentUrl();
    if (!url) { toast('Nummer bzw. Code eintragen'); return; }
    nfcWriteDialog(url, '');
  });
}
/** Loads the assigned chips and wires the buttons of the NFC page. @returns {void} */
function nfcWireSettings() {
  const box = $('#nfc-tags');
  if (!box) return;
  api('GET', 'nfc/tags').then((list) => nfcDrawTags(box, list)).catch((e) => { box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; });
  $('#nfc-read').addEventListener('click', nfcScanDialog);
  nfcWireStickerWriter();
}
