'use strict';
/* Layerholm – Building blocks of the settings page: collapsible groups (remembers which are open) and toggle switches.
   Needs basics.js (store) at load time.
   Prefix: grp */
/* ================= Settings groups ================= */
const grpSetOpen = legacyOpenKeys(store.get('setOpen', {}));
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
    <summary><span class="si">${iconHtml(icon)}</span><span class="grow">${title}<div class="line2">${sub}</div></span><span class="chev">›</span></summary><div class="grp-body">`;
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
    part.nodes[0].before(fold); fold.append(sum, ...part.nodes);
    part.title.hidden = true; // the heading is now in the row for expanding
    fold.addEventListener('toggle', () => { grpSubOpen[key] = fold.open; store.set('setSubOpen', grpSubOpen); });
  });
}
/** Make all settings groups with several subsections collapsible (after the page is drawn). @returns {void} */
function grpSubFoldAll() {
  /** @type {HTMLDetailsElement[]} */ ($$('.set-grp')).forEach(grpSubFold);
}
/** Remembers which settings groups are expanded. @returns {void} */
function grpWire() {
  /** @type {HTMLDetailsElement[]} */ ($$('.set-grp')).forEach((d) => d.addEventListener('toggle', () => {
    grpSetOpen[d.dataset.grp] = d.open; store.set('setOpen', grpSetOpen);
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
