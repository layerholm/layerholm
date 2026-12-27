'use strict';
/* Layerholm – trash, "More" page (tile menu, PDFs, read NFC), hints at start and the login of all
   pages of the page files in ROUTES.
   Provides: renderTrash, renderMore, renderPdfs, renderNfc, moreMenuGroups, MORE_MENU, MORE_GROUPS, MORE_PDFS,
   moreShowStartupAlerts.
   Depends on: router.js (ROUTES, SUBNAV …), profile.js (renderProfile), pages.js and – already at load time, for ROUTES –
   on the render… functions of all other page files: must therefore load as the LAST of the page files.
   Classic script: all top-level names are global (other scripts use them) – do not rename. */
// Prefix: more – global names in this file start with more… or MORE_… (tools/global-names.mjs checks this)

/* ================= Trash ================= */
/** Trash: restore deleted entries; the admin also deletes single ones or all permanently. @returns {Promise<void>} */
async function renderTrash() {
  routerSetTitle('Papierkorb');
  const list = await api('GET', 'trash'), admin = isAdmin();
  routerSetTopinfo(list.length ? `${list.length}` : '');
  view.innerHTML = `
    <p class="muted small" data-css="margin:0 2px 10px">Gelöschte Einträge bleiben 30 Tage hier und lassen sich mit allen Angaben zurückholen.</p>
    ${list.length ? `<div class="card">${list.map((t) => moreTrashItem(t, admin)).join('')}</div>${admin
      ? '<button type="button" class="btn block danger" id="t-empty" data-css="margin-top:12px">Papierkorb leeren</button>' : ''}`
    : '<div class="empty">Der Papierkorb ist leer.</div>'}`;
  moreTrashRestore();
  moreTrashDelete(list.length);
}
/** One entry of the trash. @param {TrashEntry} t @param {boolean} admin with "Endgültig löschen" @returns {string} */
function moreTrashItem(t, admin) {
  return `
      <div class="item"><span class="grow"><b>${esc(t.label || '–')}</b><div class="line2"><span class="tbadge">${esc(t.kind_label)}</span> gelöscht ${moreTrashAgo(
    t.created_at)}${moreTrashExtra(t)}</div></span>
        <button type="button" class="btn sm primary" data-trest="${t.id}">Zurückholen</button>
        ${admin ? `<button type="button" class="icon-btn" data-tdel="${t.id}" aria-label="Endgültig löschen" title="Endgültig löschen">${ICON.trash}</button>` : ''}</div>`;
}
/** "Zurückholen" on the entries of the trash. @returns {void} */
function moreTrashRestore() {
  $$('[data-trest]', view).forEach((b) => b.addEventListener('click', lockedClick(async () => {
    try {
      const back = await api('POST', `trash/${b.dataset.trest}/restore`);
      toast(restoredText('Zurückgeholt', back)); await loadSuggest(); purchaseUpdateShopBadge(); renderTrash();
    } catch (e) { fail(e); }
  })));
}
/** "Endgültig löschen" and "Papierkorb leeren" (only there for the admin). @param {number} count entries in the trash @returns {void} */
function moreTrashDelete(count) {
  $$('[data-tdel]', view).forEach((b) => b.addEventListener('click', lockedClick(async () => {
    if (!confirm('Endgültig löschen? Das lässt sich nicht rückgängig machen.')) return;
    try { await api('DELETE', `trash/${b.dataset.tdel}`); renderTrash(); } catch (e) { fail(e); }
  })));
  if ($('#t-empty')) $('#t-empty').addEventListener('click', lockedClick(async () => {
    if (!confirm(`${plural(count, '1 Eintrag', `Alle ${count} Einträge`)} endgültig löschen? Das lässt sich nicht rückgängig machen.`)) return;
    try { await api('DELETE', 'trash/all'); renderTrash(); } catch (e) { fail(e); }
  }));
}
/**
 * When deleted: "today 14:05", "yesterday" or "n days ago".
 * @param {string} iso ISO time
 * @returns {string}
 */
function moreTrashAgo(iso) {
  const days = Math.round((Date.parse(today()) - Date.parse(localIsoDate(new Date(iso)))) / MS_PER_DAY); // calendar days
  if (days <= 0) return `heute ${pagesTimeHhmm(iso)}`;
  return days === 1 ? 'gestern' : `vor ${days} Tagen`;
}
/**
 * what was deleted together with the entry (goods receipt: spools, hotends, accessories; print: filaments)
 * @param {TrashEntry} t
 * @returns {string} text with a leading " · " or empty
 */
function moreTrashExtra(t) {
  const c = t.counts || {};
  const parts = [];
  if (t.kind === 'purchase') {
    if (c.spools) parts.push(`${c.spools} ${plural(c.spools, 'Rolle', 'Rollen')}`);
    if (c.hotends) parts.push(`${c.hotends} ${plural(c.hotends, 'Hotend', 'Hotends')}`);
    if (c.expenses) parts.push(`${c.expenses} Zubehör`);
  }
  if (t.kind === 'print' && c.print_items) parts.push(`${c.print_items} Filament${c.print_items === 1 ? '' : 'e'}`);
  if (t.credited) parts.push('Zurückholen bucht wieder ab');
  return parts.length ? ` · ${parts.join(' · ')}` : '';
}

/* ================= More ================= */
// Tiles on "More": [link, icon, title, subtitle, routes] – a tile stands for a group of pages
// (tabs at the top, see SUBNAV in router.js). Visible if at least one route is on; the link goes to the first.
/** Tiles that name several features: with one of them off, only the words of the rest stay. [feature keys, word for the title, words for the text] */
/** @type {Record<string, [string, string, string][]>} */
const MORE_PARTS = {
  '#colors': [['', '', 'Farbpalette'], ['labels', '', 'Farbmuster'], ['calibration', '', 'Kalibrierwerte'], ['', '', 'Filamentprofile']],
  '#stocktaking': [['stocktake', 'Inventur', 'Lagerort durchzählen'], ['humidity', 'Luftfeuchte', 'Hygrometer']],
  '#stock-tools': [['leftovers', '', 'Reste'], ['color_search', '', 'Farbe suchen'], ['sort_compare', '', 'Vergleichen'], ['tidy_hints', '', 'Aufräumen'],
    ['price_history', '', 'Preise'], ['lent', '', 'Verliehen'], ['material_guide', '', 'Material']],
  '#projects': [['projects', 'Projekte', ''], ['calculator', 'Kostenrechner', '']],
  '#board': [['board', 'Tafel', 'Tafel von der Anfrage bis zur Abholung'], ['calendar', 'Kalender', 'Liefertermine im Kalender']],
  '#maintenance': [['maintenance', 'Wartung', 'Intervalle, Protokoll'], ['repairs', 'Reparaturen', 'defekte Geräte und Ersatzteile']],
  '#invoices': [['invoicing', 'Rechnungen', 'Rechnungsbuch: offen, bezahlt, überfällig, Zahlungen, Storno, Gutschrift, XRechnung'],
    ['dunning', 'Mahnungen', 'Mahnungen']],
  '#analysis': [['evaluation', '', 'Übersicht'], ['', '', 'Druckstatistik'], ['costs', '', 'Kosten'], ['power_meter', '', 'Strom'],
    ['year_review month_review', '', 'Rückblicke'], ['badges', '', 'Abzeichen']],
};
/** @type {[string, MenuTile[]][]} */
const MORE_MENU = [
  ['Lager & Sorten', [
    ['#colors', '🎨', 'Sorten & Farben', 'Farbpalette, Farbmuster, Kalibrierwerte, Filamentprofile', ['colors', 'calibration', 'profile']],
    ['#labels', '🏷', 'Etiketten & QR-Deckel', 'Etiketten drucken, QR-Deckel und Fachschilder (3MF)', ['labels']],
    ['#stocktaking', '☑', 'Inventur & Luftfeuchte', 'Lagerort durchzählen, Hygrometer', ['stocktaking', 'humidity']],
    ['#scale-kit', '⚖', 'Waage selbst bauen', 'Bauanleitung, Stückliste, Druckteile und Firmware zum Herunterladen', ['scale-kit']],
    ['#stock-tools', '🧰', 'Lager-Werkzeuge', 'Reste, Farbe suchen, Vergleichen, Aufräumen, Preise, Verliehen, Material', ['stock-tools']],
  ]],
  ['Drucken', [
    ['#wishes', '🙋', 'Druckwünsche', 'Wünsche von Familie und Freunden; Gäste lädst du auf der Seite Gäste ein', ['wishes']],
    ['#guests', '🚪', 'Gäste', 'Gäste einladen, Fristen und Löschungen, Materialberatung', ['guests']],
    ['#projects', '📁', 'Projekte & Kostenrechner', 'Kosten und Verkaufspreis eines Drucks', ['projects', 'calculator']],
    ['#scaling', '📐', 'Maßstab', 'Prozent für den Slicer aus Ist- und Soll-Maß oder Maßstab 1:x', ['scaling']],
    ['#board', '📋', 'Tafel & Kalender', 'Tafel von der Anfrage bis zur Abholung, Liefertermine im Kalender', ['board', 'calendar']],
    ['#maintenance', '🔧', 'Wartung & Reparaturen', 'Intervalle, Protokoll, defekte Geräte und Ersatzteile', ['maintenance', 'repairs']],
    ['#glance', '👀', 'Auf einen Blick', 'Rollen fast leer, letzter Druck, Wartung, offene Wünsche', ['glance']],
    ['#overhead', '💶', 'Unkostenbeiträge', 'Notizen, Jahressumme nur für dich', ['overhead']],
  ]],
  // money and customers in one place (tabs at the top: "Rechnungen" · "Mahnungen" · "Kunden")
  ['Buchhaltung', [
    ['#invoices', '🧾', 'Rechnungen & Mahnungen', 'Rechnungsbuch: offen, bezahlt, überfällig, Zahlungen, Storno, Gutschrift, XRechnung, Mahnungen',
      ['invoices', 'dunnings']],
    ['#customers', '👥', 'Kunden', 'Kundenkarte mit Anschrift, Projekte und Umsatz je Kunde', ['customers']],
    ['#calculation', '🧮', 'Kalkulation / Angebot', 'Stückpreis und Angebotstext: erst Projekt wählen, dann kalkulieren', ['calculation']],
  ]],
  ['Auswertung', [
    ['#analysis', '📊', 'Auswertung', 'Übersicht, Druckstatistik, Kosten, Strom, Rückblicke, Abzeichen',
      ['analysis', 'print-statistics', 'costs', 'power', 'year-review', 'monthreview', 'badges']],
  ]],
  ['App', [
    ['#settings', '⚙', 'Einstellungen', byRole('Darstellung, Funktionen, Drucker, Lager, Backup', 'Darstellung und dein Konto'), ['settings']],
    ['#status', '🩺', 'Status', 'Dienste, Speicher, Virenscanner', ['status']],
    ['#trash', '🗑', 'Papierkorb', 'Gelöschtes zurückholen', ['trash']],
    ['#tablet', '🖥', 'Werkstatt-Tablet', 'Große Ansicht für die Wand: Drucker, Fächer, nächste Drucke', ['tablet']],
    ['#wall', '📺', 'Wandanzeige', 'Alle Drucker groß und nur lesend: Stand, Restzeit, Kamerabild', ['wall']],
    ['#switchover', '🧭', 'Umsteigen', 'Von Spoolman, Excel, Bambu Handy oder Zettel, Schritt für Schritt', ['switchover']],
    ['#help', '❓', 'Hilfe & FAQ', 'Suchen, häufige Fragen, Anleitung', ['help']],
    ['#report', '🐞', 'Problem melden', 'Fehler, Ärger mit dem Drucker oder ein Wunsch', ['report']],
    ['#pdfs', '📘', 'Handbuch & PDFs', 'Schnellstart, Handbuch, Installation, Vorstellung zum Lesen, Drucken und Weitergeben', ['help']],
  ]],
];
// the four booklets as PDF (live in public/, shipped with every update; built with tools/build-booklets.mjs)
const MORE_PDFS = [
  ['schnellstart.pdf', '🚀', 'Schnellstart', 'Vier Seiten: installieren, Drucker, erste Rolle, erster Druck'],
  ['handbuch.pdf', '📘', 'Handbuch', 'So benutzt du die App: jede Seite mit Bildern, vom Lager bis zu den Druckwünschen'],
  ['einrichtung.pdf', '🛠', 'Installation und Einrichtung', 'Systemanforderungen, Installation auf allen Systemen, Drucker, Zugriff von unterwegs, Gäste, Sicherung'],
  ['vorstellung.pdf', '✨', 'Layerholm vorgestellt', 'Kurz und mit Bildern, zum Weitergeben an Freunde oder den Verein'],
];
/** "Manual & PDFs" page: the shipped PDFs to open. @returns {void} */
function renderPdfs() {
  routerSetTitle('Handbuch & PDFs'); routerSetTopinfo('');
  view.innerHTML = `<p class="muted small" data-css="margin:0 2px 10px">Öffnet im Browser bzw. im PDF-Betrachter des Handys. Dort speichern, drucken oder teilen.
    Die PDFs gehören zur installierten Version.</p>
    <div class="card">${MORE_PDFS.map(([f, i, t, s]) =>
      `<a class="item" href="${f}" target="_blank" rel="noopener"><span data-css="font-size:1.6rem">${i}</span><span class="grow"><b>${t}</b>` +
        `<div class="line2">${s}</div></span><span class="chev-r" aria-hidden="true">›</span></a>`).join('')}</div>`;
}
// All pages individually: [link, icon, title, subtitle, feature] – for the search in the help
/** @type {Array<[string, Array<[string, string, string, string, string]>]>} [group, tiles] */
const MORE_GROUPS = [
    ['Lager', [
      ['#goods-receipt', '📦', 'Wareneingang', 'Bestellung buchen', 'goods_receipt'],
      ['#order-mail', '📧', 'Bestellmail', 'Mail einlesen und vorausfüllen', 'order_mail'],
      ['#inflow', '🚚', 'Im Zulauf', 'Bestellt, noch nicht geliefert', ''],
      ['#stocktaking', '☑', 'Inventur', 'Lagerort durchzählen und abgleichen', 'stocktake'],
      ['#colors', '🎨', 'Farbpalette', 'Alle vorrätigen Farben · Farbe umbenennen', ''],
      ['#nfc', '📶', 'NFC lesen', 'Aufkleber oder Chip antippen', 'nfc'],
      ['#nozzles', '🔩', 'Hotends & Düsen', 'Bestand und Nutzung', 'hotends'],
      ['#plates', '▭', 'Druckplatten', 'Bestand und Nutzung', 'plates'],
      ['#empty-spools', '🧺', 'Leerspulen', 'Mehrweg-Spulen für Refills zählen', 'empty_spools'],
      ['#small-parts', '🔩', 'Kleinteile', 'Muttern, Magnete, Schrauben: Bestand und Mindestmenge', 'small_parts'],
      ['#accessories', '🧰', 'Zubehör-Lager', 'Zubehör, Ersatzteile, Werkzeug: Bestand, Packungen, in Benutzung', 'accessories'],
      ['#calibration', '🎯', 'Kalibrierwerte', 'K-Wert, Flow, Temperaturen je Sorte', 'calibration'],
      ['#humidity', '💧', 'Luftfeuchte', 'Hygrometer im Lager (Home Assistant)', 'humidity'],
      ['#labels', '🏷', 'Etiketten & Farbmuster', 'Etikettendrucker, A4-Bogen, Musterplättchen', 'labels'],
      ['#scale-kit', '⚖', 'Waage selbst bauen', 'Bauanleitung, Stückliste, Druckteile, Lötplan und Firmware zum Herunterladen', ''],
      ['#stock-tools?t=leftovers', '♻', 'Resteverwertung', 'Fast leere Rollen aufbrauchen', 'leftovers'],
      ['#stock-tools?t=color', '🎨', 'Rolle per Farbe suchen', 'Farbe wählen → ähnlichste Rollen', 'color_search'],
      ['#stock-tools?t=compare', '⚖', 'Sorten vergleichen', 'Preis, Verbrauch, Fehldrucke nebeneinander', 'sort_compare'],
      ['#stock-tools?t=tidy', '🧹', 'Aufräumen', 'Doppelte Farbnamen, alte Steckbriefe, leere Lagerorte', 'tidy_hints'],
      ['#stock-tools?t=prices', '📈', 'Preisentwicklung', 'Bezahlte Preise je kg über die Zeit', 'price_history'],
      ['#stock-tools?t=lent', '🤝', 'Verliehene Rollen', 'An wen, seit wann, zurück bis', 'lent'],
      ['#stock-tools?t=guide', '📖', 'Material-Ratgeber', 'PLA, PETG, ABS, ASA, TPU … wofür, wie heiß, trocknen', 'material_guide'],
    ]],
    ['Drucken', [
      ['#glance', '👀', 'Auf einen Blick', 'Rollen fast leer, letzter Druck, Wartung, offene Wünsche', 'overview'],
      ['#projects', '📁', 'Projekte', 'Kosten und Verkaufspreis', 'projects'],
      ['#calculator', '🧮', 'Kostenrechner', 'Was kostet ein Druck?', 'calculator'],
      ['#scaling', '📐', 'Maßstab', 'Prozent für den Slicer aus Ist- und Soll-Maß oder Maßstab 1:x', 'scaling_tool'],
      ['#board', '📋', 'Tafel', 'Anfrage → Angebot → In Druck → Fertig → Abgeholt', 'board'],
      ['#calendar', '📅', 'Kalender', 'Liefertermine je Tag, Woche, Monat; Hinweis bei zu viel an einem Tag', 'calendar'],
      ['#profile', '🎛', 'Filamentprofile', 'Deine Bambu-Änderungen und Vergleich', ''],
      ['#maintenance', '🔧', 'Wartung', 'Intervalle und Protokoll je Drucker', 'maintenance'],
      ['#repairs', '🛠', 'Reparaturen', 'Defekte Drucker/Mehrfarb-Einheiten, Ersatzteile, Kosten, Verlauf je Gerät', 'repairs'],
      ['#library', '🧊', 'Modell-Bibliothek', 'Eigene STL- und 3MF-Dateien mit Vorschau', 'library'],
      ['#archive', '🗂', 'Druckarchiv', 'Alle gedruckten Modelle, nachdrucken', 'archive'],
      ['#printer?t=queue', '📋', 'Warteschlange', 'Geplante Drucke: welcher Drucker passt, wann fertig', 'queue'],
      ['#wishes', '🙋', 'Druckwünsche', 'Wünsche von Familie, Verein, Gästen', 'wishes'],
      ['#guests', '🚪', 'Gäste', 'Gäste einladen, Fristen und Löschungen, Materialberatung', ''],
    ]],
    ['Buchhaltung', [
      ['#invoices', '🧾', 'Rechnungen', 'Rechnungsbuch: offen, bezahlt, überfällig, Zahlungen, Storno', 'invoicing'],
      ['#dunnings', '🧾', 'Mahnungen', 'Überfällige Rechnungen erinnern und mahnen', 'dunning'],
      ['#customers', '👥', 'Kunden', 'Kundenkarte, Anschrift, Umsatz je Kunde', 'customers'],
      ['#calculation', '🧮', 'Kalkulation / Angebot', 'Stückpreis im Projekt berechnen, Angebotstext', 'quotation'],
      ['#overhead', '💶', 'Unkostenbeiträge', 'Erhaltene Beiträge als Notiz, Jahressumme nur für dich', 'expense_share'],
    ]],
    ['Auswertung', [
      ['#year-review', '🎉', 'Jahresrückblick', 'Dein Druckjahr in Zahlen', 'year_review'],
      ['#monthreview', '🗓', 'Monatsrückblick', 'Dein Druckmonat als Karten zum Speichern', 'month_review'],
      ['#badges', '🏅', 'Abzeichen', 'Meilensteine deiner Werkstatt', 'badges'],
      ['#costs', '💶', 'Kosten', 'Ausgaben, Zubehör, Garantie', 'costs'],
      ['#analysis', '📊', 'Übersicht', 'Ausgaben, Verbrauch, Reichweite', 'evaluation'],
      ['#print-statistics', '🖼', 'Druckstatistik', 'Zeitraum wählbar (je Drucker), Galerie, Modelle, Drucker im Vergleich, je Person', ''],
      ['#power', '⚡', 'Strom', 'Verlauf und Kosten von Drucker und Mehrfarb-Einheit', 'power_meter'],
    ]],
    ['App', [
      ['#settings', '⚙', 'Einstellungen', byRole('Darstellung, Funktionen, Drucker, Lager, Backup', 'Darstellung und dein Konto'), ''],
      ['#status', '🩺', 'Status', 'Dienste und Speicher je Laufwerk', ''],
      ['#trash', '🗑', 'Papierkorb', 'Gelöschtes zurückholen', ''],
      ['#tablet', '🖥', 'Werkstatt-Tablet', 'Große Ansicht für die Wand: Drucker, Fächer, nächste Drucke', 'tablet'],
      ['#wall', '📺', 'Wandanzeige', 'Alle Drucker groß und nur lesend: Stand, Restzeit, Kamerabild', 'wall_display'],
      ['#switchover', '🧭', 'Umsteigen', 'Von Spoolman, Excel, Bambu Handy oder Zettel, Schritt für Schritt', 'migration_helper'],
      ['#help', '❓', 'Hilfe & FAQ', 'Suchen, häufige Fragen, Anleitung', ''],
      ['#report', '🐞', 'Problem melden', 'Fehler, Ärger mit dem Drucker oder ein Wunsch', 'report_issue'],
      ['#pdfs', '📘', 'Handbuch & PDFs', 'Schnellstart, Handbuch, Installation, Vorstellung als PDF zum Herunterladen und Drucken', ''],
    ]],
];
/** Page „Mehr“: search, tile groups and sign-out. @returns {Promise<void>} */
async function renderMore() {
  routerSetTitle('Mehr');
  routerSetTopinfo('');
  view.innerHTML = `<form class="help-search card card-pad" id="more-q"><label class="help-q"><span aria-hidden="true">🔎</span>` +
    `<input type="search" name="q" aria-label="Funktion, Frage oder Anleitung suchen" placeholder="Suchen: Funktion, Frage, Anleitung …"
      autocomplete="off" enterkeyhint="search"></label></form>`
    + moreMenuGroups().map(([group, tiles]) => moreGroupHtml(group, tiles)).join('')
    // sign-out clearly visible at the end (before only under Settings › Account)
    + (me ? `<div class="menu-group-title">Konto</div><div class="card card-pad" data-css="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <span class="grow">Angemeldet als <b>${esc(me.name)}</b> <span class="pill">${esc(me.role_label || '')}</span></span>
        <button type="button" class="btn" id="more-logout">⎋ Abmelden</button></div>` : '');
  $('#more-logout', view)?.addEventListener('click', lockedClick(() => authLogout()));
  toolbarTileNumbers();
  $('#more-q', view).addEventListener('submit', (e) => {
    e.preventDefault();
    const q = /** @type {HTMLFormElement} */ (e.target).q.value.trim();
    location.hash = q ? `#help?q=${encodeURIComponent(q)}` : '#help';
  });
}
/**
 * Tile with the current name: the label tile mentions NFC when the feature is on (menu and sidebar).
 * @param {MenuTile} tile
 * @returns {MenuTile}
 */
function moreTileText(tile) {
  const [href, symbol, heading, text, routes] = tile;
  if (href === '#labels') return [href, symbol, ...moreLabelsText(heading, text), routes];
  const parts = MORE_PARTS[href];
  const on = parts?.filter(([keys]) => !keys || keys.split(' ').some((k) => feat(k) && !routeOff(k))); // a key may be a page this role does not get
  if (!parts || !on || on.length === parts.length) return [href, symbol, terms(heading), terms(text), routes]; // name of the multicolor unit (AMS/CFS)
  const titles = on.map((p) => p[1]).filter(Boolean), texts = on.map((p) => p[2]).filter(Boolean);
  return [href, symbol, terms(titles.join(' & ') || heading), terms(texts.join(', ') || text), on.length ? routes : []];
}
/** Title and text of the label tile: QR lids and NFC only where they are on. @param {string} heading @param {string} text @returns {[string, string]} */
function moreLabelsText(heading, text) {
  if (feat('nfc')) return [labelsPagesTitle(), feat('qr') ? 'Etiketten drucken, QR-Deckel und Fachschilder (3MF), NFC-Aufkleber beschreiben'
    : 'Etiketten drucken, NFC-Aufkleber beschreiben'];
  return feat('qr') ? [terms(heading), terms(text)] : ['Etiketten', 'Etiketten drucken'];
}
/**
 * Tile visible if at least one of its routes is on; link to the first enabled one
 * @param {string} group group name
 * @param {MenuTile[]} tiles
 * @returns {string} HTML (empty if no tile is visible)
 */
function moreGroupHtml(group, tiles) {
  const visible = tiles.map(([href, icon, title, sub, routes]) => {
    const firstOn = routes.find((x) => !routeOff(x));
    if (!firstOn) return null;
    return [routes[0] === firstOn ? href : `#${firstOn}`, icon, title, sub, firstOn];
  }).filter(Boolean);
  if (!visible.length) return '';
  // red number per tile as on the tab (tabbar.js toolbarTileNumbers) – otherwise "More" shows a number that cannot be found in the menu
  return `<div class="menu-group-title">${group}</div><div class="menu-grid">${visible.map(([h, i, t, s, route]) =>
    `<a class="card menu-tile" href="${h}"><span class="mt-i">${i}</span><b>${t}</b><span class="muted small">${s}</span>` +
    `<i class="badge mt-badge" data-tab-count="${esc(route)}" hidden></i></a>`).join('')}</div>`;
}
/** Additional tiles under "Print" as long as "I sell" is not chosen (with "I sell" the costing sits under accounting) @type {MenuTile[]} */
const MORE_SLIM_PRINT = [
  ['#calculation', '🧮', 'Kalkulation', 'Stückpreis aus Druckkosten, Arbeit und Extras: erst Projekt wählen', ['calculation']],
];
/**
 * Menu for "Only for me" and "For friends and acquaintances": no "Bookkeeping" section, calculation under Print,
 * "Projects: board & calendar" instead of "Orders". Sales features switched on by hand appear under "More".
 * @returns {[string, MenuTile[]][]}
 */
function moreSlimMenu() {
  return MORE_MENU.map(([groupName, cells]) => {
    if (groupName === 'Drucken') {
      /** Rename a tile (sales words removed). @type {(k: MenuTile) => MenuTile} */
      const slim = (k) => (k[0] === '#board' ? ['#board', '📋', 'Projekte: Tafel & Kalender', 'Projekte nach Stand auf einer Tafel, Termine im Kalender', k[4]]
        : k[0] === '#projects' ? ['#projects', k[1], k[2], 'Kosten je Projekt und Preis eines Drucks', k[4]] : k);
      const fresh = cells.map(slim);
      return /** @type {[string, MenuTile[]]} */ ([groupName, [...fresh, ...MORE_SLIM_PRINT]]);
    }
    if (groupName === 'Buchhaltung') return /** @type {[string, MenuTile[]]} */ (['Weitere', cells.filter((k) => k[0] !== '#calculation')]);
    return /** @type {[string, MenuTile[]]} */ ([groupName, cells]);
  });
}
/**
 * Replacement tiles for page groups whose tab below is switched off. Pages with their own tile in the menu (e.g. print requests under
 * "Print") are not listed again – one page, one name.
 * @param {[string, MenuTile[]][]} menu menu without replacement tiles
 * @returns {MenuTile[]}
 */
function moreReplacementTiles(menu) {
  const mine = new Set(menu.flatMap(([, cells]) => cells.flatMap((k) => k[4])));
  return SUBNAV.filter((g) => g.alt && routeOff(g.tab)).flatMap((g) => {
    const rs = g.items.map(([r]) => r).filter((r) => r !== g.tab && !mine.has(r));
    return rs.length ? [/** @type {MenuTile} */ ([`#${rs[0]}`, g.alt[0], g.alt[1], g.alt[2], rs])] : [];
  });
}
/**
 * Tiles for page groups whose tab below is switched off (e.g. purchasing or models off) – otherwise they would be unreachable
 * @returns {[string, MenuTile[]][]}
 */
function moreMenuGroups() {
  /** @type {[string, MenuTile[]][]} */
  const menu = (featSlim() ? moreSlimMenu() : MORE_MENU).map(([groupName, cells]) => [groupName, cells.map(moreTileText)]);
  const extra = moreReplacementTiles(menu);
  /** @type {[string, MenuTile[]][]} */
  const groups = extra.length ? [[menu[0][0], [...menu[0][1], ...extra]], ...menu.slice(1)] : menu;
  // own bar (tabbar.js): default tabs that are not in the bar appear at the top as their own group – otherwise unreachable
  /** @type {MenuTile[]} */
  const own = toolbarMoreTiles();
  return own.length ? [['Nicht in der Leiste', own], ...groups] : groups;
}
// "Read NFC" from the menu: open the dialog and go back to "More"
const MORE_NFC_DIALOG_DELAY_MS = 50; // open only after the page change
/** Route "Read NFC": back to "More" and open the NFC dialog. @returns {Promise<void>} */
async function renderNfc() { location.replace('#more'); setTimeout(nfcScanDialog, MORE_NFC_DIALOG_DELAY_MS); }
/* ================= Notices at startup ================= */
/** Hints at start: good prices, back in stock, warranty expiring (not over an open dialog). @returns {Promise<void>} */
async function moreShowStartupAlerts() {
  let alerts;
  try { alerts = await api('GET', 'alerts'); } catch { return; } // without notices simply show nothing
  if (!alerts || (!alerts.storage && !alerts.lent_still?.length && !alerts.deals.length && !alerts.back_in_stock.length && !alerts.warranties.length)) return;
  if (formModal.open) return; // do not put it over an open dialog
  formOpenModal({ title: 'Hinweise', body: moreStartupAlertsHtml(alerts), submitLabel: 'Schließen', cancelLabel: 'Alle morgen', onSubmit() {} });
  moreStorageHintWire(!!alerts.storage); moreAlertsAllWire();
  for (const s of alerts.lent_still || []) api('POST', 'alerts/lent', { id: s.id }).catch(() => { /* not noted: the notice is shown again next time */ });
  /** Remove the row of the hint that el belongs to. */
  const removeRow = (el) => el.closest('.item')?.remove();
  /** Wire the "later"/"done" buttons: report the hint to the server and remove the row. */
  const wireAction = (attr, route) => $$(`#modal [data-${attr}]`).forEach((b) => b.addEventListener('click', lockedClick(async () => {
    try {
      await api('POST', route, { id: Number(b.dataset[attr]) });
      removeRow(b);
    } catch (e) { fail(e); }
  })));
  wireAction('snooze', 'alerts/snooze');
  wireAction('dismiss', 'alerts/dismiss');
  wireAction('wok', 'alerts/warranty');
  // "All tomorrow": push all price hints to tomorrow (errors do not matter – they simply come again tomorrow)
  const allLater = $$('#modal [data-close]').find((b) => b.classList.contains('btn'));
  if (allLater) allLater.addEventListener('click', lockedClick(() => Promise.all(
    [...alerts.deals, ...alerts.back_in_stock].map((it) => api('POST', 'alerts/snooze', { id: it.id }).catch(() => { /* a hint that stays is shown again next time */ })))));
}
/**
 * Storage hint in the start dialog: "Remind tomorrow" and "All tomorrow" push it away for today (the server remembers it per level),
 * "View storage" closes the dialog and opens Settings › Storage.
 * @param {boolean} hint notice is shown
 * @returns {void}
 */
function moreStorageHintWire(hint) {
  if (!hint) return;
  /** Do not show again for today. @returns {Promise<void>} */
  const later = () => api('POST', 'alerts/storage', {}).then(() => undefined);
  $('#modal [data-storage-later]')?.addEventListener('click', lockedClick(() => later().then(() => $$('#modal .storage-hint').forEach((el) => el.remove()))));
  $('#modal [data-storage-view]')?.addEventListener('click', () => formModal.close());
  const allLater = $$('#modal [data-close]').find((b) => b.classList.contains('btn'));
  allLater?.addEventListener('click', lockedClick(later));
}
/**
 * "Storage" section of the start dialog (only admins get it from the server).
 * @param {StorageHint|null|undefined} s
 * @returns {string} HTML
 */
function moreStorageHintHtml(s) {
  if (!s) return '';
  const heading = legacyValue('storageLevel', s.level) === 'full' ? '💾 Speicher fast voll' : '💾 Speicherplatz wird knapp';
  const was = legacyValue('storageLevel', s.level) === 'full'
    ? `Die App speichert keine neuen Druckdateien, Kamerafotos und Archivkopien mehr (unter ${fmtNum(s.min_mb, 0)} MB frei). Drucke bucht sie weiter.`
    : `Unter ${fmtNum(s.warn_mb, 0)} MB frei. Die App räumt alte Druckdateien und das Archiv selbst auf.`;
  return `<div class="section-title storage-hint" data-css="margin-top:0"><span>${heading}</span></div>
    <div class="card storage-hint"><div class="item alert-item"><span class="grow"><b>Noch ${fmtNum(s.free_mb, 0)} MB frei</b><div class="line2">${was}
      Räum auf oder vergrößere den Speicher.</div></span><span class="alert-btns">
      <a class="btn sm primary" href="#settings?g=storage" data-storage-view>Speicher ansehen</a>
      <button type="button" class="btn sm" data-storage-later>Morgen erinnern</button></span></div></div>`;
}
/**
 * Reason for a price hint (price, last, desired price, tier).
 * @param {AlertDeal} it
 * @returns {string} HTML
 */
function moreAlertDealWhy(it) {
  const parts = [`<b class="${it.signal ? 'amp-' + it.signal : ''}">${fmtEur(it.effective_price)}</b>`];
  if (it.last_price != null) parts.push(`zuletzt ${fmtEur(it.last_price)}`);
  if (it.target_hit) parts.push(`Wunschpreis ${fmtEur(it.target_price)} erreicht`);
  if (it.next_tier) parts.push(`noch ${it.next_tier.missing} bis ${fmtEur(it.next_tier.price)}`);
  return parts.join(' · ');
}
/**
 * Row of a price or back-in-stock hint with shop link, "Remind tomorrow", "No more".
 * @param {AlertDeal} it
 * @returns {string} HTML
 */
function moreAlertDealRowHtml(it) {
  return `
    <div class="item alert-item" data-aid="${it.id}">
      ${it.kind === 'spool' ? dot(it.color, 'sm', it.color_hex) : ''}
      <span class="grow"><b>${esc(purchaseShopTitle(it))}</b><div class="line2">${moreAlertDealWhy(it)}</div></span>
      <span class="alert-btns">
        ${it.best_url || it.url ? `<a class="btn sm primary" href="${esc(it.best_url || it.url)}" target="_blank" rel="noopener noreferrer">Zum Shop</a>` : ''}
        <button type="button" class="btn sm" data-snooze="${it.id}">Morgen erinnern</button>
        <button type="button" class="btn sm" data-dismiss="${it.id}">Nicht mehr</button>
      </span>
    </div>`;
}
/**
 * Lent spools a printer still reports in their old slot.
 * @param {{ label: string, where: string }[]|undefined} list
 * @returns {string} HTML
 */
function moreLentHintHtml(list) {
  if (!list?.length) return '';
  return `<div class="section-title" data-css="margin-top:0"><span>🤝 Verliehen</span></div><div class="card">${list.map((s) => `
    <div class="item"><span class="grow"><b>Drucker meldet sie noch in ${esc(s.where)}</b><div class="line2">${esc(s.label)} bleibt als verliehen eingetragen.</div></span></div>`)
    .join('')}</div>`;
}
/** Price hints the start dialog shows before "show all": the cheapest ones. With hundreds the window became endless. */
const MORE_ALERTS_SHOWN = 20;
/** "Show all" brings the rest of the price hints into the start dialog. @returns {void} */
function moreAlertsAllWire() {
  const all = $('#modal [data-alerts-all]');
  all?.addEventListener('click', () => {
    $$('#modal [data-alerts-rest]').forEach((el) => { el.hidden = false; });
    all.hidden = true;
  });
}
/**
 * One section of price hints, cheapest first; what is beyond the room stays hidden until "show all".
 * @param {string} title section title
 * @param {AlertDeal[]} list hints
 * @param {number} room how many may be shown right away
 * @param {string} [style] attribute of the title
 * @returns {string} HTML
 */
function moreAlertSectionHtml(title, list, room, style = '') {
  if (!list.length) return '';
  /** Price to sort by; without one at the end. @param {AlertDeal} it */
  const price = (it) => it.effective_price ?? Number.MAX_VALUE;
  const rows = [...list].sort((a, b) => price(a) - price(b)).map(moreAlertDealRowHtml);
  const rest = rows.slice(room).join('');
  const card = room ? `${rows.slice(0, room).join('')}${rest ? `<div hidden data-alerts-rest>${rest}</div>` : ''}` : rest;
  return `<div${room ? '' : ' hidden data-alerts-rest'}><div class="section-title"${style}><span>${title}</span></div><div class="card">${card}</div></div>`;
}
/**
 * Content of the start hint: good prices, back in stock, warranty expiring.
 * @param {StartupAlerts} a
 * @returns {string} HTML
 */
function moreStartupAlertsHtml(a) {
  const hints = a.deals.length + a.back_in_stock.length, dealRoom = Math.min(a.deals.length, MORE_ALERTS_SHOWN);
  return `${moreStorageHintHtml(a.storage)}${moreLentHintHtml(a.lent_still)}
      ${moreAlertSectionHtml('🟢 Jetzt bestellen', a.deals, dealRoom, ' data-css="margin-top:0"')}
      ${moreAlertSectionHtml('Wieder lieferbar', a.back_in_stock, MORE_ALERTS_SHOWN - dealRoom)}
      ${hints > MORE_ALERTS_SHOWN ? `<button type="button" class="btn sm" data-alerts-all>Alle ${hints} ansehen</button>` : ''}
      ${a.warranties.length ? `<div class="section-title"><span>Garantie läuft bald ab</span></div><div class="card">${a.warranties.map((w) => `
        <div class="item"><span class="grow"><b>${esc(w.description)}</b><div class="line2">Garantie bis ${fmtDate(w.warranty_until)}${w.order_no ? ` · ${esc(
          w.order_no)}` : ''}</div></span>
        <button type="button" class="btn sm" data-wok="${w.id}">OK</button></div>`).join('')}</div>` : ''}`;
}

Object.assign(ROUTES, {
  ams: renderAms, printer: renderPrinter, 'calculator': renderCalculator, 'projects': renderProjects, 'calculation': renderCalculation,
  // old addresses (links in messages, bookmarks) → tab „Drucker“
  'print': () => location.replace('#printer?t=record'), prints: (qs) => location.replace(`#printer?t=history${qs && qs.get('id') ? `&id=${encodeURIComponent(qs.get(
    'id'))}` : ''}`),
  'plates': renderPlates, 'stocktaking': renderStocktaking, colors: renderColors, settings: renderSettings, more: renderMore,
  trash: renderTrash, power: renderPower, nfc: renderNfc, profile: renderProfile, pdfs: renderPdfs,
});
