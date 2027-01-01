'use strict';
/*
 * Layerholm – print QR codes: generate 3MF files for Bambu Studio, either spool lids (hub hole size,
 * numbers) or bin labels with a mount (shelf clamp, Panda Station, clamp clip, flat, custom clip).
 */
// Prefix: qr – global names in this file are named qr… or QR_… (tools/global-names.mjs checks this)

/**
 * Base of the links for QR codes and NFC (settings › stock › QR codes and NFC), otherwise the current address. Small letters for text, clipboard
 * and chip; the server turns the address into capitals only inside the QR code (smaller modules, art A6).
 * @returns {string}
 */
function qrBase() {
  const s = (typeof state === 'object' && state.settings && state.settings.qr_base) || '';
  return String(s || location.origin).replace(/(?<!\/)\/+$/, '').toLowerCase();
}

/**
 * The address that goes into the printed codes, with a warning if only this computer can open it, and the way to the setting.
 * @returns {string} HTML
 */
function qrBaseHintHtml() {
  const base = qrBase();
  const local = /^https?:\/\/([^/]*\.)?(localhost|127(\.\d+){3}|\[::1\])(:\d+)?(\/|$)/i.test(base);
  return `<p class="small" id="qr-base-info" data-css="margin:10px 0 0">Die Codes führen zu <code>${esc(base)}</code>. ${
    jumpLinkHtml('Adresse ändern', 'stock', 'qr-base')}</p>${local ? '<p class="notice warn" id="qr-base-local">Diese Adresse öffnet nur dieser Rechner. ' +
    'Ein Handy findet die App damit nicht. Trag vor dem Drucken die Adresse ein, unter der die App im Netz erreichbar ist.</p>' : ''}`;
}

// Print QR codes (3MF for Bambu Studio): spool lids or bin labels (shelf, Panda Station, Kallax)
// only dimensions, fastening and variant/side/position of the shelf clamp are remembered; tabs and mount start fresh every time
// Shelf clamp: over one or two struts, which strut of the bin and where the sign sits in front (first entry = default)
const QR_STRUT_COUNTS = [['1', 'Klemme (1 Strebe)'], ['2', 'Klemme (2 Streben, Regale nebeneinander)']];
const QR_STRUT_SIDES = [['right', 'Rechte Strebe'], ['left', 'Linke Strebe']];
const QR_STRUT_PLACES = [['flush', 'Innen bündig'], ['centered', 'Mittig']];
/**
 * Remembered value if it is one of the options, otherwise the first (default).
 * @param {unknown} value
 * @param {string[][]} options [[value, text], …]
 * @returns {string}
 */
const qrChoice = (value, options) => (options.some(([v]) => v === value) ? String(value) : options[0][0]);
/** Last chosen dimensions and mounting; tab and holder start from scratch each time. Older versions stored some of the names in German (legacyStored). */
const qrUi = (() => {
  const s = store.get('qrUi', {}) || {};
  const fitClass = legacyStored('qrUi', s, 'fitClass');
  return { tab: 'lid', mount: 'strut', hole: s.hole || CAP_HOLE_DEFAULT, thick: s.thick || '2', depth: s.depth || '10', fix: legacyValue('labelFix', s.fix) || 'adhesive',
    magnet: s.magnet || '8x2',
    struts: qrChoice(legacyStored('qrUi', s, 'struts'), QR_STRUT_COUNTS), side: qrChoice(legacyValue('strutSide', legacyStored('qrUi', s, 'side')), QR_STRUT_SIDES),
    placement: qrChoice(legacyValue('strutPlacement', legacyStored('qrUi', s, 'placement')), QR_STRUT_PLACES), dm: s.dm || '12',
    fitClass: ['A', 'B', 'C'].includes(fitClass) ? fitClass : 'A' };
})();
const QR_MOUNT_INFO = {
  strut: { label: 'Filament-Regal', hint: 'Schild mit Klemme. Du schiebst es von vorne über die Strebe, Rastnasen auf beiden Seiten greifen in die Löcher der Strebe.',
    prefix: '',
    link: { text: 'Für das Regal „Filament Rack System – Spool & Filament Holder“ (MakerWorld ↗)',
      url: 'https://makerworld.com/de/models/1028236-filament-rack-system-spool-filament-holder#profileId-1010841' } },
  handle: { label: 'Panda Station', hint: 'Klemm-Clip für den Griff der Panda Station.', prefix: 'P-' },
  rod: { label: 'Runde Stange', hint: 'Clip für Regale mit runden Stangen (z. B. Rohr- oder Futterregale). Du klipst ihn von vorne auf die Stange. '
    + 'Miss den Durchmesser der Stange mit dem Messschieber.', prefix: 'S-' },
  clip: { label: 'Klemm-Clip', hint: 'Für jede Kante: Regalbrett, Kistenrand, Griff, Blech. Miss die Dicke mit dem Messschieber. '
    + 'Das Schild hängt unter der Kante.', prefix: 'C-' },
  flat: { label: 'Flach', hint: 'Flaches Schild (30 mm). Befestige es mit Klebeband, Schrauben oder Magneten (z. B. Kallax, Metallregal).', prefix: 'K-' },
  own: { label: 'Eigener Clip', hint: 'Lade ein eigenes Halter-Modell hoch. '
    + 'Die App sucht ebene Flächen und setzt den QR-Code mit Fachnummer als Farbeinlage auf.', prefix: 'E-' },
};
const qrClipUi = { list: null, needs: null, sel: null };
/**
 * Hint line under the mount tabs as HTML; for the filament shelf with a link to the shelf model (http/https only,
 * new tab without access to this page).
 * @param {string} mount
 * @returns {string} HTML
 */
function qrMountHintHtml(mount) {
  const info = QR_MOUNT_INFO[mount];
  const link = info.link && /^https?:\/\//i.test(info.link.url)
    ? ` <a href="${esc(info.link.url)}" target="_blank" rel="noopener noreferrer">${esc(info.link.text)}</a>` : '';
  return `${esc(info.hint)}${link}`;
}
/** Selected custom clip. @returns {AppClip|null} */
const qrCurClip = () => (qrClipUi.list || []).find((c) => c.id === qrClipUi.sel) || null;
const QR_MAGNET_SIZES = [['6x2', 'Ø 6 × 2 mm'], ['8x2', 'Ø 8 × 2 mm'], ['10x2', 'Ø 10 × 2 mm'], ['10x3', 'Ø 10 × 3 mm'], ['12x3', 'Ø 12 × 3 mm']];
/**
 * Address suffix: settings of the selected mount
 * @returns {string} "&…" or empty
 */
const qrMountQuery = () => qrUi.mount === 'strut' ? `&struts=${qrUi.struts}${qrUi.struts === '2' ? '' : `&side=${qrUi.side}&placement=${qrUi.placement}`}`
  : qrUi.mount === 'clip' ? `&thick=${encodeURIComponent(qrUi.thick)}&depth=${encodeURIComponent(qrUi.depth)}`
  : qrUi.mount === 'rod' ? `&d=${encodeURIComponent(qrUi.dm)}&fit_class=${qrUi.fitClass}`
  : qrUi.mount === 'flat' ? `&fix=${qrUi.fix}${qrUi.fix === 'magnet' ? `&magnet=${qrUi.magnet}` : ''}`
  : qrUi.mount === 'own' && qrCurClip() ? `&clip=${qrCurClip().id}&face=${qrCurClip().face}` : '';
/**
 * Number list compact: 1,2,3,5 → „1–3, 5“
 * @param {number[]} arr sorted ascending
 * @returns {string}
 */
const qrNumRanges = (arr) => {
  const out = []; let i = 0;
  while (i < arr.length) {
    let j = i;
    while (j + 1 < arr.length && arr[j + 1] === arr[j] + 1) j++;
    out.push(j > i ? `${arr[i]}–${arr[j]}` : `${arr[i]}`);
    i = j + 1;
  }
  return out.join(', ');
};
// hub hole sizes to choose from; "custom" shows a field for an own size
const QR_CAP_HOLE_PRESETS = [['55', 'Ø 55 · 1 kg (Bambu, Polymaker, eSun …), Polymaker 3 kg'], ['63', 'Ø 63 · Sunlu 3 kg'], ['52', 'Ø 52 · z. B. Atomic, Essentium'], ['32',
  'Ø 32 · 5 kg (Polymaker u. a.)'], ['custom', 'Eigenes Maß …']];
const QR_CAP_HOLE_SIZES = ['55', '63', '52', '32'];
const QR_CLAMP_THICK_MM = [0.8, 25];   // clamp clip: edge thickness from–to
const QR_CLAMP_DEPTH_MM = [5, 30];     // clamp clip: jaw depth from–to
const QR_NOS_MAX = 200;             // range like 12-300 when reprinting: at most this many numbers
const QR_CLIP_FACE_MARGIN_MM = 0.8;    // measured side length of a face + margin = usable space
const QR_CLIP_NEEDS_FALLBACK = { qr: 17.3, withText: 25 }; // minimum size if the server does not supply it
const QR_INPUT_DEBOUNCE_MS = 400;
/**
 * Is the dimension within the allowed range (limits included)?
 * @param {number} v dimension in mm
 * @param {number[]} options [from, to] in mm
 * @returns {boolean}
 */
const qrInMmRange = (v, [lo, hi]) => v >= lo && v <= hi;
/**
 * Plausible hub hole diameter for a lid?
 * @param {number} mm diameter in mm
 * @returns {boolean}
 */
const qrIsCapHole = (mm) => mm >= CAP_HOLE_MIN_MM && mm <= CAP_HOLE_MAX_MM;

/* ---------- Print QR codes: tab „Rollen-Deckel“ ---------- */
/**
 * Hub hole selection with a field for a custom size and a lid preview.
 * @param {AppCapsInfo} info
 * @param {string} holeSel selected size in mm
 * @returns {string} HTML
 */
function qrCapsHoleHtml(info, holeSel) {
  const preset = QR_CAP_HOLE_SIZES.includes(holeSel);
  return `<div class="form-grid" data-css="margin-bottom:6px">
        <label class="field">Nabenloch der Spule<select name="hole">${QR_CAP_HOLE_PRESETS
    .map(([v, t]) => `<option value="${v}"${(preset ? holeSel : 'custom') === v ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
        <label class="field" id="lid-holeown"${preset ? ' hidden' : ''}>Lochdurchmesser (mm)<input type="text" inputmode="decimal" name="hole_mm" value="${preset ? '' : esc(
          holeSel)}" placeholder="30 bis 80, mit Messschieber messen"></label>
      </div>
      <div class="qr-prev"><img id="lid-prev" src="/api/labels/preview.svg?kind=lid&no=${info.last + 1}&hole=${encodeURIComponent(
        holeSel)}" alt="Vorschau Deckel" width="120" height="120"
        data-css="flex:none;width:120px;aspect-ratio:1"><span class="muted small">So sieht ein Deckel aus. Unter dem Code steht die Deckelnummer (bei
          kleinen Löchern unter 45 mm nur der Code, damit er lesbar bleibt). Maße der Hersteller schwanken. Miss im Zweifel das Loch nach.</span></div>`;
}
/**
 * Overview of the assigned lid numbers and the next new ones.
 * @param {AppCapsInfo} info
 * @returns {string} HTML
 */
function qrCapsNumbersInfoHtml(info) {
  return `<div class="info-box small" data-css="display:block">${info.last
    ? `Bisher erzeugt: <b>Nr. 1–${info.last}</b>${info.heat_last > 900 ? ` · hitzefest <b>901–${info.heat_last}</b>` : ''} · auf Rollen: ${info.used}${info.free.length
      ? ` · frei: ${qrNumRanges(info.free)}` : ''}<br>Nächste neue Nummer: <b>${info.last + 1}</b>${info.heat_last ? ` · hitzefest: <b>${info.heat_last + 1}</b>` : ''}`
    : `Noch keine Deckel erzeugt. Die Nummern beginnen bei 1${info.heat_last ? ', hitzefeste bei 901' : ''}.`}</div>`;
}
/**
 * Reprint section: tiles of the existing lids and number field.
 * @param {AppCapsInfo} info
 * @returns {string} HTML
 */
function qrCapsReprintHtml(info) {
  return `<div data-capbox="reprint" hidden>
        ${info.caps.length
          ? `<div class="small muted" data-css="margin-bottom:4px">Antippen, was nachgedruckt werden soll (unter der Nummer: Rolle, auf der der Deckel steckt):</div>
        <div class="cap-grid">${info.caps.map((c) => `<button type="button" class="cap-chip" data-capno="${c.no}" title="${esc(c.spool || 'frei')}">
          <b>${c.no}</b><small>${c.spool ? `${spoolDot(c, 'sm')}${esc(c.spool)}` : '<span class="muted">frei</span>'}</small></button>`).join(
            '')}</div>` : '<div class="empty small">Noch keine Deckel erzeugt.</div>'}
        <label class="field full" data-css="margin-top:8px">Nummern <small class="muted">(oder eintippen, z. B. „12-16“; die App vergibt keine neuen
          Nummern)</small><input type="text" name="nos" autocomplete="off"></label>
      </div>`;
}
/**
 * Checkbox row of a spool without a lid; 🔥 if it needs a heat-resistant one.
 * @param {Spool} s
 * @param {string|undefined} hotList materials dried hot (comma list), empty = default
 * @returns {string} HTML
 */
function qrCapsCandidateHtml(s, hotList) {
  const hot = stockHotDry(s.material, hotList);
  return `<label class="item check" data-lid="${s.id}">${spoolDot(s, 'sm')}<input type="checkbox" name="s${s.id}"${
    hot ? ' data-hot' : ''}> <span class="grow">${esc(stockSpoolTitle(s))}${hot ? ` ${iconHtml('flame')}` : ''}
    <div class="line2">${esc([stockSpoolNo(s), SPOOL_STATUS[s.status], stockPlaceName(s),
      hot ? 'braucht hitzefesten Deckel' : ''].filter(Boolean).join(' · '))}</div></span></label>`;
}
/**
 * New lids section: count, heat-resistant and spools that get a lid right away.
 * @param {AppCapsInfo} info
 * @param {Spool[]} cand spools without lid
 * @returns {string} HTML
 */
function qrCapsNewHtml(info, cand) {
  return `<div data-capbox="new">
      <div class="form-grid">
        <label class="field">Anzahl neue Deckel<input type="number" inputmode="numeric" name="count" min="1" max="16" value="4"></label>
        <div class="field muted small" data-css="justify-content:end">Angehakte Rollen bekommen gleich einen Deckel; der Rest bleibt frei zum Zuordnen per Scan.</div>
        <label class="check full"><input type="checkbox" name="heat"> ${iconHtml('flame')} Hitzefest: eigene Nummern ab 901, für Rollen, die du heiß trocknest (${
          esc(info.hot_dry_materials
          || 'ASA, PC, PA …')}). In ASA oder PC drucken.</label>
        <div class="full info-box small warn-txt" id="lid-hotwarn" hidden>Eine angehakte Rolle braucht einen hitzefesten Deckel. Ein normaler
          Deckel verzieht sich beim Trocknen. <button type="button" class="btn sm" id="lid-hotfix">Hitzefeste Deckel nehmen</button></div>
      </div>
      ${cand.length >= SETTINGS_LIST_SEARCH_FROM ? `<input type="search" id="lid-q" placeholder="Rolle suchen: Farbe, Hersteller, Ort, Nummer" autocomplete="off"
        aria-label="Rolle suchen">` : ''}
      <div class="card" data-css="max-height:34vh;overflow:auto;margin-top:8px"><div class="empty" id="lid-none" hidden>Keine passende Rolle</div>${
        cand.map((s) => qrCapsCandidateHtml(s, info.hot_dry_materials)).join('')
        || '<div class="empty">Alle Rollen haben schon einen Deckel</div>'}</div>
      </div>`;
}
/**
 * Content of the tab „Rollen-Deckel“.
 * @param {AppCapsInfo} info
 * @param {Spool[]} cand spools without lid
 * @returns {string} HTML
 */
function qrCapsLidHtml(info, cand) {
  return `<p class="muted small" data-css="margin-top:0">Deckel für das Nabenloch, bündig, tauglich für ${
    terms('Mehrfarb-Einheiten')}. Jeder Deckel hat eine eigene Nummer und lässt
  sich später
    auf eine neue Rolle umstecken: scannen und neu zuordnen. Bis 16 Stück pro Platte (große Deckel weniger).</p>
      ${qrCapsHoleHtml(info, qrUi.hole || CAP_HOLE_DEFAULT)}
      ${qrCapsNumbersInfoHtml(info)}
      <span class="seg block-seg" data-css="margin:8px 0">${[['new', 'Neue Deckel'], ['reprint', 'Nachdrucken']].map(([k, t]) =>
        `<button type="button" data-capmode="${k}" class="${k === 'new' ? 'on' : ''}">${t}</button>`).join('')}</span>
      ${qrCapsReprintHtml(info)}
      ${qrCapsNewHtml(info, cand)}`;
}

/* ---------- Print QR codes: bins tab ---------- */
/**
 * Content of the bins tab: mount, options, preview and bin list.
 * @returns {string} HTML
 */
function qrCapsCompartmentHtml() {
  const mounts = Object.entries(QR_MOUNT_INFO).filter(([k]) => k !== 'own' || feat('custom_clip'));
  return `<p class="muted small" data-css="margin-top:0">` +
    `Etiketten für Fächer. Scannen öffnet das Lager gefiltert auf den Lagerort (Zahlen = Filament-Regal, P- = Panda Station, S- = runde Stange, ` +
    `C- = Klemm-Clip, K- = flach, E- = eigener Clip).</p>
      <span class="seg block-seg" data-css="margin-bottom:8px">${mounts.map(([k, v]) => `<button type="button" data-qm="${k}" class="${qrUi.mount === k
        ? 'on' : ''}">${v.label}</button>`).join('')}</span>
      <p class="small" id="qr-mhint" data-css="margin:0 0 8px">${qrMountHintHtml(qrUi.mount)}</p>
      <div class="form-grid" id="qr-mopts" data-css="margin-bottom:6px"></div>
      <div class="qr-prev"><img id="qr-fprev" alt="Vorschau Etikett" height="140"><span class="muted small" id="qr-fprevtxt"></span></div>
      <div class="form-grid" id="qr-gen"></div>
      <label class="field full" data-css="margin-top:6px">Fächer <small class="muted">(durch Komma oder Leerzeichen getrennt)</small>` +
        `<textarea name="codes" rows="3" placeholder="z. B. 1-01, 1-02, 1-03"></textarea></label>
      <label class="field full" id="qr-create" data-css="margin-top:6px">Fächer gleich anlegen in <small class="muted">(wähle Lager oder Regal;
        die App legt die Fächer als Unterorte an und ordnet sie den Etiketten zu)</small>
        <select name="stock"><option value="">nicht anlegen (nur Etiketten)</option>${locTree().map(({ l, depth }) =>
          `<option value="${esc(l.name)}">${'  '.repeat(depth)}${esc(l.name)}</option>`).join('')}</select></label>
      <p class="full small warn-txt" id="qr-unit-note" role="status" hidden></p>
      <div id="qr-printed"></div>`;
}
/**
 * Content of the print QR codes window with both tabs.
 * @param {AppCapsInfo} info
 * @param {Spool[]} cand spools without lid
 * @returns {string} HTML
 */
function qrCapsModalBody(info, cand) {
  return `<span class="seg block-seg" data-css="margin-bottom:10px"><button type="button" data-qt="lid" class="${qrUi.tab === 'lid'
    ? 'on' : ''}">Rollen-Deckel</button><button type="button" data-qt="compartment" class="${qrUi.tab === 'compartment' ? 'on' : ''}">Fächer</button></span>
      <div data-qbox="lid"${qrUi.tab === 'lid' ? '' : ' hidden'}>${qrCapsLidHtml(info, cand)}</div>
      <div data-qbox="compartment"${qrUi.tab === 'compartment' ? '' : ' hidden'}>${qrCapsCompartmentHtml()}</div>
      <label class="check" data-css="margin-top:10px"><input type="checkbox" name="nfcpocket"${feat('nfc')
        ? ' checked' : ''}> ${iconHtml('nfc')} Mit Aussparung für NFC-Aufkleber (Ø 25 mm): Deckel innen, Fach-Clips hinten (Clips dann 30 mm breit)</label>
      ${qrBaseHintHtml()}
      <p class="muted small" data-css="margin:10px 0 0">Druck: Code-Seite liegt auf dem Bett · Filament 1 = Weiß, Filament 2 = Schwarz.</p>`;
}

/* ---------- Print QR codes: create 3MF ---------- */
/**
 * Downloads the 3MF for reprinting existing lid numbers.
 * @param {Object<string, string>} d form values
 * @param {string} query address suffix (&nfc, &hole)
 * @returns {Promise<(boolean|void)>} false = window stays open
 */
async function qrDownloadCapsReprint(d, query) {
  if (!String(d.nos || '').trim()) { toast('Nummern eintragen, z. B. 12-16'); return false; }
  const name = await downloadFile(`/api/labels/cap.3mf?nos=${encodeURIComponent(d.nos)}${query}`);
  toast(`${name} heruntergeladen`);
}
/**
 * Downloads the 3MF for new lids; ticked spools are assigned them right away.
 * @param {Object<string, string>} d form values
 * @param {string} query address suffix (&nfc, &hole)
 * @param {Spool[]} cand spools without a lid
 * @returns {Promise<(boolean|void)>} false = window stays open
 */
async function qrDownloadCapsNew(d, query, cand) {
  const assign = cand.filter((s) => d[`s${s.id}`] === 'on').map((s) => s.id);
  const count = Math.max(assign.length, Number(d.count) || 0);
  if (count < 1 || count > CAPS_PER_PLATE) { toast('1 bis 16 Deckel pro Platte'); return false; }
  const name = await downloadFile(`/api/labels/cap.3mf?count=${count}${assign.length ? `&assign=${assign.join(',')}` : ''}${d.heat === 'on' ? '&heat=1' : ''}${query}`);
  toast(`${name} heruntergeladen`);
  // new lids are now on spools → refresh the stock page, but only if it is currently open
  setTimeout(() => { if (/^#?(lager)?(\?|$)/.test(location.hash || '#stock')) stockRefresh(); }, 500);
}
/**
 * Validate the input for bin labels; returns an error message or null
 * @param {string[]} codes bins
 * @param {string} nfcQ "&nfc=1" or empty
 * @returns {string|null}
 */
function qrCompartmentInputProblem(codes, nfcQ) {
  if (!codes.length) return 'Fächer eintragen';
  if (qrUi.mount === 'clip' && !qrInMmRange(parseNum(qrUi.thick), QR_CLAMP_THICK_MM)) return 'Dicke der Kante: 0,8 bis 25 mm';
  if (qrUi.mount === 'clip' && !qrInMmRange(parseNum(qrUi.depth), QR_CLAMP_DEPTH_MM)) return 'Tiefe: 5 bis 30 mm';
  if (qrUi.mount === 'flat' && qrUi.fix === 'magnet' && nfcQ) return 'Magnet und NFC-Aufkleber zusammen gehen nicht';
  if (qrUi.mount === 'own' && !qrCurClip()) return 'Lade zuerst einen Clip hoch';
  return null;
}
/** The typed compartment codes. @param {string} text @returns {string[]} */
const qrCompartmentCodes = (text) => String(text || '').split(/[\s,;]+/).map((c) => c.trim()).filter(Boolean);
/** Names the compartments get when they are created in a shelf (none without one). @param {string} stock @param {string[]} codes @returns {string[]} */
const qrCompartmentNames = (stock, codes) => (stock ? codes.map((c) => `${stock} Fach ${c.toUpperCase()}`) : []);
/** Warning when the shelf now holds more than it has room for (nothing is refused). @param {string} stock @returns {string} '' = fits */
function qrOverfullText(stock) {
  const { used, cap } = locUsage(stock);
  return cap !== null && used > cap ? `. Achtung: „${stock}“ ist überfüllt, ${used} von ${cap} ${plural(cap, 'Platz', 'Plätzen')} belegt` : '';
}
/**
 * Downloads the 3MF with bin labels for the selected mount.
 * @param {Object<string, string>} d form values
 * @param {string} nfcQ „&nfc=1“ or empty
 * @returns {Promise<(boolean|void)>} false = window stays open
 */
async function qrDownloadCompartmentLabels(d, nfcQ) {
  if ((qrUi.mount === 'strut' || qrUi.mount === 'rod') && d.clamptest === 'on') {
    store.set('qrUi', qrUi);
    toast(`${await downloadFile(`/api/labels/compartment.3mf?mount=${qrUi.mount}&test=1${qrMountQuery()}`)} heruntergeladen`);
    return;
  }
  const codes = qrCompartmentCodes(d.codes);
  const problem = qrCompartmentInputProblem(codes, nfcQ);
  if (problem) { toast(problem); return false; }
  if (!await locationsUnitConfirmed(qrCompartmentNames(d.stock, codes))) return false;
  store.set('qrUi', qrUi);
  let created = '';
  if (d.stock) {
    const r = await api('POST', 'labels/create', { stock: d.stock, codes });
    locationsSet(await api('GET', 'locations'));
    created = ` · ${r.created.length} ${plural(r.created.length, 'Fach', 'Fächer')} angelegt${r.existing.length ? `, ${r.existing.length} schon vorhanden` : ''}`
      + qrOverfullText(d.stock);
  }
  const name = await downloadFile(`/api/labels/compartment.3mf?mount=${qrUi.mount}&codes=${encodeURIComponent(codes.join(','))}${nfcQ}${qrMountQuery()}`);
  const upper = codes.map((c) => c.toUpperCase());
  if (feat('nfc') && nfcAvailable()) toastWithButton(`${name} heruntergeladen${created}`, 'Jetzt RFID zuordnen', () => qrRfidRow(upper));
  else toast(`${name} heruntergeladen${created}`);
}
/**
 * Assign chips to the bins in order: hold the phone to the chip of the displayed bin, then the next one.
 * A chip that was already used in this round is rejected (otherwise it would overwrite the assignment of the previous bin).
 * @param {string[]} codes bin codes in the order of the chips
 * @returns {Promise<void>}
 */
async function qrRfidRow(codes) {
  const m = nfcModal('RFID zuordnen', '<div id="rf-txt" class="empty" data-css="padding:24px 0"></div><div id="rf-err" class="small warn-txt" role="alert"></div>');
  const already = new Set();
  for (let i = 0; i < codes.length;) {
    $('#rf-txt').innerHTML = `Fach <b>${esc(codes[i])}</b> (${i + 1} von ${codes.length}): Handy an den Chip halten …`;
    const step = await qrRfidStep(codes[i], already, m.signal);
    if (step < 0) return;
    i += step;
  }
  m.done();
  toast(`${already.size} Chips zugeordnet`);
}
/**
 * One chip for one bin: read, check, assign. Errors appear in the window, the chip may be held again.
 * @param {string} code bin code
 * @param {Set<string>} already chips already handled in this round
 * @param {AbortSignal} signal window closed
 * @returns {Promise<number>} 1 = assigned, 0 = again, -1 = cancelled
 */
async function qrRfidStep(code, already, signal) {
  try {
    const tag = await nfcReadOnce(NFC_READ_TIMEOUT_MS, signal);
    if (!tag.uid) throw new Error('Dieser Chip hat keine Kennung');
    if (already.has(tag.uid)) throw new Error('Dieser Chip war schon dran. Halte den nächsten Chip ans Handy');
    await api('POST', 'nfc/tags', { uid: tag.uid, kind: 'loc', ref: code });
    already.add(tag.uid);
    $('#rf-err').textContent = '';
    return 1;
  } catch (e) {
    if (e.name === 'AbortError') return -1;
    $('#rf-err').textContent = e.message;
    return 0;
  }
}
/**
 * „3MF herunterladen“; false = window stays open
 * @param {Object<string, string>} d Formularwerte
 * @param {AppCapsCtx} ctx
 * @returns {Promise<(boolean|void)>}
 */
async function qrSubmitCaps(d, ctx) {
  const nfcQ = d.nfcpocket === 'on' ? '&nfc=1' : '';
  const hole = d.hole === 'custom' ? parseNum(d.hole_mm) : Number(d.hole);
  const isCap = qrUi.tab === 'lid';
  if (isCap && !qrIsCapHole(hole)) { toast('Lochdurchmesser 30 bis 80 mm'); return false; }
  const holeQ = isCap && hole !== Number(CAP_HOLE_DEFAULT) ? `&hole=${hole}` : '';
  if (isCap) { qrUi.hole = String(hole); store.set('qrUi', qrUi); }
  try {
    if (isCap && ctx.capMode === 'reprint') return await qrDownloadCapsReprint(d, nfcQ + holeQ);
    if (isCap) return await qrDownloadCapsNew(d, nfcQ + holeQ, ctx.cand);
    return await qrDownloadCompartmentLabels(d, nfcQ);
  } catch (e) { fail(e); return false; }
}

/* ---------- Print QR codes: handling tab „Rollen-Deckel“ ---------- */
/**
 * Read lid numbers from text with ranges: "12-16, 20" → {12,13,14,15,16,20}.
 * @param {string} text numbers and ranges
 * @returns {Set<number>}
 */
function qrParseCapNumbers(text) {
  return new Set(String(text || '').split(/[\s,;]+/).flatMap((p) => {
    const range = p.match(/^(\d+)\s*-\s*(\d+)$/);
    if (!range) return /^\d+$/.test(p) ? [Number(p)] : [];
    const out = [];
    for (let i = +range[1]; i <= +range[2] && out.length < QR_NOS_MAX; i++) out.push(i);
    return out;
  }));
}
/**
 * Reprint: tiles on/off ↔ number field
 * @param {HTMLElement} m the window
 * @returns {void}
 */
function qrWireCapsReprint(m) {
  const nosIn = inputEl('input[name=nos]', m);
  /** Turn the lid buttons on/off to match the typed numbers. */
  const syncCaps = () => {
    const s = qrParseCapNumbers(nosIn.value);
    $$('[data-capno]', m).forEach((b) => b.classList.toggle('on', s.has(Number(b.dataset.capno))));
  };
  $$('[data-capno]', m).forEach((b) => b.addEventListener('click', () => {
    const s = qrParseCapNumbers(nosIn.value), n = Number(b.dataset.capno);
    if (s.has(n)) s.delete(n); else s.add(n);
    nosIn.value = qrNumRanges([...s].sort((x, y) => x - y)).replace(/–/g, '-');
    syncCaps();
  }));
  nosIn.addEventListener('input', syncCaps);
}
/** Handling of the spool lids tab: new/reprint, hub hole and preview. @param {AppCapsCtx} ctx @returns {void} */
function qrWireCapsLid(ctx) {
  const { m, info } = ctx;
  // new numbers or reprint
  $$('[data-capmode]', m).forEach((b) => b.addEventListener('click', () => {
    ctx.capMode = /** @type {'new'|'reprint'} */ (b.dataset.capmode);
    $$('[data-capmode]', m).forEach((x) => x.classList.toggle('on', x === b));
    $$('[data-capbox]', m).forEach((x) => { x.hidden = x.dataset.capbox !== ctx.capMode; });
  }));
  // hub hole: show the custom size field, update the preview along
  const holeSelEl = selectionField('select[name=hole]', m), holeOwn = inputEl('input[name=hole_mm]', m);
  /** Show/hide the custom size field and update the preview. */
  const holePrev = () => {
    $('#lid-holeown', m).hidden = holeSelEl.value !== 'custom';
    const h = holeSelEl.value === 'custom' ? parseNum(holeOwn.value) : Number(holeSelEl.value);
    if (qrIsCapHole(h)) /** @type {HTMLImageElement} */ ($('#lid-prev', m)).src = `/api/labels/preview.svg?kind=lid&no=${info.last + 1}&hole=${h}`;
  };
  holeSelEl.addEventListener('change', holePrev);
  holeOwn.addEventListener('change', holePrev);
  qrWireCapsReprint(m);
}
/**
 * ticked spools get a lid → count at least that high
 * @param {HTMLElement} m the window
 * @returns {void}
 */
function qrWireCapsCount(m) {
  $$('[data-qbox="lid"] input[type=checkbox]', m).forEach((c) => c.addEventListener('change', () => {
    const n = $$('[data-qbox="lid"] input[type=checkbox]:checked', m).length;
    const f = inputEl('input[name=count]', m);
    if (Number(f.value) < n) f.value = String(n);
  }));
}

/** The search over the spools; ticked ones stay in sight, so nobody prints a lid unseen. @param {HTMLElement} m the window @param {Spool[]} cand @returns {void} */
function qrWireCapsSearch(m, cand) {
  const field = $('#lid-q', m), byId = new Map(cand.map((s) => [String(s.id), s]));
  field?.addEventListener('input', () => {
    const rows = $$('[data-lid]', m);
    for (const row of rows) row.hidden = !spoolPickHit(byId.get(row.dataset.lid), /** @type {HTMLInputElement} */ (field).value) && !inputEl('input', row).checked;
    $('#lid-none', m).hidden = rows.some((row) => !row.hidden);
  });
  // Enter belongs to the search here, not to the window
  field?.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') ev.preventDefault(); });
}
/** A ticked spool needs a heat-resistant lid but normal ones are chosen: say so, the button switches. @param {HTMLElement} m the window @returns {void} */
function qrWireCapsHot(m) {
  const heat = inputEl('input[name=heat]', m);
  /** Show the warning while it applies. */
  const check = () => { $('#lid-hotwarn', m).hidden = heat.checked || !$$('[data-qbox="lid"] input[data-hot]:checked', m).length; };
  $$('[data-qbox="lid"] input[type=checkbox]', m).forEach((c) => c.addEventListener('change', check));
  $('#lid-hotfix', m).addEventListener('click', () => { heat.checked = true; check(); });
}

/* ---------- Print QR codes: handling of the bins tab ---------- */
/** Bins from the text field, upper-cased. @param {HTMLTextAreaElement} ta @returns {string[]} */
const qrCompartmentCodesOf = (ta) => qrCompartmentCodes(ta.value).map((c) => c.toUpperCase());
/** Fill the bins field from the app and tell those who watch it. @param {HTMLTextAreaElement} ta @param {string} text */
function qrSetCompartmentText(ta, text) {
  ta.value = text;
  ta.dispatchEvent(new Event('change'));
}
/**
 * Storage location options (indented by level), the automatic option first.
 * @param {string|null} cur selected storage location
 * @returns {string} HTML
 */
const qrCompartmentLocOptions = (cur) => `<option value="">automatisch</option>${locTree().map(({ l, depth }) => `<option value="${esc(l.name)}"${l.name === cur
  ? ' selected' : ''}>${'  '.repeat(depth)}${esc(l.name)}</option>`).join('')}`;
/**
 * Labels with storage location selection; already generated ones as a reprint button.
 * @param {AppCompartmentLabel[]} rows generated and new
 * @param {AppCompartmentLabel[]} list only already generated
 * @param {Set<string>} curSet bins in the text field
 * @returns {string} HTML
 */
function qrCompartmentPrintedHtml(rows, list, curSet) {
  if (!rows.length) return '<div class="small muted" data-css="margin-top:8px">Die App hat für diese Halterung noch keine Etiketten erzeugt.</div>';
  return `<div class="small muted" data-css="margin:10px 0 4px">Etiketten und ihr Lagerort. Scannen öffnet genau diesen Ort. ${list.length
    ? 'Etikett antippen = nachdrucken.' : ''}</div>
         <div class="map-list">${rows.map((p) => `<div class="map-row">
           ${p.fresh ? `<span class="chip on" title="neu">${esc(p.code)}</span>` : `<button type="button" class="chip${curSet.has(p.code) ? ' on' : ''}" data-pcode="${esc(
             p.code)}" title="erzeugt am ${fmtDate(p.printed_at)}">${esc(p.code)}</button>`}
           <span class="muted">→</span><select
        data-mapcode="${esc(p.code)}" aria-label="Lagerort des Etiketts">${qrCompartmentLocOptions(p.location)}</select></div>`).join('')}</div>`;
}
/**
 * already generated labels of the selected mount (tile = reprint) and new ones from the text field, each with storage location
 * @param {AppCapsCtx} ctx
 * @returns {void}
 */
function qrDrawCompartmentPrinted(ctx) {
  const { m, ta, newMap } = ctx;
  const list = ctx.printed[qrUi.mount] || [];
  const cur = qrCompartmentCodesOf(ta);
  const known = new Set(list.map((p) => p.code));
  // newMap remembers the label → storage location assignment for new labels that have not been generated yet
  const fresh = cur.filter((c) => !known.has(c)).map((c) => ({ code: c, location: newMap[c] ?? null, fresh: true }));
  $('#qr-printed', m).innerHTML = qrCompartmentPrintedHtml([...list, ...fresh], list, new Set(cur));
  /** @type {HTMLInputElement[]} */ ($$('[data-mapcode]', m)).forEach((s) => s.addEventListener('change', async () => {
    try {
      await api('PUT', 'labels/map', { code: s.dataset.mapcode, location: s.value });
      const p = list.find((x) => x.code === s.dataset.mapcode);
      if (p) p.location = s.value || null; else newMap[s.dataset.mapcode] = s.value || null;
      toast(s.value ? `${s.dataset.mapcode} → ${s.value}` : `${s.dataset.mapcode}: automatisch`);
    } catch (e) { fail(e); }
  }));
  $$('[data-pcode]', m).forEach((b) => b.addEventListener('click', () => {
    const codes = qrCompartmentCodesOf(ta);
    const i = codes.indexOf(b.dataset.pcode);
    if (i >= 0) codes.splice(i, 1); else codes.push(b.dataset.pcode);
    qrSetCompartmentText(ta, codes.join(', '));
    qrDrawCompartmentPrinted(ctx); qrDrawCompartmentPreview(ctx);
  }));
}
/**
 * Number generator per mount: shelf uses row-bin (1-01 …), otherwise prefix + number (P-1 …)
 * @param {boolean} isRegal filament shelf (row-bin)
 * @param {string} pre prefix of the mount
 * @returns {string} HTML
 */
function qrCompartmentGeneratorHtml(isRegal, pre) {
  if (isRegal) {
    return `<label class="field">Reihen von–bis<span class="hexrow">` +
      `<input type="number" id="g-r1" aria-label="Reihe von" value="1" min="1" inputmode="numeric"><span class="unit">–</span>` +
      `<input type="number" id="g-r2" aria-label="Reihe bis" value="1" min="1" inputmode="numeric"></span></label>
         <label class="field">Fach von–bis<span class="hexrow">` +
      `<input type="number" id="g-f1" aria-label="Fach von" value="1" min="1" inputmode="numeric"><span class="unit">–</span>` +
           `<input type="number" id="g-f2" aria-label="Fach bis" value="12" min="1" inputmode="numeric"></span></label>
         <div class="full"><button type="button" class="btn sm" id="g-go">Fächer eintragen (z. B. 1-01 … 1-12)</button></div>`;
  }
  return `<label class="field">Nummer von–bis<span class="hexrow">` +
      `<input type="number" id="g-f1" aria-label="Nummer von" value="1" min="1" inputmode="numeric"><span class="unit">–</span>` +
    `<input type="number" id="g-f2" aria-label="Nummer bis" value="6" min="1" inputmode="numeric"></span></label>
         <div class="field" data-css="justify-content:end"><button type="button" class="btn sm" id="g-go">${pre}1 … eintragen</button></div>`;
}
/**
 * Bins from the from–to fields of the generator.
 * @param {HTMLElement} m the window
 * @param {boolean} isRegal filament shelf (row-bin)
 * @param {string} pre prefix of the mount
 * @returns {string[]}
 */
function qrCompartmentGeneratedCodes(m, isRegal, pre) {
  const n = (id) => Math.max(1, Math.floor(Number(inputValue(id, m)) || 1));
  const out = [];
  if (!isRegal) {
    for (let f = n('#g-f1'); f <= n('#g-f2'); f++) out.push(`${pre}${f}`);
    return out;
  }
  for (let r = n('#g-r1'); r <= n('#g-r2'); r++) {
    for (let f = n('#g-f1'); f <= n('#g-f2'); f++) out.push(`${r}-${String(f).padStart(2, '0')}`);
  }
  return out;
}
/** Renders the number generator of the mount and wires up the add button. @param {AppCapsCtx} ctx @returns {void} */
function qrDrawCompartmentGenerator(ctx) {
  const { m, ta } = ctx;
  const isRegal = qrUi.mount === 'strut', pre = QR_MOUNT_INFO[qrUi.mount].prefix;
  $('#qr-gen', m).innerHTML = qrCompartmentGeneratorHtml(isRegal, pre);
  $('#g-go', m).addEventListener('click', () => {
    const codes = qrCompartmentGeneratedCodes(m, isRegal, pre);
    if (!codes.length) { toast('Nichts eingetragen: „von“ darf nicht größer sein als „bis“'); return; }
    qrSetCompartmentText(ta, codes.join(', '));
    qrDrawCompartmentPreview(ctx); qrDrawCompartmentPrinted(ctx);
  });
}
/**
 * Preview of the first code (custom clip: view of the selected face)
 * @param {AppCapsCtx} options needs m and ta
 * @returns {void}
 */
function qrDrawCompartmentPreview({ m, ta }) {
  const first = String(ta.value || '').split(/[\s,;]+/).map((c) => c.trim()).filter(Boolean)[0] || (qrUi.mount === 'strut' ? '1-01' : `${QR_MOUNT_INFO[qrUi.mount].prefix}1`);
  const n = String(ta.value || '').split(/[\s,;]+/).filter(Boolean).length;
  const more = n > 1 ? ` (und ${n - 1} weitere)` : '';
  const img = /** @type {HTMLImageElement} */ ($('#qr-fprev', m));
  if (qrUi.mount === 'own') {
    const c = qrCurClip();
    img.hidden = !c;
    if (c) img.src = `/api/labels/clips/${c.id}/face.svg?face=${c.face}&code=${encodeURIComponent(first)}`;
    $('#qr-fprevtxt', m).textContent = c ? `Vorschau: ${first.toUpperCase(
      )}${more}: Blick auf die gewählte Fläche (türkis), der gestrichelte Rahmen ist der Platz für den Code. Passt die Fachnummer nicht mehr, steht nur der Code drauf.` : '';
    return;
  }
  img.hidden = false;
  img.src = `/api/labels/preview.svg?kind=compartment&mount=${qrUi.mount}&codes=${encodeURIComponent(first)}${qrMountQuery()}`;
  $('#qr-fprevtxt', m).textContent = `Vorschau: ${first.toUpperCase()}${more}. Unter dem Code steht die Fachnummer.`;
}

/* ---------- Print QR codes: custom clip (upload, choose face) ---------- */
/**
 * Button of a flat face with usable size; ones that are too small are dimmed.
 * @param {AppClipFace} fc
 * @param {AppClip} c
 * @param {AppClipNeeds} nd
 * @returns {string} HTML
 */
function qrClipFaceChipHtml(fc, c, nd) {
  const side = fc.side + QR_CLIP_FACE_MARGIN_MM;
  const ok = side >= nd.qr, txt = side >= nd.withText;
  const title = ok ? (txt ? 'Code und Fachnummer passen' : 'nur der Code passt, ohne Fachnummer') : 'zu klein für den Code';
  return `<button type="button" class="chip${fc.id === c.face ? ' on' : ''}${ok ? '' : ' muted'}" data-face="${fc.id}" title="${title}">${varietyDecimalDe(side.toFixed(1))} mm · ${
    esc(
    fc.dir)}${ok ? (txt ? '' : ' · ohne Nr.') : ' · zu klein'}</button>`;
}
/**
 * Hint on the minimum size, selection, upload, choose face
 * @returns {string} HTML
 */
function qrClipOptionsHtml() {
  const nd = qrClipUi.needs, c = qrCurClip();
  if (!qrClipUi.list) return '<div class="full muted small">Lädt …</div>';
  return `<div class="full info-box small" data-css="display:block">${iconHtml('scaling')} <b>Der Clip braucht</b> eine <b>ebene, flache Fläche</b> von mindestens <b>${
    varietyDecimalDe(
    nd.qr)} × ${varietyDecimalDe(nd.qr)} mm</b> für den QR-Code, mit Fachnummer darunter <b>${varietyDecimalDe(nd.withText)} × ${varietyDecimalDe(
      nd.withText)} mm</b>` +
        `. Gewölbte Flächen gehen nicht. Die App setzt den Code 0,6 mm tief als Farbeinlage ein, dort braucht der Clip mindestens so viel Material. Datei in Millimetern, STL, ` +
          `3MF oder OBJ, höchstens 40 MB.<br><span class="muted">` +
            `Die Mindestgröße hängt von der Adresse in den QR-Codes ab${byRole(' (Einstellungen › Lager › QR-Codes und NFC)', ', die ein Admin einstellt')}. ` +
            `Eine kürzere Adresse braucht weniger Platz.</span></div>
      <label class="field">Clip<select id="qo-clip">${qrClipUi.list.length ? qrClipUi.list.map((x) => `<option value="${x.id}"${x.id === qrClipUi.sel ? ' selected' : ''}>${esc(
        x.name)} (${x.size.map((v) => Math.round(v)).join(' × ')} mm)</option>`).join('') : '<option value="">noch keiner</option>'}</select></label>
      <div class="field" data-css="justify-content:end"><button type="button" class="btn sm" id="qo-up">${iconHtml('upload')} Clip hochladen …</button>` +
        `<input type="file" id="qo-file" accept=".stl,.3mf,.obj" hidden></div>
      ${c ? `<div class="full"><div class="small muted" data-css="margin-bottom:4px">Fläche für den Code (größte zuerst):</div><div class="chips wrap">${c.faces.map((fc) =>
        qrClipFaceChipHtml(fc, c, nd)).join('')}</div></div>
      <div class="full row" data-css="gap:8px"><button type="button" class="btn sm" id="qo-cdel">${iconHtml('trash')} Diesen Clip löschen</button></div>` : ''}`;
}
/**
 * Upload the clip file; the server finds the flat faces
 * @param {File} file STL, 3MF or OBJ
 * @returns {Promise<void>}
 */
async function qrUploadClip(file) {
  const r = await fetch(`/api/labels/clips?name=${encodeURIComponent(file.name)}`, { method: 'POST', body: file });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Hochladen fehlgeschlagen');
  qrClipUi.list = [j, ...(qrClipUi.list || [])]; qrClipUi.sel = j.id;
  const best = j.faces[0];
  toast(best.side + QR_CLIP_FACE_MARGIN_MM >= qrClipUi.needs.qr ? `${j.name}: ${j.faces.length} ebene Fläche(n) gefunden` : `${j.name}: größte ebene Fläche nur ${varietyDecimalDe((
    best.side +
    QR_CLIP_FACE_MARGIN_MM).toFixed(1))} mm, zu klein für den Code`);
}
/**
 * Deleting needs two taps (the button asks for confirmation on the first)
 * @param {HTMLButtonElement} del the delete button
 * @returns {Promise<boolean>} true = delete attempted, redraw
 */
async function qrDeleteClipTwice(del) {
  const c = qrCurClip(); if (!c) return false;
  if (!del.dataset.sure) {
    del.dataset.sure = '1';
    del.textContent = `„${c.name}“ endgültig löschen? Noch einmal tippen`;
    return false;
  }
  try {
    await api('DELETE', `labels/clips/${c.id}`);
    qrClipUi.list = qrClipUi.list.filter((x) => x.id !== c.id); qrClipUi.sel = qrClipUi.list[0] ? qrClipUi.list[0].id : null;
    toast('Clip gelöscht. Schon gedruckte Schilder gelten weiter');
  } catch (e) { fail(e); }
  return true;
}
/** Wires up clip selection, upload, face choice and deletion. @param {AppCapsCtx} ctx @returns {void} */
function qrWireClipOptions(ctx) {
  const { m } = ctx;
  const redraw = () => { qrDrawMountOptions(ctx); qrDrawCompartmentPreview(ctx); };
  const sel = selectionField('#qo-clip', m), up = buttonEl('#qo-up', m), file = inputEl(
    '#qo-file', m);
  if (sel) sel.addEventListener('change', () => { qrClipUi.sel = sel.value || null; redraw(); });
  if (up) up.addEventListener('click', () => file.click());
  if (file) file.addEventListener('change', async () => {
    const fl = file.files[0]; if (!fl) return;
    if (fl.size > CLIP_MAX_BYTES) { toast('Datei zu groß (höchstens 40 MB)'); return; }
    // redraw in every case – until then the button stays locked
    await withBusy(up, () => qrUploadClip(fl).catch(fail).then(() => redraw()), 'Wird geprüft …', { staysBlocked: true });
  });
  $$('[data-face]', m).forEach((b) => b.addEventListener('click', lockedClick(async () => {
    const c = qrCurClip(); if (!c) return;
    try {
      const j = await api('PUT', `labels/clips/${c.id}`, { face: Number(b.dataset.face) });
      Object.assign(c, j);
    } catch (e) { fail(e); }
    redraw();
  })));
  const del = buttonEl('#qo-cdel', m);
  if (del) del.addEventListener('click', lockedClick(async () => { if (await qrDeleteClipTwice(del)) redraw(); }));
}
/** Loads the custom clips once; then redraw options and preview. @param {AppCapsCtx} ctx @returns {Promise<void>} */
async function qrLoadClips(ctx) {
  if (qrClipUi.list) return;
  try {
    const j = await api('GET', 'labels/clips');
    qrClipUi.list = j.clips; qrClipUi.needs = j.needs;
    if (!qrCurClip()) qrClipUi.sel = j.clips[0] ? j.clips[0].id : null;
  } catch (e) {
    fail(e);
    qrClipUi.list = [];
    qrClipUi.needs = QR_CLIP_NEEDS_FALLBACK;
  }
  if (qrUi.mount === 'own') { qrDrawMountOptions(ctx); qrDrawCompartmentPreview(ctx); }
}

/* ---------- Print QR codes: settings per mount ---------- */
/**
 * Shelf clamp: hint on position and overhang of the sign for the selected variant.
 * @returns {string} text
 */
function qrStrutHint() {
  if (qrUi.struts === '2') {
    return 'Die Klemme greift über die beiden Streben zweier nebeneinanderstehender Regale, das Schild sitzt mittig davor und steht auf beiden '
      + 'Seiten 2 mm über (mit NFC-Mulde 7 mm). Beide Rastnasen greifen in die Mutter-Aufnahmen der Streben.';
  }
  const compartment = qrUi.side === 'left' ? 'rechts' : 'links';
  if (qrUi.placement === 'centered') {
    return `Das Schild sitzt genau mittig vor der Strebe und steht auf beiden Seiten 6 mm über (mit NFC-Mulde 11 mm).`;
  }
  return `Die Innenkante des Schilds schließt mit der Klemmenwand an der Fachseite (${compartment}) ab: ins Fach ragen nur Wand und Spiel (1,5 mm); `
    + `${qrUi.side === 'left' ? 'links' : 'rechts'} steht das Schild 10,5 mm (mit NFC-Mulde 20,5 mm) über die Strebe hinaus.`;
}
/**
 * Shelf clamp: variant (1 or 2 struts), for one strut also the strut (right/left) and position (flush inside/centered).
 * @returns {string} HTML
 */
function qrStrutOptionsHtml() {
  /** Select field from [[value, text], …] with the chosen value. */
  const options = (list, sel) => list.map(([v, t]) => `<option value="${v}"${sel === v ? ' selected' : ''}>${t}</option>`).join('');
  const single = qrUi.struts !== '2'
    ? `<label class="field">Strebe des Fachs<select id="qo-side">${options(QR_STRUT_SIDES, qrUi.side)}</select></label>
         <label class="field">Lage des Schilds<select id="qo-placement">${options(QR_STRUT_PLACES, qrUi.placement)}</select></label>` : '';
  return `<label class="field full">Klemme<select id="qo-struts">${options(QR_STRUT_COUNTS, qrUi.struts)}</select></label>${single}
         <div class="full small muted">${qrStrutHint()} In der Vorschau sind die Streben orange gestrichelt angedeutet.</div>
         <div class="full notice small">${QR_TEST_PRINT_HINT}</div>
         <label class="check full"><input type="checkbox" name="clamptest"> Testdruck ohne QR-Code: diese Klemme in drei Größen (A eng = Standard, B mittel, ` +
           'C locker; 1, 2 oder 3 Punkte oben auf der Wand), schlichte Platte, einfarbig. Fächer sind dafür nicht nötig.</label>';
}
/**
 * Clamp clip: thickness/depth, flat: fastening, shelf: strut and position, custom clip: file and face
 * @returns {string} HTML, empty for mounts without options
 */
function qrMountOptionsHtml() {
  if (qrUi.mount === 'strut') return qrStrutOptionsHtml();
  if (qrUi.mount === 'rod') return qrRodOptionsHtml();
  if (qrUi.mount === 'clip') {
    return `<label class="field">Dicke der Kante (mm)<input type="text" inputmode="decimal" id="qo-thick" value="${esc(varietyDecimalDe(
      qrUi.thick))}" placeholder="0,8 bis 25"></label>
         <label class="field">Tiefe der Backen (mm)<input type="text" inputmode="decimal" id="qo-depth" value="${esc(varietyDecimalDe(qrUi.depth))}" placeholder="5 bis 30"></label>
         <div class="full small muted">` +
           `Die App rechnet etwas Spiel ein. Sitzt der Clip zu locker, 0,2 mm weniger eingeben; geht er schwer drauf, 0,2 mm mehr. Zum Ausprobieren erst einen einzelnen ` +
             `drucken.</div>`;
  }
  if (qrUi.mount === 'flat') {
    return `<label class="field">Befestigung<select id="qo-fix">${[['adhesive', 'Doppelseitiges Klebeband'], ['screw', 'Zwei Schraublöcher (bis 3 mm)'], ['magnet',
      'Magnete (Mulde hinten)']].map(([v, t]) => `<option value="${v}"${qrUi.fix === v ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
           <label class="field" id="qo-magbox"${qrUi.fix === 'magnet' ? '' : ' hidden'}>Magnetgröße<select id="qo-mag">${QR_MAGNET_SIZES.map(([v, t]) =>
             `<option value="${v}"${qrUi.magnet === v ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
           <div class="full small muted" id="qo-fixhint">${qrUi.fix === 'magnet'
             ? 'Neodym-Scheibenmagnete nach dem Druck in die Mulden kleben (Sekundenkleber). Das Schild wird dafür etwas dicker.' : qrUi.fix === 'screw'
               ? 'Unter dem Schild kommt ein Streifen mit zwei Löchern dazu.' : ''}</div>`;
  }
  return qrUi.mount === 'own' ? qrClipOptionsHtml() : '';
}
/** Hint for mounts with a test print (shelf clamp, rod clip): the test print is only for adjusting the fit */
const QR_TEST_PRINT_HINT = 'Tipp: Drucke erst den Testdruck ohne QR-Code. Er dient nur zum Anpassen (spart Material und Farbwechsel) und zeigt, ' +
  'welche Größe auf deinem Regal sitzt. Die Testteile brauchst du danach nicht mehr.';
/**
 * Rod clip: rod diameter and test print in three fits.
 * @returns {string} HTML
 */
function qrRodOptionsHtml() {
  const fit = [['A', 'A: eng (Standard)'], ['B', 'B: mittel'], ['C', 'C: locker']]
    .map(([v, t]) => `<option value="${v}"${qrUi.fitClass === v ? ' selected' : ''}>${t}</option>`);
  return `<label class="field">Durchmesser der Stange (mm)<input type="text" inputmode="decimal" id="qo-dm" value="${esc(varietyDecimalDe(qrUi.dm))}"
      placeholder="4 bis 40"></label>
    <label class="field">Passung<select id="qo-fit-class">${fit.join('')}</select></label>
    <div class="full notice small">${QR_TEST_PRINT_HINT} Wähle danach hier die Passung, die am besten sitzt. Die Schilder bekommen dieselbe Größe.</div>
    <label class="check full"><input type="checkbox" name="clamptest"> Testdruck ohne QR-Code: dieser Clip in drei Größen (A eng = Standard, B mittel, ` +
      'C locker; 1, 2 oder 3 Punkte hinten unten am Schild), schlichte Platte, einfarbig. Fächer sind dafür nicht nötig.</label>';
}
/** Shelf clamp: remember variant, strut and position (on the device), redraw hint and preview. @param {AppCapsCtx} ctx @returns {void} */
function qrWireStrutOptions(ctx) {
  for (const key of ['struts', 'side', 'placement']) {
    const sel = selectionField(`#qo-${key}`, ctx.m);
    if (sel) sel.addEventListener('change', () => {
      qrUi[key] = sel.value;
      store.set('qrUi', qrUi);
      qrDrawMountOptions(ctx);
      qrDrawCompartmentPreview(ctx);
    });
  }
}
/** Renders the options of the selected mount and wires up their fields. @param {AppCapsCtx} ctx @returns {void} */
function qrDrawMountOptions(ctx) {
  const { m } = ctx;
  const box = $('#qr-mopts', m);
  box.innerHTML = qrMountOptionsHtml();
  box.hidden = !box.innerHTML;
  if (qrUi.mount === 'own') qrWireClipOptions(ctx);
  /** Number field: on change remember the value in qrUi[k] and redraw the preview. */
  const num = (el, k) => el && el.addEventListener('change', () => {
    qrUi[k] = String(parseNum(el.value) || el.value).replace(',', '.');
    qrDrawCompartmentPreview(ctx);
  });
  num($('#qo-thick', m), 'thick'); num($('#qo-depth', m), 'depth'); num($('#qo-dm', m), 'dm');
  qrWireStrutOptions(ctx);
  const fx = selectionField('#qo-fix', m);
  if (fx) fx.addEventListener('change', () => {
    qrUi.fix = fx.value;
    qrDrawMountOptions(ctx);
    qrDrawCompartmentPreview(ctx);
  });
  const pa = selectionField('#qo-fit-class', m);
  if (pa) pa.addEventListener('change', () => { qrUi.fitClass = pa.value; store.set('qrUi', qrUi); });
  const mg = selectionField('#qo-mag', m);
  if (mg) mg.addEventListener('change', () => { qrUi.magnet = mg.value; qrDrawCompartmentPreview(ctx); });
}
/** Handling of the bins tab: mount, text field, generator and preview. @param {AppCapsCtx} ctx @returns {void} */
function qrWireCapsCompartment(ctx) {
  const { m, ta } = ctx;
  $$('[data-qm]', m).forEach((b) => b.addEventListener('click', () => {
    qrUi.mount = b.dataset.qm;
    $$('[data-qm]', m).forEach((x) => x.classList.toggle('on', x === b));
    $('#qr-mhint', m).innerHTML = qrMountHintHtml(qrUi.mount);
    qrSetCompartmentText(ta, '');
    qrDrawMountOptions(ctx);
    qrDrawCompartmentGenerator(ctx);
    qrDrawCompartmentPreview(ctx);
    qrDrawCompartmentPrinted(ctx);
    if (qrUi.mount === 'own') qrLoadClips(ctx);
  }));
  if (qrUi.mount === 'own' && !feat('custom_clip')) qrUi.mount = 'strut';
  qrDrawMountOptions(ctx);
  if (qrUi.mount === 'own') qrLoadClips(ctx);
  qrWireUnitNote(ctx);
  let timer = null;
  ta.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => { qrDrawCompartmentPreview(ctx); qrDrawCompartmentPrinted(ctx); }, QR_INPUT_DEBOUNCE_MS);
  });
  qrDrawCompartmentGenerator(ctx);
  qrDrawCompartmentPreview(ctx); qrDrawCompartmentPrinted(ctx);
}
/** Note below „Fächer gleich anlegen in“ while the compartments would be named after a multi-color unit. @param {AppCapsCtx} ctx */
function qrWireUnitNote({ m, ta }) {
  const stock = /** @type {HTMLSelectElement} */ ($('[name="stock"]', m));
  locationsUnitWire($('#qr-unit-note', m), () => qrCompartmentNames(stock.value, qrCompartmentCodes(ta.value)), stock, ta);
}
/**
 * Switching between the spool lids tab and the bins tab.
 * @param {HTMLElement} m the window
 * @returns {void}
 */
function qrWireCapsTabs(m) {
  $$('[data-qt]', m).forEach((b) => b.addEventListener('click', () => {
    qrUi.tab = b.dataset.qt;
    $$('[data-qt]', m).forEach((x) => x.classList.toggle('on', x === b));
    $$('[data-qbox]', m).forEach((x) => { x.hidden = x.dataset.qbox !== qrUi.tab; });
  }));
}
/** Print QR codes window: 3MF files for spool lids or bin labels (shelf, Panda Station, Kallax …). @returns {Promise<void>} */
async function qrPrintCaps() {
  const cand = state.spools.filter((s) => s.status !== 'empty' && !s.cap_no).sort((a, b) => sortAZ(stockSpoolTitle(a), stockSpoolTitle(b)));
  let info = { last: 0, used: 0, free: [], caps: [] };
  let printed = { strut: [], handle: [], flat: [], clip: [], rod: [] };
  try { [info, printed] = await Promise.all([api('GET', 'caps/info'), api('GET', 'labels/printed')]); } catch {
    /* without the number overview and generated labels – printing still works */ }
  /** @type {AppCapsCtx} */
  const ctx = { info, printed, cand, capMode: 'new', newMap: {} };
  formOpenModal({
    title: 'QR-Codes drucken',
    body: qrCapsModalBody(info, cand),
    submitLabel: '3MF herunterladen',
    onSubmit: (d) => qrSubmitCaps(d, ctx),
  });
  ctx.m = $('#modal');
  ctx.ta = textareaEl('textarea[name=codes]', ctx.m);
  qrWireCapsLid(ctx);
  qrWireCapsCount(ctx.m);
  qrWireCapsHot(ctx.m);
  qrWireCapsSearch(ctx.m, ctx.cand);
  qrWireCapsTabs(ctx.m);
  qrWireCapsCompartment(ctx);
}
