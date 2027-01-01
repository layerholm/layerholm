'use strict';
// Sign-in for AI assistants (feature `mcp_oauth`, server: lib/auth/assistant-consent.js): the consent page and the list
// „Verbundene Assistenten“ under the API keys. The name of an assistant is foreign text and always escaped.
// Prefix: assistant

/**
 * The name as shown in running text.
 * @param {string} name name the assistant gave itself
 * @returns {string} HTML
 */
const assistantNamed = (name) => `„<b data-css="word-break:break-word">${esc(name)}</b>“`;

/**
 * Consent page.
 * @param {{ name: string, account: string, host: string, loopback: boolean }} request what the server checked
 * @returns {string} HTML
 */
function assistantConsentHtml(request) {
  return `<div class="card card-pad" data-css="max-width:34em;margin:0 auto">
    <p data-css="margin-top:0">Ein Assistent, der sich ${assistantNamed(request.name)} nennt, will auf deine App zugreifen.</p>
    <p class="small">Danach geht er zu <b data-css="word-break:break-all">${esc(request.host)}</b> zurück.<br>Du erlaubst es als <b>${esc(request.account)}</b>.</p>
    <div class="ki-privacy">Erlaube nur, wenn du diese Verbindung gerade selbst im Assistenten gestartet hast.${request.loopback
      ? ' Das Ziel ist ein Programm auf deinem Gerät.' : ''}</div>
    <p class="small" data-css="margin-bottom:4px">Er darf lesen: Lager, Drucker, Warteschlange, Drucke mit Kosten und Einkaufszettel.
      Der Anbieter des Assistenten erhält diese Daten.</p>
    <label class="check"><input type="checkbox" id="assistant-write">Er darf auch Einträge auf den Einkaufszettel setzen</label>
    <div class="btn-row" data-css="margin-top:12px"><button type="button" class="btn" data-assistant="deny">Ablehnen</button>
      <button type="button" class="btn primary" data-assistant="allow">Erlauben</button></div></div>`;
}

/**
 * Send the decision and go back to the assistant.
 * @param {{ request: string, csrf: string }} ids the request and the token of this page
 * @param {boolean} allow
 * @returns {Promise<void>}
 */
async function assistantDecide(ids, allow) {
  const write = /** @type {HTMLInputElement} */ ($('#assistant-write')).checked;
  const answer = await api('POST', 'oauth/consent', { ...ids, allow, write });
  location.assign(answer.redirect);
}

/**
 * Page #connect-assistant?request=…
 * @param {URLSearchParams|null} params
 * @returns {Promise<void>}
 */
async function assistantConsentPage(params) {
  routerSetTitle('Assistent verbinden');
  if (!isAdmin()) { view.innerHTML = '<div class="empty">Einen Assistenten darf nur ein Admin verbinden. Melde dich mit einem Admin-Konto an.</div>'; return; }
  const request = params?.get('request') || '';
  if (!request) { view.innerHTML = '<div class="empty">Hier erscheint eine Anfrage, wenn du im Assistenten auf „Verbinden“ klickst.</div>'; return; }
  let details;
  // expired, or not over https: the page says so
  try { details = await api('GET', `oauth/consent?request=${encodeURIComponent(request)}`); } catch (e) { view.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  view.innerHTML = assistantConsentHtml(details);
  for (const button of view.querySelectorAll('[data-assistant]')) {
    const allow = button.getAttribute('data-assistant') === 'allow';
    button.addEventListener('click', lockedClick(() => assistantDecide({ request, csrf: details.csrf }, allow).catch(fail)));
  }
}

/**
 * One connected assistant.
 * @param {{ id: number, name: string, redirect_host: string, account: string, write: boolean, created_at: string, last_used: string }} c
 * @returns {string} HTML
 */
function assistantRowHtml(c) {
  return `<div class="row"><div class="grow" data-css="min-width:0"><div class="title" data-css="word-break:break-word">${esc(c.name)}</div>
      <div class="muted small">${c.write ? 'Lesen und Einkaufszettel' : 'Nur lesen'} · ${esc(c.redirect_host)} · erlaubt von ${esc(c.account)}<br>
      verbunden seit ${fmtDateTime(c.created_at)} · zuletzt benutzt ${fmtDateTime(c.last_used)}</div></div>
    <button type="button" class="btn sm danger" data-disconnect="${c.id}">Trennen</button></div>`;
}

/**
 * The card „Verbundene Assistenten“.
 * @param {string} address what to enter in the assistant; empty without HTTPS
 * @param {any[]} list connections
 * @returns {string} HTML
 */
function assistantListHtml(address, list) {
  return `<div class="card card-pad" id="assistant-list" data-css="margin-top:12px"><b>Verbundene Assistenten</b>
    <p class="muted small">${address ? `Trag im Assistenten diese Adresse ein und klick dort auf „Verbinden“:<br><code data-css="word-break:break-all">${esc(address)}</code>`
    : 'Verbinden geht nur über https://. Öffne die App über ihre https-Adresse, dann steht hier die Adresse für den Assistenten.'}</p>
    ${list.length ? list.map(assistantRowHtml).join('') : '<p class="muted small">Noch keiner verbunden.</p>'}
    ${list.length > 1 ? '<button type="button" class="btn sm danger" data-disconnect="">Alle trennen</button>' : ''}</div>`;
}

/**
 * Add the list to the section of the API keys and wire „Trennen“.
 * @param {HTMLElement} box section
 * @returns {Promise<void>}
 */
async function assistantListShow(box) {
  const { address, connections } = await api('GET', 'oauth/connections');
  $('#assistant-list', box)?.remove();
  box.insertAdjacentHTML('beforeend', assistantListHtml(address, connections));
  for (const button of box.querySelectorAll('[data-disconnect]')) {
    const id = button.getAttribute('data-disconnect');
    button.addEventListener('click', lockedClick(async () => {
      if (!confirm(id ? 'Diesen Assistenten trennen? Er verliert sofort den Zugriff. Das geht nicht rückgängig, du verbindest ihn dann neu.'
        : 'Alle Assistenten trennen? Sie verlieren sofort den Zugriff. Das geht nicht rückgängig.')) return;
      await api('DELETE', `oauth/connections${id ? `/${id}` : ''}`).then(() => assistantListShow(box)).catch(fail);
    }));
  }
}

Object.assign(ROUTES, { 'connect-assistant': assistantConsentPage });
