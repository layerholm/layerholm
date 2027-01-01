'use strict';
/* Layerholm – Building blocks of the settings page: collapsible groups (remembers which are open) and toggle switches.
   Needs basics.js (store) at load time.
   Prefix: grp */
/* ================= Settings groups ================= */
const grpSetOpen = legacyOpenKeys(store.get('setOpen', {}));
/** Words a short group explanation no longer says, by group: the settings search still finds them. @type {Record<string, () => string>} */
const GRP_WORDS = {
  display: () => 'Hell/Dunkel Glas-Stil Drucker-Grafik Emoji',
  others: () => 'Freunde und Bekannte, „Ich verkaufe“, passende Funktionen auf einmal',
  features: () => `Was die App zeigt: z. B. ${featSlim() ? 'Bibliothek, Wartung, Waage' : 'Kunden, Rechnungen, Bibliothek'}`,
  stock: () => 'NFC Strichcodes Filamentprofile aus dem Slicer eigene Felder',
  purchase: () => 'Wunschzettel Preisprüfung Ware einbuchen Bestellmails Bestellvorschlag',
  printer: () => `IP Zugangscode ${terms('Mehrfarb-Einheit')} mit Seriennummer und Kaufbeleg, automatisch buchen`,
  power: () => 'Schalter für Drucker (Shelly, Tasmota, FRITZ!DECT, Home Assistant)',
  'scale-kit': () => 'Bauanleitung Stückliste Druckteile zum Herunterladen',
  costs: () => 'Strompreis Verbrauchsmaterial Fehldruck-Aufschlag Druckerpreis',
  invoice: () => 'Steuernummer Kleinunternehmer Steuersätze E-Rechnung',
  notify: () => 'was gemeldet wird Mailserver',
  homeassistant: () => 'Fächer Wartung',
  spoolman: () => 'Moonraker lesen Rollen und melden Verbrauch',
  ki: () => 'Bestellmails Preise: eigene KI, Claude oder OpenAI',
  time: () => 'Tagesdatum richten sich danach',
  storage: () => 'was wie viel braucht',
  libset: () => 'Ablageort ändern, vorhandene Ordner verknüpfen oder übernehmen',
};
/** The dropped words of a group, unseen. @param {string} key @returns {string} HTML */
const grpWords = (key) =>
  (GRP_WORDS[key] ? `<span hidden>${GRP_WORDS[key]()}</span>` : '');
/**
 * Start/end of a group when the content is already finished HTML; need = features (if one is on → visible)
 * @param {string} key key of the group
 * @param {string} icon icon
 * @param {string} title title (HTML)
 * @param {string} sub subtitle (HTML)
 * @param {string} [need=''] feature keys, comma-separated
 * @returns {string} HTML
 */
function grpOpen(key, icon, title, sub, need = '') {
  const hidden = need && !need.split(',').some(feat);
  return `<details class="card set-grp" data-grp="${key}"${need ? ` data-need="${need}"` : ''}${grpSetOpen[key] ? ' open' : ''}${hidden ? ' hidden' : ''}>
    <summary><span class="si">${iconHtml(icon)}</span><span class="grow">${title}<div class="line2">${sub}</div>${grpWords(key)}</span><span class="chev">›</span></summary>
    <div class="grp-body">`;
}
const grpClose = '</div></details>';
/**
 * Features that use the AI: one of them switched on shows the AI settings. The Telegram bot answers free questions with it and has
 * no feature switch, so with Telegram the group always shows (empty list).
 * @param {{ channel?: string }} nf notification settings
 * @returns {string} comma-separated feature keys
 */
const grpAiNeeds = (nf) => (nf.channel === 'telegram' ? '' : 'order_mail,label_photo,purchase_receipts,shopping');
/** expanded subsections ("group:number" → open), remembered on this device @type {Object<string, boolean>} */
const grpSubOpen = legacyOpenKeys(store.get('setSubOpen', {}));
/** Opening one of these closes the others beside it, so the page stays short: groups, their subsections and the printer cards. */
const GRP_ONE = '.set-grp, .sub-fold, .prn-fold';
grpForgetPile();
/** Several groups stored as open are left over from before only one stayed open: start with all closed. @returns {void} */
function grpForgetPile() {
  if (Object.values(grpSetOpen).filter(Boolean).length < 2) return;
  [grpSetOpen, grpSubOpen].forEach((open) => Object.keys(open).forEach((key) => delete open[key]));
}
/** Is the settings search in use? It opens several groups at once, and nothing of that is remembered. @returns {boolean} */
const grpSearching = () => Boolean(/** @type {HTMLInputElement|null} */ ($('#set-search'))?.value.trim());
/**
 * Closes what stands beside a fold: the other groups, or the other subsections and cards of the same block. Typed input stays in the page.
 * @param {Element} fold group, subsection or printer card
 * @returns {void}
 */
function grpCloseBeside(fold) {
  const all = fold.matches('.set-grp') ? $$('.set-grp') : [...fold.parentElement.children];
  all.filter((d) => d.matches(GRP_ONE) && !d.contains(fold) && !fold.contains(d)).forEach((d) => { /** @type {HTMLDetailsElement} */ (d).open = false; });
}
/** A jump arrived: only the way to its target stays open. @param {Element} target @returns {void} */
function grpCloseAround(target) {
  for (let d = target.closest('details'); d; d = d.parentElement?.closest('details')) { // no parent: drawn anew meanwhile
    if (d.matches(GRP_ONE) && d.closest('.set-grp')) grpCloseBeside(d);
  }
}
/** The person taps a row to open it: close the others and keep that row where the finger is. @param {MouseEvent} e @returns {void} */
function grpTapped(e) {
  const hit = /** @type {Element} */ (e.target), row = hit.closest('summary'), fold = /** @type {HTMLDetailsElement|null} */ (row?.parentElement);
  if (!fold?.matches(GRP_ONE) || fold.open || !fold.closest('.set-grp') || hit.closest('a, button, input')) return;
  const top = row.getBoundingClientRect().top;
  grpCloseBeside(fold);
  e.preventDefault(); // open here, not after this handler: on two columns the opened group moves to a row of its own
  fold.open = true;
  scrollBy({ top: row.getBoundingClientRect().top - top, behavior: 'instant' });
}
/** Somebody works inside a group the search has opened: that one stays open when the page is drawn anew. @param {Event} e @returns {void} */
function grpKeepUsed(e) {
  const body = grpSearching() && /** @type {Element} */ (e.target).closest?.('.grp-body');
  const grp = body && /** @type {HTMLElement} */ (body.closest('.set-grp[data-grp]'));
  if (!grp) return;
  Object.keys(grpSetOpen).forEach((key) => delete grpSetOpen[key]);
  grpSetOpen[grp.dataset.grp] = true; store.set('setOpen', grpSetOpen);
  const sub = /** @type {HTMLElement|null} */ (/** @type {Element} */ (e.target).closest('.sub-fold[data-sub]'));
  if (sub) { grpSubOpen[sub.dataset.sub] = true; store.set('setSubOpen', grpSubOpen); }
}
/** Search: in a matching group, expand the subsections that hold the words. @param {Element} grp @param {string} q @returns {void} */
function grpOpenSubHits(grp, q) {
  /** @type {HTMLDetailsElement[]} */ ($$('.sub-fold', grp)).forEach((s) => { if (searchMatches(s.textContent, q)) s.open = true; });
}
/** Words that mean something else first than the group titles say: „Rolle“ is a filament roll, not the role of a user */
const GRP_MEANT = [{ words: /^rol(l(en?)?)?$/i, group: 'stock', hint: 'Suchst du eine Filamentrolle?',
  links: [['#stock', 'Zum Lager'], ['#stock?f=add-single', 'Neue Rolle anlegen']] }];
/** The entry for these search words, undefined = none. @param {string} q */
const grpMeant = (q) => GRP_MEANT.find((m) => m.words.test(q) && document.querySelector(`#view .set-grp[data-grp="${m.group}"]:not([data-need])`));
/** Nothing is shown first: nothing to take back. @returns {void} */
function grpMeantNone() {}
/** Takes the group back to where it stood and removes the line above it (set while one is shown first). @type {() => void} */
let grpMeantBack = grpMeantNone;
/** Shows the group that is meant first, with the way to the rolls above it. @param {string} q search text @returns {void} */
function grpShowMeant(q) {
  grpMeantBack();
  grpMeantBack = grpMeantNone;
  const meant = grpMeant(q);
  if (!meant) return;
  const grp = $(`#view .set-grp[data-grp="${meant.group}"]`), mark = document.createComment('grp'), line = document.createElement('p');
  line.className = 'card card-pad';
  line.id = 'set-meant';
  line.innerHTML = `${meant.hint} ${meant.links.map(([href, text]) => `<a href="${href}">${text}</a>`).join(' · ')}`;
  grp.before(mark);
  $('#view [data-set-head]').before(line, grp);
  /** Undo: the line goes, the group returns. @returns {void} */
  const back = () => { line.remove(); mark.replaceWith(grp); };
  grpMeantBack = back;
}
/** What was open before the search began @type {Map<HTMLDetailsElement, boolean>} */
const grpBeforeSearch = new Map();
/** Call on every input of the search: the first word notes what is open, an emptied field brings exactly that back. @param {string} q @returns {void} */
function grpSearchKeeps(q) {
  grpShowMeant(q);
  if (!q) { grpBeforeSearch.forEach((open, d) => { d.open = open; }); grpBeforeSearch.clear(); return; }
  if (grpBeforeSearch.size) return;
  /** @type {HTMLDetailsElement[]} */ ($$('.set-grp, .set-grp details')).forEach((d) => grpBeforeSearch.set(d, d.open));
}
document.addEventListener('click', grpTapped);
['click', 'focusin'].forEach((type) => document.addEventListener(type, grpKeepUsed));
/**
 * Does a subsection begin with this element? Either a card that starts with a section heading, or
 * a free-standing section heading.
 * @param {Element} el direct child of the group content
 * @returns {HTMLElement|null} the heading or null
 */
function grpSubTitle(el) {
  if (el.matches('.section-title, [data-sub]')) return /** @type {HTMLElement} */ (el);
  const first = el.matches('.card') ? el.firstElementChild : null;
  return first && first.matches('.section-title') ? /** @type {HTMLElement} */ (first) : null;
}
/** A button that sends the form: at the end of the group it saves all subsections and stays outside of them */
const GRP_SUB_SAVE = 'button:not([type="button"])';
/**
 * Does this element belong to the whole group and not to the subsection above it?
 * @param {Element} el direct child of the group content
 * @returns {boolean}
 */
const grpSubKeep = (el) => el.matches(GRP_SUB_SAVE) || !!el.querySelector(`:scope > ${GRP_SUB_SAVE}`);
/**
 * Container holding the subsections: the group content or – if it contains only one form or block –
 * this one (up to three levels deep).
 * @param {Element} body content of the group (.grp-body)
 * @returns {Element}
 */
function grpSubBox(body) {
  let box = body;
  for (let depth = 0; depth < 3 && box.children.length === 1 && grpSubSplit(box).length < 2; depth++) box = box.firstElementChild;
  return box;
}
/**
 * Splits the content of a group into subsections: [heading, elements]. What comes before the first heading stays open.
 * @param {Element} body content of the group (.grp-body)
 * @returns {Array<{ title: HTMLElement, nodes: Element[], bare: boolean }>} bare = free-standing heading
 */
function grpSubSplit(body) {
  /** @type {Array<{ title: HTMLElement, nodes: Element[], bare: boolean }>} */ const parts = [];
  for (const el of [...body.children]) {
    const title = grpSubTitle(el);
    const bare = title === el, last = parts[parts.length - 1];
    if (title) parts.push({ title, nodes: [el], bare });
    else if (last && last.bare && !grpSubKeep(el)) last.nodes.push(el); // belongs to the free-standing heading above
  }
  return parts;
}
/**
 * Row for expanding, made from a heading: title, a count (second span, e.g. "storage locations" + "11") as a small badge, arrow.
 * A heading may be plain text with a `<small>` hint ("Stil (nur dieses Gerät)"): the text is the title, the hint stays muted.
 * @param {Element} heading heading (.section-title with one or two spans, or text with an optional small hint)
 * @returns {string} HTML
 */
function grpSubHeadHtml(heading) {
  /** Trimmed text of a node. @param {{ textContent: string|null }} node @returns {string} */
  const text = (node) => (node.textContent || '').trim();
  const spans = [...heading.children].filter((c) => c.tagName === 'SPAN').map(text);
  const hint = [...heading.children].find((c) => c.tagName === 'SMALL');
  /** Text of the heading without the hint. @returns {string} */
  const own = () => [...heading.childNodes].filter((n) => n !== hint).map((n) => n.textContent || '').join('').trim();
  const name = spans.length ? spans[0] : own();
  const muted = hint ? ` <small class="muted">${esc(text(hint))}</small>` : '';
  const number = spans.length > 1 && spans[1] ? `<span class="sub-count">${esc(spans[1])}</span>` : '';
  return `<span>${esc(name)}${muted}</span>${number}<span class="chev">›</span>`;
}
/**
 * Turns the subsections of a group into collapsible sections (from two subsections on), state remembered.
 * @param {HTMLDetailsElement} grp settings group
 * @returns {void}
 */
function grpSubFold(grp) {
  const body = grp.querySelector(':scope > .grp-body');
  const parts = body ? grpSubSplit(grpSubBox(body)) : [];
  if (parts.length < 2) return;
  parts.forEach((part, i) => {
    const key = `${grp.dataset.grp}:${i}`, fold = document.createElement('details');
    fold.className = 'sub-fold'; fold.dataset.sub = key; fold.open = !!grpSubOpen[key];
    const sum = document.createElement('summary');
    sum.className = 'section-title'; sum.innerHTML = grpSubHeadHtml(part.title);
    if (part.title.dataset.jump) { sum.dataset.jump = part.title.dataset.jump; delete part.title.dataset.jump; } // the heading is hidden, a jump ends at the row
    part.nodes[0].before(fold); fold.append(sum, ...part.nodes);
    part.title.hidden = true; // the heading is now in the row for expanding
    fold.addEventListener('toggle', () => { if (!grpSearching()) { grpSubOpen[key] = fold.open; store.set('setSubOpen', grpSubOpen); } });
  });
}
/** Make all settings groups with several subsections collapsible (after the page is drawn). @returns {void} */
function grpSubFoldAll() {
  grpBeforeSearch.clear(); // the page is new: nothing of an earlier search applies to it
  grpUnreadable();
  /** @type {HTMLDetailsElement[]} */ ($$('.set-grp')).forEach(grpSubFold);
}
/** Where a setting without a field of its own name is changed */
const GRP_OF_SETTING = { vat_rates: 'invoice', mail_templates: 'invoice', sales_channels: 'invoice', quiet_hours: 'printer', material_help: 'others',
  storage_min_free_mb: 'storage', storage_warn_free_mb: 'storage', storage_archive_max_mb: 'storage', multicolor_name: 'printer' };
/** One unreadable setting in the note at the top: a link to its place where the page knows it. @param {string} key @param {string} label @returns {string} HTML */
function grpUnreadableName(key, label) {
  const field = document.querySelector(`#view [name="${key}"]`);
  const group = field?.closest('.set-grp')?.getAttribute('data-grp') || GRP_OF_SETTING[key];
  return group ? jumpLinkHtml(label, group, field ? key : '') : esc(label);
}
/** The stored values that cannot be read: named at the top of the page, and at each field that has not said it itself. @returns {void} */
function grpUnreadable() {
  const keys = state.settings?.unreadable_settings || [], labels = state.settings?.unreadable_labels || [];
  if (!keys.length) return;
  keys.forEach((key) => {
    const field = document.querySelector(`#view [name="${key}"]`), label = field?.closest('label');
    if (label && !label.querySelector('.warn-txt')) label.insertAdjacentHTML('beforeend', settingsUnreadableHtml(key));
  });
  $('#set-search')?.closest('.help-search')?.insertAdjacentHTML('afterend', `<div class="notice warn stack" id="set-unreadable" data-css="cursor:default">
    <div><b>Nicht lesbar gespeichert:</b>
    ${keys.map((key, i) => grpUnreadableName(key, labels[i] || key)).join(', ')}. Dafür gilt die Vorgabe. Trag den Wert neu ein und speichere.</div></div>`);
}
/** Remembers which settings groups are expanded. @returns {void} */
function grpWire() {
  /** @type {HTMLDetailsElement[]} */ ($$('.set-grp')).forEach((d) => d.addEventListener('toggle', () => {
    if (!grpSearching()) { grpSetOpen[d.dataset.grp] = d.open; store.set('setOpen', grpSetOpen); }
  }));
}
/**
 * Toggle switch as a checkbox.
 * @param {string} name field name
 * @param {boolean} on switched on
 * @param {string} [attrs=''] more attributes
 * @returns {string} HTML
 */
const grpSwitchHtml = (name, on, attrs = '') => `<span class="switch"><input type="checkbox" name="${name}"${on ? ' checked' : ''} ${attrs}><i></i></span>`;

/** The downloaded database is readable by anyone, encrypted backups or not: ask before the download starts. @param {Event} e @returns {void} */
function grpAskPlainDownload(e) {
  if (!confirm('Diese Datei ist NICHT verschlüsselt. Sie enthält Konten und Zugangsdaten. Bewahre sie sicher auf. Herunterladen?')) e.preventDefault();
}
