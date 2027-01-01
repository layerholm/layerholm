// A short text or serial number per piece (feature piece_texts, lib/printing/piece-texts.js): the line at a planned print and its window.
// Prefix: piece/PIECE_.

/** @typedef {{ t: string, done_at: string|null, done_by: string|null }} PieceText */

const PIECE_DIGITS = /^(.*?)(\d+)(\D*)$/;
const PIECE_SHOWN = 3;
const PIECE_DATE_CHARS = 10;

/** Numbers counted up from a first one like "VS-001"; without digits there is nothing to count. @param {string} first @param {number} count @returns {string[]} */
function pieceNumbers(first, count) {
  const hit = PIECE_DIGITS.exec(first.trim());
  if (!hit) return [];
  const [, head, digits, tail] = hit;
  return Array.from({ length: Math.max(0, Math.floor(count) || 0) }, (_, i) => `${head}${String(Number(digits) + i).padStart(digits.length, '0')}${tail}`);
}

/**
 * The line at a planned print: how many are done, the first open ones; it opens the window.
 * @param {{ id: number, name: string, qty: number, piece_texts?: PieceText[]|null }} it
 * @returns {string} HTML, empty while the feature is off or for an account without the names of customers
 */
function pieceLineHtml(it) {
  if (!feat('piece_texts') || viewerOnly() || areaOff('customers')) return '';
  const list = it.piece_texts || [], open = list.filter((p) => !p.done_at);
  const names = open.slice(0, PIECE_SHOWN).map((p) => esc(p.t)).join(', ') + (open.length > PIECE_SHOWN ? ' …' : '');
  const text = list.length ? `${list.length - open.length} von ${list.length} Texten fertig${names ? `: ${names}` : ''}` : 'Wunschtext oder Nummern';
  return `<div class="small"><button type="button" class="linkbtn" data-css="text-align:left" data-pieces="${it.id}" data-name="${esc(it.name)}" data-qty="${
    it.qty}">${iconHtml('pencil')} ${text}</button></div>`;
}

/** Date and person of a tick. @param {PieceText} p @returns {string} HTML */
const pieceWhoHtml = (p) => (p.done_at ? `<span class="muted small"> · ${fmtDate(p.done_at.slice(0, PIECE_DATE_CHARS))}${p.done_by ? ` · ${esc(p.done_by)}` : ''}</span>` : '');

/** One piece with its box. @param {PieceText} p @param {number} i @returns {string} HTML */
const pieceRowHtml = (p, i) => `<label class="check full"><input type="checkbox" data-piecetick="${i}"${p.done_at ? ' checked' : ''}>
  <span>${esc(p.t)}${pieceWhoHtml(p)}</span></label>`;

/**
 * What the buyer wrote, as the shop import noted it on the project (lib/util/shop-orders.js): the message and the text at each article.
 * @param {string} note
 * @returns {{ from: string, text: string }[]}
 */
const pieceBuyerTexts = (note) => [...note.matchAll(/^(?:Nachricht des Käufers|Wunschtext \((.*?)\)): (.+)$/gm)]
  .map(([, article, text]) => ({ from: article || 'Nachricht', text }));

/** The fields of the window. @param {PieceText[]} pieces @param {string} note @param {number} qty @returns {string} HTML */
function pieceFormHtml(pieces, note, qty) {
  const bought = pieceBuyerTexts(note).map(({ from, text }, i) =>
    `<p class="small">${esc(from)}: „${esc(text)}“ <button type="button" class="btn sm" data-piecebuyer="${i}">Übernehmen</button></p>`).join('');
  return `<div class="form-grid">${pieces.length ? `<div class="full">${pieces.map(pieceRowHtml).join('')}</div>` : ''}
    ${bought ? `<div class="full"><b class="small">Aus der Bestellung</b>${bought}</div>` : ''}
    <label class="field full"><span class="field-name">Ein Text je Stück, eine Zeile je Text</span><textarea name="texts" rows="5">${
      esc(pieces.map((p) => p.t).join('\n'))}</textarea></label>
    <label class="field"><span class="field-name">Erste Nummer</span><input name="first" placeholder="z. B. VS-001" maxlength="60"></label>
      <label class="field"><span class="field-name">Anzahl</span><input name="count" type="text" ${QUANTITY_ATTRS} value="${qty}"></label>
    <div class="full"><button type="button" class="btn sm" data-piecefill>Nummern eintragen</button></div></div>`;
}

/** Add lines to the text field. @param {HTMLFormElement} form @param {string[]} lines @returns {void} */
function pieceAppend(form, lines) {
  const field = /** @type {HTMLTextAreaElement} */ (form.elements.namedItem('texts'));
  field.value = [field.value.trim(), ...lines].filter(Boolean).join('\n');
  form.dataset.dirty ||= 'field';
}

/** Ticks save at once, the two helpers only fill the field. @param {HTMLFormElement} form @param {number} id @param {PieceText[]} pieces @param {string} note */
function pieceWire(form, id, pieces, note) {
  form.addEventListener('change', (ev) => {
    const box = /** @type {HTMLInputElement} */ (ev.target);
    if (!box.matches('[data-piecetick]')) return;
    const index = Number(box.dataset.piecetick);
    api('PUT', `planned/${id}/pieces`, { index, text: pieces[index].t, done: box.checked }).catch((e) => { box.checked = !box.checked; fail(e); });
  });
  form.addEventListener('click', (ev) => {
    const target = /** @type {HTMLElement} */ (ev.target);
    /** What a field of the window holds. @param {string} name */
    const value = (name) => /** @type {HTMLInputElement} */ (form.elements.namedItem(name)).value;
    if (target.matches('[data-piecebuyer]')) pieceAppend(form, [pieceBuyerTexts(note)[Number(target.dataset.piecebuyer)].text]);
    if (!target.matches('[data-piecefill]')) return;
    const numbers = pieceNumbers(value('first'), Number(value('count')));
    if (numbers.length) pieceAppend(form, numbers); else toast('Die erste Nummer braucht Ziffern, z. B. VS-001');
  });
}

/** The window of one planned print. @param {{ id: number, name: string, qty: number }} item @returns {Promise<void>} */
async function pieceDialog({ id, name, qty }) {
  const { pieces, note } = await api('GET', `planned/${id}/pieces`);
  formOpenModal({ title: `Texte je Stück: ${name}`, submitLabel: 'Speichern', body: pieceFormHtml(pieces, note, qty),
    /** Store the list as typed. @param {Record<string, any>} d */
    async onSubmit(d) {
      await api('PUT', `planned/${id}/pieces`, { texts: String(d.texts).split('\n'), before: pieces.map((/** @type {PieceText} */ p) => p.t) });
      toast('Texte gespeichert');
      await route();
      return true;
    } });
  pieceWire(/** @type {HTMLFormElement} */ ($('form', formModal)), id, pieces, note);
}

document.addEventListener('click', (ev) => {
  const button = ev.target instanceof Element ? /** @type {HTMLElement|null} */ (ev.target.closest('[data-pieces]')) : null;
  if (!button) return;
  ev.preventDefault();
  pieceDialog({ id: Number(button.dataset.pieces), name: button.dataset.name ?? '', qty: Number(button.dataset.qty) || 1 }).catch(fail);
});
