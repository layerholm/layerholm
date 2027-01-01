// Prefix: help – global names of this file are called help… or HELP_… (tools/global-names.mjs checks this)
/* ================= Help: search, frequent questions, guide ================= */
/**
 * Search index entries carry normalized fields: t = title, k = search words/group, s = everything.
 * @typedef {{ t: string, k?: string, s: string }} HelpIndexed
 * @typedef {HelpIndexed & { go: string, icon: string, title: string, sub: string, f?: string }} HelpPageItem
 * App page (f = feature switch; without it the page is not offered)
 * @typedef {HelpIndexed & { i: number, g: string, q: string, a: string, go?: string }} HelpFaqItem
 *   question: i = number, g = group, q = question, a = answer HTML
 * @typedef {HelpIndexed & HelpTopic} HelpTopicItem chapter of the manual
 * @typedef {{ pages: HelpPageItem[], faq: HelpFaqItem[], topics: HelpTopicItem[] }} HelpIndex
 * @typedef {{ words: string[], loose: boolean, pages: HelpPageItem[], faq: HelpFaqItem[], topics: HelpTopicItem[] }} HelpResult
 * Search result (loose = not all words had to match)
 * @typedef {{ input: HTMLInputElement, out: HTMLElement, topicId: string, categories: string[] }} HelpPage
 * State of the help page: search field, output, chapter for the calling page, question categories
 */
// which help page belongs to which app page (for the ? button at the top)
const HELP_FOR_ROUTE = {
  'stock': 'stock', 'spool': 'spool', lid: 'qr', compartment: 'qr', 'stocktaking': 'qr', nfc: 'qr', 'colors': 'stock',
  ams: 'ams', printer: 'printer', prints: 'prints', purchase: 'purchase', inflow: 'goods-receipt', 'goods-receipt': 'goods-receipt', 'order-mail': 'goods-receipt',
  maintenance: 'maintenance', queue: 'queue', 'library': 'library', 'empty-spools': 'empty-spools', 'year-review': 'empty-spools', 'archive': 'queue',
  'projects': 'analysis',
    'analysis': 'analysis', 'print-statistics': 'analysis', 'calendar': 'analysis', repairs: 'maintenance', board: 'analysis',
  costs: 'analysis', 'calculator': 'analysis', power: 'power', settings: 'settings', trash: 'backup',
  invoices: 'sales', customers: 'sales', dunnings: 'sales', 'calculation': 'sales', wishes: 'others', guests: 'others', overhead: 'others', 'glance': 'others', waiting: 'others',
  slip: 'jobslip', 'shop-orders': 'shop-orders',
  'small-parts': 'stock', products: 'products', 'variety': 'stock', 'stock-tools': 'stock', 'profile': 'stock', 'calibration': 'stock', 'labels': 'stock', 'humidity': 'stock',
  accessories: 'purchase', 'nozzles': 'maintenance', 'plates': 'printer', wall: 'printer', tablet: 'printer', 'companion': 'stock', 'scale-kit': 'spool', scaling: 'library',
  'badges': 'empty-spools', 'monthreview': 'empty-spools', 'print': 'prints', 'print-tools': 'analysis', status: 'backup', log: 'backup',
  'connect-assistant': 'backup', help: 'start', report: 'start', more: 'start', pdfs: 'start', switchover: 'start', 'settings-list': 'settings',
};
// pages of the app (for "go directly" hits)
/** Pages without one switch of their own: the router knows whether they are there. */
const HELP_PAGES_WITH_ROUTE = ['#scale-kit', '#stock-tools'];
const HELP_PAGES = [
  ['#stock', 'stock', 'Lager', 'Alle Rollen, suchen, filtern', 'rollen bestand filament'],
  ['#stock-tools', 'toolbox', 'Lager-Werkzeuge', 'Reste, Farbe suchen, Vergleichen, Aufräumen', 'lager werkzeuge'],
  ['#ams', 'ams', 'AMS/CFS', 'Was in welchem Fach steckt', 'fach slot ams cfs mehrfarb'], // helpName sets the title depending on the printer (AMS, CFS)
  ['#printer', 'printer', 'Drucker', 'Live, Druck erfassen, Verlauf', 'druck live verlauf erfassen'],
  ['#purchase', 'purchase', 'Einkauf', 'Einkaufs- und Wunschzettel', 'kaufen wunsch preis shop'],
];
// the search shows at most this many hits per kind
const HELP_MAX_PAGE_HITS = 6;
const HELP_MAX_FAQ_HITS = 12;
const HELP_MAX_TOPIC_HITS = 8;
// Weights of the hit scoring: title counts most, then search words/group, then word start in the text
const HELP_SCORE_IN_TITLE = 4;
const HELP_SCORE_IN_KEYWORDS = 2;
// Words of this length or longer are shortened to a simple stem (e.g. German verb forms to their root)
const HELP_STEM_MIN_LENGTH = 6;
const HELP_SEARCH_DELAY_MS = 150;
const HELP_MIN_STOCK_QUERY = 2;
const HELP_WIDE_SCREEN = '(min-width: 900px)';

/** Text for comparing with the search words (search-words.js), without the joined hyphen words. @param {string|null|undefined} s @returns {string} */
const helpNorm = (s) => searchNorm(s);
/** HTML roughly to text (tags removed, common entities replaced) for the search index. @param {string|null|undefined} h @returns {string} */
const helpPlain = (h) => String(h || '').replace(/<[^<>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ');
let helpIndex = null;
/** Name of the multi-color unit the search index was built with (if it changes, the index is rebuilt) */
let helpIndexName = '';
/**
 * Help text with the current name of the multi-color unit (AMS, CFS, otherwise neutral; "AMS/CFS" = name of the tab).
 * @param {string} text
 * @returns {string}
 */
const helpName = (text) => terms(text).split('AMS/CFS').join(termsTab());

/**
 * App pages for the search: fixed list plus all tiles from the "More" page, each address only once. Not the help itself: its tile would lead back to the search.
 * @returns {Array<Array<string|undefined>>} [address, icon, title, subtitle, search words/group, feature switch]
 */
function helpAllPages() {
  const tilePages = MORE_GROUPS.flatMap(([group, tiles]) => tiles.map((t) => [t[0], t[1], t[2], t[3], group, t[4]]));
  return [...HELP_PAGES, ...tilePages].filter((p, i, all) => p[0] !== '#help' && all.findIndex((q) => q[0] === p[0]) === i);
}

/** The explanations of the „More“ menu by address: its rows no longer show them, the search still finds their words. @returns {Record<string, string>} */
function helpMenuWords() {
  const words = /** @type {Record<string, string>} */ ({});
  if (typeof MORE_MENU === 'undefined') return words; // the help loaded without the app (unit tests)
  for (const [go, , , text] of [...MORE_TOP, ...MORE_MENU.flatMap(([, tiles]) => tiles)]) words[go] = `${text} ${MORE_SLIM_TEXTS[go]?.join(' ') || ''}`;
  return words;
}

/** Build the search index once: t = title, k = search words/group, s = everything (normalized) @returns {HelpIndex} */
function helpBuildIndex() {
  if (helpIndex && helpIndexName === termsTab() + termsName()) return helpIndex;
  helpIndexName = termsTab() + termsName();
  const menuWords = helpMenuWords();
  helpIndex = {
    pages: helpAllPages().map(([go, icon, title0, sub0, kw, f]) => {
      const title = helpName(title0), sub = helpName(sub0);
      const known = SEARCH_WORDS[f || go.slice(1)] || ''; // also the names a page had before
      return { go, icon, title, sub, f, t: searchHaystack(title), s: searchHaystack(`${title} ${sub} ${kw || ''} ${known} ${helpName(menuWords[go] || '')}`) };
    }),
    // kw may be missing (older entries) – then empty, otherwise "undefined" would end up in the search index
    faq: HELP_DATA.faq.map(([g0, q0, a0, kw = '', go], i) => {
      const g = helpName(g0), q = helpName(q0), a = helpName(a0);
      return { i, g, q, a, go, t: searchHaystack(q), k: searchHaystack(`${g} ${kw}`), s: searchHaystack(`${g} ${q} ${helpPlain(a)} ${kw}`) };
    }),
    topics: HELP_DATA.topics.map((x0) => {
      const x = { ...x0, title: helpName(x0.title), html: helpName(x0.html) };
      return { ...x, t: searchHaystack(x.title), k: searchHaystack(x.kw), s: searchHaystack(`${x.title} ${x.kw} ${helpPlain(x.html)}`) };
    }),
  };
  return helpIndex;
}

/** Escape special characters for new RegExp(). @param {string} text @returns {string} */
const helpEscapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Points for a found word: base point plus title, search words, word start. @param {HelpIndexed} item @param {string} word @returns {number} */
function helpWordScore(item, word) {
  const inTitle = item.t.includes(word) ? HELP_SCORE_IN_TITLE : 0;
  const inKeywords = item.k && item.k.includes(word) ? HELP_SCORE_IN_KEYWORDS : 0;
  const atWordStart = new RegExp(`(^|[^a-z0-9])${helpEscapeRegex(word)}`).test(item.s) ? 1 : 0;
  return 1 + inTitle + inKeywords + atWordStart;
}

/**
 * Scores an index entry against the search words.
 * @param {HelpIndexed} item
 * @param {string[]} words
 * @param {number} need this many words must occur
 * @returns {number} points, 0 = fewer than `need` words found
 */
function helpScore(item, words, need) {
  let score = 0;
  let hits = 0;
  for (const word of words) {
    if (item.s.indexOf(word) < 0) continue;
    hits++;
    score += helpWordScore(item, word);
  }
  return hits >= need ? score : 0;
}

// Filler words that only disturb in whole questions
const HELP_STOP = new Set(
  ('ich du er sie es wir ihr man mein meine meinen mich mir dein ein eine einen einem einer der die das den dem des und oder aber wie was wo wann warum wieso weshalb welche ' +
    'welcher welches wer ist sind bin hat habe haben hab kann kann konnen muss soll wird werden wurde mit von zu zum zur im in am an auf aus bei fur noch schon nicht kein ' +
      'keine nur auch dann denn so da hier mal viel viele bitte geht gibt es').split(' '));

/** Search text → normalized words without filler words (unless nothing else remains), simply stemmed @param {string} query @returns {string[]} */
function helpQueryWords(query) {
  const all = helpNorm(query).split(/[^a-z0-9/.\-]+/).filter((w) => w.length > 1 || /\d/.test(w));
  const meaningful = all.filter((w) => !HELP_STOP.has(w));
  const chosen = meaningful.length ? meaningful : all;
  return chosen.map((w) => (w.length >= HELP_STEM_MIN_LENGTH ? w.replace(/(en|er|es|e|n|s)$/, '') : w));
}

/** Entries with points > 0, best first. @template {HelpIndexed} T @param {T[]} list @param {string[]} words @param {number} need @returns {T[]} */
function helpRank(list, words, need) {
  return list.map((item) => /** @type {[number, T]} */ ([helpScore(item, words, need), item]))
    .filter(([score]) => score > 0)
    .sort((a, b) => b[0] - a[0])
    .map(([, item]) => item);
}

/**
 * Searches pages (enabled ones only), questions and chapters, limited per kind.
 * @param {HelpIndex} index
 * @param {string[]} words
 * @param {number} need this many words must occur
 * @returns {HelpResult}
 */
function helpSearchWith(index, words, need) {
  return {
    words, loose: need < words.length,
    pages: helpRank(index.pages.filter((p) => (!p.f || feat(p.f)) && !(HELP_PAGES_WITH_ROUTE.includes(p.go) && routeOff(p.go.slice(1)))), words, need)
      .slice(0, HELP_MAX_PAGE_HITS),
    faq: helpRank(index.faq, words, need).slice(0, HELP_MAX_FAQ_HITS),
    topics: helpRank(index.topics, words, need).slice(0, HELP_MAX_TOPIC_HITS),
  };
}

/**
 * Searches strictly first (all words), with zero hits loosely (half of the words).
 * @param {string} q search text
 * @returns {HelpResult|null} null = no search
 */
function helpSearch(q) {
  const words = helpQueryWords(q);
  if (!words.length) return null;
  const index = helpBuildIndex();
  // first all words must match; if that finds nothing, most are enough
  const strict = helpSearchWith(index, words, words.length);
  const nothingFound = !strict.pages.length && !strict.faq.length && !strict.topics.length;
  if (!nothingFound || words.length <= 1) return strict;
  return helpSearchWith(index, words, Math.max(1, Math.ceil(words.length / 2)));
}

/**
 * Hit positions [start, end] of all words in the normalized text, sorted by start
 * @param {string} normText
 * @param {string[]} words
 * @returns {Array<[number, number]>}
 */
function helpFindHits(normText, words) {
  /** @type {Array<[number, number]>} */
  const hits = [];
  for (const word of words) {
    let at = -1;
    while ((at = normText.indexOf(word, at + 1)) >= 0) hits.push([at, at + word.length]);
  }
  return hits.sort((a, b) => a[0] - b[0]);
}

/** Replaces a text node with text that has <mark> around the hit positions. @param {Text} node @param {string[]} words @returns {void} */
function helpHighlightTextNode(node, words) {
  const text = node.nodeValue;
  const normText = helpNorm(text);
  if (normText.length !== text.length) return; // special characters shift the positions – better not to highlight then
  const hits = helpFindHits(normText, words);
  if (!hits.length) return;
  const fragment = document.createDocumentFragment();
  let pos = 0;
  for (const [start, end] of hits) {
    if (start < pos) continue; // overlaps with the previous highlight
    fragment.append(text.slice(pos, start));
    const mark = document.createElement('mark');
    mark.textContent = text.slice(start, end);
    fragment.append(mark);
    pos = end;
  }
  fragment.append(text.slice(pos));
  node.replaceWith(fragment);
}

/** Highlight search words in the finished HTML (text only, no tags, not in buttons/code) @param {HTMLElement} root @param {string[]} words @returns {void} */
function helpMark(root, words) {
  if (!words || !words.length) return;
  const acceptNode = (n) => (n.parentNode.closest('mark,button,input,code,.btn') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode });
  // first collect, then replace – otherwise the walker loses its place while rebuilding
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of /** @type {Text[]} */ (nodes)) helpHighlightTextNode(node, words);
}

/**
 * Expandable question with answer and link to the page.
 * @param {HelpFaqItem} f
 * @param {boolean} [open] expanded
 * @returns {string} HTML
 */
const helpFaqHtml = (f, open) => `<details class="card help-faq"${open ? ' open' : ''} data-faq="${f.i}"><summary><span class="grow">${esc(
  f.q)}</span><span class="chev">›</span></summary>
  <div class="help-body">${f.a}${helpGoHtml(f.go)}</div></details>`;
/**
 * Collapsible chapter of the manual.
 * @param {HelpTopicItem} t
 * @param {boolean} [open] expanded
 * @returns {string} HTML
 */
const helpTopicHtml = (t, open) => `<details class="card help-topic" id="help-${t.id}"${open ? ' open' : ''}><summary><span class="si">${
  iconHtml(t.icon)}</span><span class="grow">${esc(
  t.title)}</span><span class="chev">›</span></summary>
  <div class="help-body">${t.html}${helpGoHtml(t.go)}</div></details>`;

const helpUi = { cat: '' };

/* ---------- Report a bug / voice a wish ---------- */
/** @type {Array<[RegExp, string]>} [pattern in the user agent, device] */
const HELP_DEVICE_PATTERNS = [[/iPhone|iPad/, 'iPhone/iPad'], [/Android/, 'Android'], [/Windows/, 'Windows'], [/Mac/, 'Mac'], [/Linux/, 'Linux']];

/**
 * Rough device name for the bug report.
 * @param {string} userAgent navigator.userAgent
 * @returns {string}
 */
function helpDeviceName(userAgent) {
  const match = HELP_DEVICE_PATTERNS.find(([pattern]) => pattern.test(userAgent));
  return match ? match[1] : 'unbekannt';
}

/**
 * Put the report text on the clipboard. Without clipboard access (e.g. http) the old copy command on the selected text field is tried.
 * @param {string} info
 * @param {HTMLTextAreaElement|null} [area] text field that holds the text
 * @returns {Promise<boolean>} copied?
 */
async function helpCopyReportInfo(info, area) {
  try {
    await navigator.clipboard.writeText(info);
    toast('Kopiert');
    return true;
  } catch { /* try the selected field */ }
  area?.select();
  const done = !!area && document.execCommand('copy');
  toast(done ? 'Kopiert' : 'Text markieren und kopieren'); // the text is shown selectable in the window
  return done;
}

/**
 * Report a bug / voice a wish / report a problem with a printer: fetches the finished text from the server (version, system, steps,
 * space for the description, without addresses, names and keys) and shows it in the report window (report-window.js). The app sends nothing.
 * @param {'bug'|'wish'|'diagnosis'} kind
 * @param {string} [printerType] display name of the printer type (diagnosis only)
 * @param {string} [page] name of the page the person was on (button in the header)
 * @returns {Promise<void>}
 */
async function helpReportIssue(kind, printerType = '', page = '') {
  const query = new URLSearchParams({ kind, device: helpDeviceName(navigator.userAgent), printer_type: printerType, page });
  const choice = api('GET', 'comfort/report-way').catch(() => ({ way: 'ask', mail: null })); // without it: GitHub and copying, as before
  try { reportOpen(kind, await api('GET', `report?${query}`), await choice); } catch (e) { fail(e); }
}

/** Routes without an entry of their own in the list of pages (detail pages, sub pages, the "Mehr" tab) */
const HELP_UNLISTED_PAGES = { spool: 'Rolle', lid: 'QR-Deckel', compartment: 'Fach', variety: 'Sorte', more: 'Mehr', help: 'Hilfe', log: 'Protokoll',
  'stock-tools': 'Lager-Werkzeuge', 'settings-list': 'Einstellungen', products: 'Fertige Teile', 'shop-orders': 'Shop-Bestellungen', slip: 'Auftragszettel',
  'connect-assistant': 'Assistent verbinden' };
/** Name of the page shown now, from the list of pages: the heading itself can hold the name of a customer or guest. @param {string} hash @returns {string} */
function helpPageName(hash) {
  const route = hash.replace(/^#/, '').split(/[?/]/)[0] || 'stock';
  if (route === 'report') return '';
  return helpName(helpAllPages().find((p) => p[0] === `#${route}`)?.[2] || HELP_UNLISTED_PAGES[route] || '');
}
/** Wire up the bug button in the header: reports a bug with the page already filled in. @returns {void} */
(function helpBugButton() {
  const btn = document.getElementById('bug-btn');
  if (btn) btn.addEventListener('click', lockedClick(() => helpReportIssue('bug', '', helpPageName(location.hash))));
})();

/* ---------- Help page ---------- */
/** Link to one of the shipped PDFs. @param {string[]} pdf entry of MORE_PDFS @returns {string} */
const helpPdfHtml = ([file, icon, title, sub]) => `<a class="card help-pdf" href="${file}" target="_blank" rel="noopener"><span class="si">${iconHtml(icon)}</span>` +
  `<span class="grow"><b>${title} als PDF</b><span class="muted small">${sub}</span></span><span class="chev">›</span></a>`;
const HELP_REPORT_HTML = `<div class="menu-group-title">Etwas klappt nicht? Idee?</div>
        <div class="btn-row" data-css="flex-wrap:wrap" data-jump="report"><button type="button" class="btn" data-report="bug">${iconHtml('bug')} Fehler melden</button>` +
          `<button type="button" class="btn" data-report="diagnosis">${iconHtml('status')} Drucker-Problem</button>` +
          `<button type="button" class="btn" data-report="wish">${iconHtml('bulb')} Wunsch äußern</button></div>`;

/**
 * Category chips above the frequent questions.
 * @param {string[]} categories
 * @returns {string} HTML
 */
function helpCategoryChipsHtml(categories) {
  return `<div class="chips wrap" id="help-cats"><button type="button" class="chip${helpUi.cat ? '' : ' on'}" data-cat="">Alle</button>${categories.map((c) =>
    `<button type="button" class="chip${helpUi.cat === c ? ' on' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`).join('')}</div>`;
}

/**
 * With a category chosen only its questions, otherwise all categories with subheadings
 * @param {HelpIndex} index
 * @param {string[]} categories
 * @returns {string} HTML
 */
function helpFaqGroupsHtml(index, categories) {
  const faq = index.faq.filter((f) => !helpUi.cat || f.g === helpUi.cat);
  const shown = helpUi.cat ? [helpUi.cat] : categories;
  return shown.map((c) => `${helpUi.cat ? '' : `<div class="help-cat">${esc(c)}</div>`}${faq.filter((f) => f.g === c).map((f) => helpFaqHtml(f)).join('')}`).join('');
}

/**
 * Start view without search text: matching guide for the calling page, quick start, questions, guide, PDFs
 * @param {HelpPage} page
 * @returns {string} HTML
 */
function helpOverviewHtml(page) {
  const index = helpBuildIndex();
  const currentTopic = page.topicId && index.topics.find((x) => x.id === page.topicId);
  return `${currentTopic ? `<div class="menu-group-title">Zu dieser Seite</div>${helpTopicHtml(currentTopic, true)}` : ''}${helpPdfHtml(MORE_PDFS[0])}
  ${feat('report_issue') ? HELP_REPORT_HTML : ''}
  <div class="menu-group-title">Häufige Fragen</div>
        ${helpCategoryChipsHtml(page.categories)}
        ${helpFaqGroupsHtml(index, page.categories)}
        <div class="menu-group-title">Anleitung</div>
        ${index.topics.map((t) => helpTopicHtml(t)).join('')}
        ${MORE_PDFS.slice(1).map(helpPdfHtml).join('')}`;
}

/**
 * Tiles „Direkt zur Seite“.
 * @param {HelpPageItem[]} pages
 * @returns {string} HTML
 */
function helpPageHitsHtml(pages) {
  if (!pages.length) return '';
  return `<div class="menu-group-title">Direkt zur Seite</div><div class="menu-grid">${pages.map((p) =>
    `<a class="card menu-tile" href="${p.go}"><span class="mt-i">${iconHtml(p.icon)}</span>` +
      `<b>${esc(p.title)}</b><span class="muted small">${esc(p.sub)}</span></a>`).join('')}</div>`;
}

/**
 * Search result; the first question (or without questions the first chapter) is expanded
 * @param {HelpResult} result
 * @param {string} query search text
 * @returns {string} HTML
 */
function helpResultsHtml(result, query) {
  const targets = helpTargetHitsHtml(result);
  const total = result.pages.length + result.faq.length + result.topics.length;
  if (!total && !targets) return `<div class="empty">Nichts gefunden zu „${esc(query)}“.<br><span class="small">Probiere andere Wörter, z. B. „Rolle“, „Drucker“,
    „Preis“.</span></div>`;
  // the targets match every word, so the note about the loose search stands below them
  return `${targets}${result.loose && total ? '<p class="muted small" data-css="margin:0 2px 8px">Nicht alle Wörter gefunden. Das passt am ehesten:</p>' : ''}${
    helpPageHitsHtml(result.pages)}
        ${result.faq.length ? `<div class="menu-group-title">Fragen &amp; Antworten</div>${result.faq.map((f, i) => helpFaqHtml(f, i === 0)).join('')}` : ''}
        ${result.topics.length ? `<div class="menu-group-title">Anleitung</div>${result.topics.map((t, i) => helpTopicHtml(t, !result.faq.length && i === 0)).join('')}` : ''}`;
}

/** Connect the report buttons inside an element. @param {HTMLElement} root @returns {void} */
function helpWireReport(root) {
  $$('[data-report]', root).forEach((b) => b.addEventListener('click', () => helpReportIssue(/** @type {'bug'|'wish'|'diagnosis'} data-report from HELP_REPORT_HTML */ (
    b.dataset.report))));
}

/** Page "Problem melden": the three report buttons and what happens with the text. @returns {void} */
function renderReport() {
  routerSetTitle('Problem melden');
  routerSetTopinfo('');
  view.innerHTML = `${HELP_REPORT_HTML}
    <div class="card card-pad" data-guide data-css="margin-top:12px"><p class="small" data-css="margin:0">Die App zeigt dir einen fertigen Text mit Version,
      System und Druckermodell. Du beschreibst darin, was passiert ist, und kannst Bilder dazunehmen. Das Fenster zeigt dir, wie du beides abschickst.
      Für GitHub brauchst du ein kostenloses Konto.</p>
      <p class="small" data-css="margin:8px 0 0">Meldungen auf GitHub sind öffentlich. Layerholm selbst sendet nichts. Adressen, Namen und Schlüssel stehen nicht im Text.</p>
      <p class="small" data-css="margin:8px 0 0">Zeigt ein Drucker falsche Werte, hilft eine Aufzeichnung: <a href="#settings?g=printer">Einstellungen › Drucker</a>,
      dort „Diagnose aufzeichnen“ (nur Admins).</p></div>`;
  helpWireReport(view);
}
ROUTES.report = renderReport;

/** Draw the start view and connect the report buttons and category chips. @param {HelpPage} page @returns {void} */
function helpShowOverview(page) {
  page.out.innerHTML = helpOverviewHtml(page);
  helpWireReport(page.out);
  $('#help-cats', page.out).addEventListener('click', (e) => {
    /** @type {HTMLElement} */
    const chip = /** @type {HTMLElement} */ (e.target).closest('[data-cat]');
    if (!chip) return;
    helpUi.cat = helpUi.cat === chip.dataset.cat ? '' : chip.dataset.cat;
    helpShow(page);
  });
}

/** Additionally: search the search text directly in the stock @param {HTMLElement} out @param {string} query @returns {void} */
function helpAddStockSearchLink(out, query) {
  if (query.length < HELP_MIN_STOCK_QUERY) return;
  out.insertAdjacentHTML('beforeend', `<a class="btn block" data-css="margin-top:12px" href="#stock" id="help-stock">${iconHtml('stock')} Im Lager nach „${
    esc(query)}“ suchen</a>`);
  const link = $('#help-stock', out);
  if (!link) return;
  link.addEventListener('click', (e) => {
    e.preventDefault();
    stockUi.q = query;
    stockUi.status = '';
    store.set('stockUi', stockUi);
    location.hash = '#stock';
  });
}

/** Redraw the content below the search field. @param {HelpPage} page @returns {void} */
function helpShow(page) {
  const query = page.input.value.trim();
  const result = helpSearch(query);
  if (!result) { helpShowOverview(page); return; }
  page.out.innerHTML = helpResultsHtml(result, query);
  helpAddStockSearchLink(page.out, query);
  helpMark(page.out, result.words);
}

/** Search after a short typing pause, keep the search text in the address. @param {HelpPage} page @returns {void} */
function helpWireSearchInput(page) {
  let typingTimer = 0;
  page.input.addEventListener('input', () => {
    clearTimeout(typingTimer);
    typingTimer = setTimeout(() => {
      helpShow(page);
      const query = page.input.value.trim();
      history.replaceState(null, '', query ? `#help?q=${encodeURIComponent(query)}` : '#help');
    }, HELP_SEARCH_DELAY_MS);
  });
  // Enter closes the keyboard on the phone, the hits are already there
  page.input.addEventListener('keydown', (e) => { if (e.key === 'Enter') {
    e.preventDefault();
    page.input.blur();
  } });
}

/** Short liability and safety notice at the end of the help (in detail: docs/legal/DISCLAIMER.md in the project). */
const HELP_HINT_HTML = `<div class="card card-pad" id="help-hint" data-css="margin:14px 0 0"><b>⚠ Wichtig zu wissen</b>
  <p class="small" data-css="margin:6px 0 0">Die Autoren betreiben Layerholm als privates Hobbyprojekt, ohne Gewähr und ohne Support-Zusage.
  Die Nutzung ist nicht beschränkt (AGPL-3.0). Lass 3D-Drucker nie unbeaufsichtigt laufen,
  erst recht nicht, wenn du die Live-Steuerung eingeschaltet hast. Rechnungen, Beträge und Fristen prüfst du selbst; die App ersetzt keine Steuer- oder
  Rechtsberatung. Der ganze Hinweis steht in der Datei docs/legal/DISCLAIMER.md im Projekt.</p></div>`;
/** Append the version and license line at the bottom as soon as the version is loaded. @returns {void} */
function helpAppendVersionLine() {
  api('GET', 'version')
    .then((v) => { view.insertAdjacentHTML('beforeend', `<p class="muted small foot-links" data-css="text-align:center;margin:18px 0 6px">Layerholm · Version ${esc(
      v.version)} · <a href="/notice" target="_blank" rel="noopener">Copyright 2026 Die Layerholm-Autoren</a> · <a href="/license" target="_blank" rel="noopener">Lizenz (AGPL-3.0,
        ohne Gewähr)</a> · ${sourceLinkHtml()} · <a href="/third-party" target="_blank" rel="noopener">Fremde Inhalte & Marken</a></p>` + HELP_HINT_HTML); })
    .catch(() => { /* without version line – the help itself works anyway */ });
}

/**
 * Page "Help": search field, frequent questions, guide.
 * @param {URLSearchParams} [qs] q = search text, t = chapter for the calling page
 * @returns {Promise<void>}
 */
async function renderHelp(qs) {
  routerSetTitle('Hilfe');
  routerSetTopinfo('');
  const initialQuery = (qs && qs.get('q')) || '';
  const topicId = legacyValue('helpTopic', (qs && qs.get('t')) || '');
  view.innerHTML = `<div class="help-search card card-pad">
      <label class="help-q"><span aria-hidden="true">${
        iconHtml('search')}</span><input type="search" id="help-q" aria-label="Hilfe durchsuchen" placeholder="Suchbegriff, z. B. Einheit tauschen"
      value="${esc(
        initialQuery)}" autocomplete="off" enterkeyhint="search">${quickHintHtml()}</label>
      <div class="muted small" id="help-hint">Sucht in häufigen Fragen, der Anleitung und allen Seiten der App.</div>
    </div>
    <button type="button" class="btn block" id="tour-start" data-css="margin-bottom:12px">${iconHtml('compass')} Tour starten</button>
    <div id="help-out" data-guide></div>`;
  $('#tour-start', view).addEventListener('click', tourStart);
  const page ={ input: inputEl('#help-q', view), out: $('#help-out', view), topicId, categories: [...new Set(HELP_DATA.faq.map((f) => helpName(f[0])))] };
  helpWireSearchInput(page);
  helpShow(page);
  helpAppendVersionLine();
  if (!topicId && !initialQuery && matchMedia(HELP_WIDE_SCREEN).matches) page.input.focus();
}
ROUTES.help = renderHelp;

// ?-button in the header: help for the current page
/**
 * Wire up the header ?-button: opens the help for the current page.
 * @returns {void}
 */
(function helpButton() {
  const btn = document.getElementById('help-btn');
  if (!btn) return;
  btn.addEventListener('click', () => {
    const name = (location.hash || '#stock').slice(1).split('?')[0];
    if (name === 'help') { history.back(); return; }
    const topic = HELP_FOR_ROUTE[name];
    location.hash = topic ? `#help?t=${topic}` : '#help';
  });
})();
/** "Zur Seite" below an entry. A section of a switched-off function: name the function and lead to its switch. @param {string} [go] @returns {string} */
function helpGoHtml(go) {
  if (!go) return '';
  const key = JUMP_SECTION_NEEDS[new URLSearchParams(go.split('?')[1] || '').get('f') || ''];
  if (!key || feat(key)) return `<p class="help-go"><a href="${go}">Zur Seite →</a></p>`;
  return `<p class="help-go">Dafür ist die Funktion <b>${esc(FEAT_BY_KEY[key]?.title || key)}</b> ausgeschaltet.
    <a href="${jumpTarget('features', `f_${key}`)}">Zum Schalter →</a></p>`;
}

