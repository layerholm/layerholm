// Prefix: interface – global names of this file are called interface… or INTERFACE_… (tools/global-names.mjs checks this)
/* ================= API keys and webhooks (feature “api_keys”, admin only) ================= */
/**
 * Types for API keys, webhooks and mail sending.
 * @typedef {{ id: number, name: string, rights: string, prefix: string, created_at: string, last_used?: string }} ApiKeyInfo
 * @typedef {{ id: number, name: string, url: string, active: boolean, events: string[], last_at?: string, last_status?: string, dropped?: string|null }} WebhookInfo
 * @typedef {{ hooks: WebhookInfo[], events: Object<string, string> }} WebhookOverview webhooks and event type → display name
 * @typedef {{ host?: string, secure?: string, port?: number|null, user?: string, pass_set?: boolean, from?: string, from_name?: string, pin?: string }} SmtpConfig
 * @typedef {{ fingerprint256: string, name: string, issuer: string, valid_from: string, valid_until: string, error: string }} InterfaceCertificate
   certificate the mail server presents (server answer on a certificate error)
 */
/** @type {Intl.DateTimeFormatOptions} */
const INTERFACE_API_KEY_TIME_FORMAT = { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' };
// Prefix of the form fields for the event types in the webhook dialog (one field per event type)
const INTERFACE_WEBHOOK_EVENT_FIELD = 'ev__';

/**
 * Short timestamp in German notation; the “never” text if there is no value.
 * @param {string|null|undefined} iso ISO timestamp
 * @returns {string}
 */
const interfaceApiKeyWhen = (iso) => (iso ? new Date(iso).toLocaleString('de-DE', INTERFACE_API_KEY_TIME_FORMAT) : 'nie');

/**
 * Row of an API key in the list.
 * @param {{ id: number, name: string, rights: string, prefix: string, created_at: string, last_used?: string }} key
 * @returns {string} HTML
 */
function interfaceApiKeyRowHtml(key) {
  // created_at arrives as SQLite time “YYYY-MM-DD hh:mm:ss” in UTC
  const created = interfaceApiKeyWhen(key.created_at.replace(' ', 'T') + 'Z');
  return `<div class="item"><span class="grow"><b>${esc(key.name)}</b> <span class="pill">${key.rights === 'write'
    ? 'schreiben' : 'lesen'}</span><div class="line2"><code>${esc(key.prefix)}…</code> · angelegt ${created} · zuletzt benutzt ${interfaceApiKeyWhen(key.last_used)}</div></span>
      <button type="button" class="btn sm danger" data-keydel="${key.id}">Löschen</button></div>`;
}

/**
 * Collapsible guide on how an AI assistant is connected via MCP.
 * @returns {string} HTML
 */
function interfaceApiKeyMcpHelpHtml() {
  const origin = esc(location.origin);
  return `<details data-css="margin-top:10px"><summary class="small"><b>${iconHtml('robot')} KI-Assistent (MCP) verbinden</b></summary>
      <p class="small">Adresse <code>${origin}/mcp</code>, dazu ein API-Schlüssel. Der Assistent kann dann Lager, Drucker, Warteschlange, letzte Drucke und den
        Einkaufszettel abfragen. Mit einem Schreib-Schlüssel setzt er auch etwas auf den Einkaufszettel. Was der Assistent mit den Antworten macht (z. B. an eine Cloud-KI
        schicken), entscheidet er selbst.</p>
      <p class="small">Claude Code: <code>claude mcp add --transport http layerholm ${origin}/mcp --header "Authorization: Bearer lh_…"</code></p>
      <p class="small">Claude Desktop und andere: über <code>npx mcp-remote ${origin}/mcp --header "Authorization: Bearer
        lh_…"</code> (Node.js nötig${location.protocol === 'http:' ? '; bei http zusätzlich <code>--allow-http</code>' : ''}).</p></details>`;
}

/**
 * Last result of a webhook, green on “ok…”, otherwise red.
 * @param {string|undefined} lastStatus
 * @returns {string} HTML
 */
function interfaceWebhookStatusHtml(lastStatus) {
  if (!lastStatus) return '';
  return ` · <span class="${/^ok/.test(lastStatus) ? 'ok-txt' : 'bad-txt'}">${esc(lastStatus)}</span>`;
}

/**
 * Row of a webhook in the list.
 * @param {WebhookInfo} hook
 * @param {Object<string,string>} eventNames event type → display name
 * @returns {string} HTML
 */
function interfaceWebhookRowHtml(hook, eventNames) {
  const eventName = (key) => (key === '*' ? 'alle Meldungen' : interfaceWebhookKind(eventNames[key] || key));
  return `<div class="item" data-css="flex-wrap:wrap"><span class="grow" data-css="min-width:220px;overflow-wrap:anywhere"><b>${esc(hook.name)}</b>${
    hook.active ? '' : ' <span class="pill">aus</span>'}<div class="line2">${esc(hook.url)} · ${esc(
    hook.events.map(eventName).join(', '))}<br>zuletzt ${interfaceApiKeyWhen(hook.last_at)}${interfaceWebhookStatusHtml(hook.last_status)}${hook.dropped
    ? `<br><span class="warn-txt">⚠️ ${esc(hook.dropped)} Ein erfolgreicher Test entfernt den Hinweis.</span>` : ''}</div></span>
      <span class="btn-row"><button type="button" class="btn sm" data-hooktest="${hook.id}">Testen</button>` +
        `<button type="button" class="btn sm" data-hooktog="${hook.id}" data-on="${hook.active ? 1 : 0}">${hook.active
          ? 'Aus' : 'An'}</button><button type="button" class="btn sm danger" data-hookdel="${hook.id}">Löschen</button></span></div>`;
}

/**
 * Section with API keys and webhooks.
 * @param {ApiKeyInfo[]} keys
 * @param {WebhookOverview} hookInfo
 * @returns {string} HTML
 */
function interfaceHtml(keys, hookInfo) {
  return `<div class="card card-pad">
    <p data-css="margin-top:0"><b>${iconHtml('key')} API-Schlüssel</b></p>
    <p class="muted small">Ein API-Schlüssel ist ein Passwort für andere Programme. Für eigene Skripte, Home Assistant (REST), Node-RED …: Anfragen an <code>${esc(
      location.origin)}/api/…</code> mit der Kopfzeile <code>Authorization: Bearer lh_…</code>` +
        `. Nur aus dem Heimnetz. „Lesen“ darf so viel wie ein Konto „Nur ansehen“, „Schreiben“ so viel wie „Werkstatt“. An Einstellungen, Konten und Sicherungen kommt ` +
          `kein Schlüssel heran.</p>
    <div class="card">${keys.map(interfaceApiKeyRowHtml).join('') || '<div class="empty small">Noch keine Schlüssel.</div>'}</div>
    <div class="row" data-css="gap:8px;flex-wrap:wrap;margin-top:8px">` +
      `<input type="text" id="key-name" aria-label="Name des Schlüssels" placeholder="Name, z. B. Home Assistant" maxlength="40" data-css="flex:1;min-width:180px">
      <select id="key-rights" aria-label="Rechte des Schlüssels"><option value="read">nur lesen</option><option value="write">lesen und schreiben</option></select>` +
        `<button type="button" class="btn sm primary" id="key-add">Schlüssel anlegen</button></div>
    <div id="key-out"></div>
    ${feat('mcp') ? interfaceApiKeyMcpHelpHtml() : ''}
    <hr data-css="margin:14px 0;border:0;border-top:1px solid var(--line)">
    <p data-css="margin:0"><b>Webhooks</b></p>
    <p class="muted small">Ein Webhook ist eine Nachricht an ein anderes Programm. Bei jeder Meldung (Druck fertig, Druckstart, Filament knapp, Wartung, Druckerfehler …)
      schickt die App zusätzlich ein <code>POST</code>` +
      ` mit JSON an deine Adresse, auch ohne Telegram/ntfy und in der Ruhezeit. Sicherheitsmeldungen kommen bei jedem Webhook an. ` +
        `Felder: <code>event, title, text, link, key, at</code>; die Signatur <code>` +
        `X-Layerholm-Signature: sha256=…</code> (HMAC mit dem Geheimnis) zeigt, dass es von Layerholm kommt.</p>
    <div class="card">${hookInfo.hooks.map((h) => interfaceWebhookRowHtml(h, hookInfo.events)).join('') || '<div class="empty small">Noch keine Webhooks.</div>'}</div>
    <div class="btn-row" data-css="margin-top:8px"><button type="button" class="btn sm primary" id="hook-add">+ Webhook</button></div>
  </div>`;
}

/**
 * The key itself comes only in this answer – afterwards the server knows it only as a check value
 * @param {HTMLElement} box section
 * @returns {Promise<void>}
 */
async function interfaceApiKeyCreate(box) {
  try {
    const created = await api('POST', 'interface/keys', { name: inputValue('#key-name', box), rights: inputValue(
      '#key-rights', box) });
    await interfaceSection(box);
    $('#key-out', box).innerHTML = `<div class="ki-privacy" data-css="margin-top:8px"><b>Dein Schlüssel „${esc(
      created.name)}“ ist nur jetzt sichtbar:</b><p><code data-css="word-break:break-all">${esc(created.key)}</code></p>
        <p class="small">Beispiel: <code>curl -H "Authorization: Bearer ${esc(created.key)}" ${esc(location.origin)}/api/spools</code></p></div>`;
  } catch (e) { fail(e); }
}

/**
 * Run a modifying action and then reload the section; error as a message
 * @param {HTMLElement} box section
 * @param {function(): Promise<unknown>} action
 * @returns {Promise<void>}
 */
async function interfaceApiKeyRunAndReload(box, action) {
  try {
    await action();
    interfaceSection(box);
  } catch (e) { fail(e); }
}

/**
 * Sends a test message to the webhook; the button stays locked until the result.
 * @param {HTMLElement} box section
 * @param {HTMLButtonElement} button button with data-hooktest
 * @returns {Promise<void>}
 */
async function interfaceWebhookTest(box, button) {
  await withBusy(button, async () => {
    const result = await api('POST', `interface/hooks/${button.dataset.hooktest}/test`, {});
    toast(`Test: ${result.status}`);
    interfaceSection(box);
  }, '…', { staysBlocked: true });
}

/**
 * Attaches delete, on/off and test to the rows.
 * @param {HTMLElement} box section
 * @returns {void}
 */
function interfaceWireRows(box) {
  $$('[data-keydel]', box).forEach((b) => b.addEventListener('click', lockedClick(() => {
    if (!confirm('Schlüssel löschen? Skripte damit funktionieren dann nicht mehr. Das geht nicht rückgängig.')) return undefined;
    return interfaceApiKeyRunAndReload(box, () => api('DELETE', `interface/keys/${b.dataset.keydel}`));
  })));
  $$('[data-hookdel]', box).forEach((b) => b.addEventListener('click', lockedClick(() => {
    if (!confirm('Webhook löschen? Das geht nicht rückgängig.')) return undefined;
    return interfaceApiKeyRunAndReload(box, () => api('DELETE', `interface/hooks/${b.dataset.hookdel}`));
  })));
  $$('[data-hooktog]', box).forEach((b) => b.addEventListener('click', lockedClick(() => interfaceApiKeyRunAndReload(box, () => api('PUT', `interface/hooks/${b.dataset.hooktog}`, {
    active: b.dataset.on !== '1' })))));
  /** @type {HTMLButtonElement[]} */ ($$('[data-hooktest]', box)).forEach((b) => b.addEventListener('click', () => interfaceWebhookTest(box, b)));
}

/** A webhook has no buttons: the kind is named without them. @param {string} label @returns {string} */
const interfaceWebhookKind = (label) => label.replace(' (mit Knöpfen zum Buchen)', '');

/**
 * Form for a new webhook with a selection of event types.
 * @param {Object<string, string>} eventNames event type → display name
 * @returns {string} HTML
 */
function interfaceWebhookDialogBodyHtml(eventNames) {
  return `<div class="form-grid"><label class="field full">Name<input type="text" name="name" placeholder="z. B. Home Assistant" maxlength="40"></label>
      <label class="field full">Adresse (http/https)<input type="url" name="url" placeholder="http://homeassistant.local:8123/api/webhook/layerholm" required></label></div>
      <p class="small" data-css="margin:8px 0 4px"><b>Meldungen</b></p>
      <label class="check"><input type="checkbox" name="${INTERFACE_WEBHOOK_EVENT_FIELD}*" checked> Alle</label>
      ${Object.entries(eventNames).map(([key, label]) => `<label class="check small"><input type="checkbox" name="${INTERFACE_WEBHOOK_EVENT_FIELD}${esc(key)}"> ${esc(
        interfaceWebhookKind(label))}</label>`).join('')}`;
}

/**
 * Ticked event types; “All” or no selection at all means ['*']
 * @param {Object<string, string>} form form values
 * @returns {string[]}
 */
function interfaceWebhookChosenEvents(form) {
  const events = Object.keys(form).filter((k) => k.startsWith(INTERFACE_WEBHOOK_EVENT_FIELD) && form[k] === 'on').map((k) => k.slice(INTERFACE_WEBHOOK_EVENT_FIELD.length));
  return events.includes('*') || !events.length ? ['*'] : events;
}

/**
 * “All” and the single kinds exclude each other, and with no single kind “All” is ticked again: the ticks show what gets stored.
 * @param {HTMLElement} dialog
 * @returns {void}
 */
function interfaceWebhookTicks(dialog) {
  const [all, ...single] = /** @type {HTMLInputElement[]} */ ($$(`input[name^="${INTERFACE_WEBHOOK_EVENT_FIELD}"]`, dialog));
  [all, ...single].forEach((box) => box.addEventListener('change', () => {
    if (box === all && all.checked) single.forEach((x) => { x.checked = false; });
    all.checked = !single.some((x) => x.checked);
  }));
}

/** Shows the signature secret once after creation. @param {string} secret @returns {void} */
function interfaceWebhookShowSecret(secret) {
  let release = () => {};
  formOpenModal({ title: 'Webhook angelegt', submitLabel: 'Fertig', cancelLabel: '',
    /** The button is the way out. */
    onSubmit() { release(); },
    body: `<p data-css="margin-top:0">Geheimnis für die Signatur. Es ist nur jetzt sichtbar (du brauchst es nur, wenn dein Empfänger die Signatur
      prüft):</p><p><code data-css="word-break:break-all">${esc(secret)}</code></p>` });
  release = formHoldOpen(formModal);
  $('#modal .m-head [data-close]')?.remove();
}

/**
 * Dialog “new webhook”.
 * @param {HTMLElement} box section
 * @param {Object<string, string>} eventNames event type → display name
 * @returns {void}
 */
function interfaceWebhookDialog(box, eventNames) {
  formOpenModal({
    title: 'Neuer Webhook', submitLabel: 'Anlegen',
    body: interfaceWebhookDialogBodyHtml(eventNames),
    /**
     * Create the webhook and then show its secret once.
     * @param {Object<string, any>} form form values (name, url, events)
     * @returns {Promise<void>}
     */
    async onSubmit(form) {
      const created = await api('POST', 'interface/hooks', { name: form.name, url: form.url, events: interfaceWebhookChosenEvents(form) });
      await interfaceSection(box);
      // shown once only: a window opened meanwhile is not replaced, the secret follows when it is closed
      setTimeout(() => (formModal.open ? formAfterClose(() => interfaceWebhookShowSecret(created.secret)) : interfaceWebhookShowSecret(created.secret)), 0);
    },
  });
  interfaceWebhookTicks($('#modal'));
}

/**
 * Load and show the “interface” section.
 * @param {HTMLElement} box section
 * @returns {Promise<void>}
 */
async function interfaceSection(box) {
  let keys, hookInfo;
  try { [keys, hookInfo] = await Promise.all([api('GET', 'interface/keys'), api('GET', 'interface/hooks')]); } catch (e) { box.innerHTML = `<div class="muted small">${esc(
    e.message)}</div>`; return; }
  box.innerHTML = interfaceHtml(keys, hookInfo);
  $('#key-add', box).addEventListener('click', lockedClick(() => interfaceApiKeyCreate(box)));
  interfaceWireRows(box);
  $('#hook-add', box).addEventListener('click', () => interfaceWebhookDialog(box, hookInfo.events));
  if (feat('mcp_oauth')) await assistantListShow(box).catch(fail);
}

/* ---------- E-mail sending: set up the mail server (feature “email”, admin only) ---------- */
const INTERFACE_SMTP_SECURITY_OPTIONS = [['starttls', 'STARTTLS (Port 587)'], ['ssl', 'SSL/TLS (Port 465)'], ['none', 'unverschlüsselt (nur eigener Server im Heimnetz)']];
// This value as password means for the server: delete the stored password
const INTERFACE_SMTP_DELETE_PASSWORD = '-';
// This many bytes of the certificate fingerprint are shown in the short form
const INTERFACE_SMTP_PIN_SHORT_BYTES = 6;

/**
 * Form for the mail server.
 * @param {SmtpConfig} config
 * @returns {string} HTML
 */
function interfaceSmtpFormHtml(config) {
  return `<form class="card card-pad" id="mail-form">
    <p class="muted small" data-css="margin-top:0">` +
      `Für Meldungen per E-Mail und Rechnungen/Angebote an Kunden. Trag die Zugangsdaten deines Mailanbieters ein (z. B. GMX, web.de, Gmail mit App-Passwort, eigener Server). ` +
        `Das Passwort bleibt auf dem Server.</p>
    <div class="form-grid">
      <label class="field">Postausgangsserver (SMTP)<input type="text" name="host" value="${esc(
        config.host)}" placeholder="z. B. mail.gmx.net" autocomplete="off" spellcheck="false"></label>
      <label class="field full">Verbindung<select name="secure">${INTERFACE_SMTP_SECURITY_OPTIONS.map(([key, label]) => `<option value="${key}"${config.secure === key
        ? ' selected' : ''}>${label}</option>`).join('')}</select></label>
      <label class="field">Port <small class="muted">leer = Standard</small><input type="number" name="port" value="${esc(config.port ?? '')}" inputmode="numeric"></label>
      <label class="field">Benutzer<input type="text" name="user" value="${esc(config.user)}" autocomplete="off"></label>
      <label class="field">Passwort<input type="password" name="pass" autocomplete="new-password" placeholder="${config.pass_set ? 'gespeichert, leer lassen' : ''}"></label>
      <label class="field">Absender-Adresse<input type="email" name="from" value="${esc(config.from)}" placeholder="z. B. werkstatt@example.de"></label>
      <label class="field">Absender-Name<input type="text" name="from_name" value="${esc(config.from_name)}" maxlength="80"></label>
    </div>
    <div class="btn-row" data-css="margin-top:10px"><button class="btn primary" type="submit">Speichern</button><button class="btn" type="button" id="mail-test">` +
      `Test-Mail an mich</button>${config.pass_set ? '<button class="btn" type="button" id="mail-delpw">Passwort löschen</button>' : ''}</div>
    <div id="mail-pin"></div>
    <div id="mail-result" aria-live="polite"></div></form>`;
}

/**
 * Saves the changed fields of the mail server.
 * @param {HTMLFormElement} form
 * @param {Object<string, any>} config the settings as drawn
 * @returns {Promise<any>} the settings the server holds then; null = the user keeps the form
 */
async function interfaceSmtpSave(form, config) {
  const saved = await formChangesSave(form, { seen: config, build: (d) => d, load: () => api('GET', 'mail/config'),
    send: (values) => api('PUT', 'mail/config', values) });
  return saved ? api('GET', 'mail/config') : null;
}

/**
 * Result of saving or test mail below the buttons: an error stays (hint, text to copy), success as a green line.
 * @param {{ ok: boolean, text: string, hint?: string, certificate?: InterfaceCertificate|null }|null} outcome null = show nothing
 * @returns {string} HTML (texts escaped)
 */
function interfaceSmtpResultHtml(outcome) {
  if (!outcome) return '';
  if (outcome.ok) return `<p class="mail-result ok-txt small" role="status">${esc(outcome.text)}</p>`;
  return `<div class="mail-result mail-error" role="alert">${outcome.hint ? `<p class="mail-hint">${esc(outcome.hint)}</p>` : ''}
    <div class="muted small">Meldung (zum Weitergeben):</div>
    <pre class="mail-error-text" id="mail-error-text" tabindex="0">${esc(outcome.text)}</pre>
    <button class="btn small" type="button" id="mail-error-copy">Kopieren</button>${outcome.certificate ? interfaceSmtpCertificateHtml(outcome.certificate) : ''}</div>`;
}

/**
 * Short form of a fingerprint (the first bytes), as in the server log.
 * @param {string} fingerprint “AB:CD:…”
 * @returns {string}
 */
const interfaceSmtpPinShort = (fingerprint) => `${fingerprint.split(':').slice(0, INTERFACE_SMTP_PIN_SHORT_BYTES).join(':')}…`;

/**
 * Certificate of the mail server for comparing and pinning.
 * @param {InterfaceCertificate} zert
 * @returns {string} HTML (texts escaped)
 */
function interfaceSmtpCertificateHtml(zert) {
  const until = zert.valid_until ? fmtDate(new Date(zert.valid_until).toLocaleDateString('sv-SE')) : '';
  return `<div class="mail-zert" id="mail-zert"><dl class="mail-cert-data">
    <dt>Aussteller</dt><dd>${esc(zert.issuer || 'unbekannt')}</dd><dt>Name</dt><dd>${esc(zert.name || 'unbekannt')}</dd>
    ${until ? `<dt>Gültig bis</dt><dd>${esc(until)}</dd>` : ''}<dt>Fingerabdruck</dt><dd class="mail-zert-fp" id="mail-zert-fp">${esc(zert.fingerprint256)}</dd></dl>
    <p class="small">Vergleiche den Fingerabdruck mit dem auf deinem NAS (DSM › Sicherheit › Zertifikat). Vertraust du ihm, merkt sich die App genau dieses Zertifikat.</p>
    <div class="btn-row" id="mail-cert-action"><button class="btn small" type="button" id="mail-cert-trust">Diesem Zertifikat vertrauen</button></div></div>`;
}

/**
 * Show the result and attach the copy button (clipboard only on click; if it does not work, the text is selected).
 * @param {HTMLElement} box section
 * @param {{ ok: boolean, text: string, hint?: string, certificate?: InterfaceCertificate|null }|null} outcome
 * @param {HTMLFormElement} [form] form (for “trust this certificate”: then test again)
 * @returns {void}
 */
function interfaceSmtpResultShow(box, outcome, form) {
  const slot = $('#mail-result', box);
  if (!slot) return;
  slot.innerHTML = interfaceSmtpResultHtml(outcome);
  if (outcome && outcome.certificate && form) interfaceSmtpTrustWire(box, form, outcome.certificate);
  $('#mail-error-copy', slot)?.addEventListener('click', async () => {
    const pre = $('#mail-error-text', slot);
    try {
      await navigator.clipboard.writeText(pre.textContent);
      toast('Kopiert');
    } catch {
      // without clipboard (e.g. http): select the text, then copy with Ctrl+C
      getSelection()?.selectAllChildren(pre);
      toast('Text markiert, mit Strg+C kopieren');
    }
  });
}

/**
 * Show an error as the result (errors of the server bring `hint` along).
 * @param {HTMLElement} box section
 * @param {Error & { hint?: string, certificate?: InterfaceCertificate|null }} e
 * @param {HTMLFormElement} [form] form (for pinning)
 * @returns {void}
 */
const interfaceSmtpErrorShow = (box, e, form) => interfaceSmtpResultShow(box, { ok: false, text: e.message, hint: e.hint, certificate: e.certificate }, form);

/**
 * Row “pinned certificate” with “forget” (empty if none is pinned).
 * @param {HTMLElement} box section
 * @param {string|undefined} pin pinned fingerprint
 * @returns {void}
 */
function interfaceSmtpPinShow(box, pin) {
  const slot = $('#mail-pin', box);
  if (!slot) return;
  slot.innerHTML = pin ? `<p class="small mail-pin-row">Angeheftetes Zertifikat: <span class="mail-pin-short" title="${esc(pin)}">${esc(interfaceSmtpPinShort(pin))}</span>
    <button class="btn small" type="button" id="mail-pin-forgot">Vergessen</button></p>` : '';
  $('#mail-pin-forgot', slot)?.addEventListener('click', async (ev) => {
    await withBusy(/** @type {HTMLButtonElement} */ (ev.target), async () => {
      await api('PUT', 'mail/config', { pin: '' });
      interfaceSmtpPinShow(box, '');
      toast('Zertifikat vergessen');
    });
  });
}

/**
 * “Trust this certificate”: first the confirmation in the page content, on yes pin it and test once more right away.
 * @param {HTMLElement} box section
 * @param {HTMLFormElement} form
 * @param {InterfaceCertificate} zert shown certificate
 * @returns {void}
 */
function interfaceSmtpTrustWire(box, form, zert) {
  const act = $('#mail-cert-action', box);
  $('#mail-cert-trust', box)?.addEventListener('click', () => {
    act.innerHTML = `<p class="small" data-css="margin:0 0 6px;width:100%" role="alert">Gehört dieses Zertifikat zu deinem Mailserver? Die App verbindet sich danach nur
      noch mit einem Server, der genau dieses Zertifikat zeigt.</p>
      <button class="btn small primary" type="button" id="mail-cert-yes">Ja, anheften</button><button class="btn small" type="button" id="mail-zert-nein">Abbrechen</button>`;
    $('#mail-zert-nein', act).addEventListener('click', () => interfaceSmtpResultShow(box, null));
    $('#mail-cert-yes', act).addEventListener('click', (ev) => withBusy(/** @type {HTMLButtonElement} */ (ev.target), async () => {
      await api('PUT', 'mail/config', { pin: zert.fingerprint256 });
      interfaceSmtpPinShow(box, zert.fingerprint256);
      toast('Zertifikat angeheftet');
      await interfaceSmtpTestMail(box, form);
    }));
  });
}

/**
 * Test saves first, so that the server sends with the values just entered
 * @param {MouseEvent} ev click on the test button
 * @param {HTMLElement} box section
 * @param {HTMLFormElement} form
 * @returns {Promise<void>}
 */
async function interfaceSmtpSendTest(ev, box, form, config) {
  await withBusy(/** @type {HTMLButtonElement} */ (ev.target), async () => {
    try {
      const saved = /** @type {SmtpConfig} */ (await interfaceSmtpSave(form, config));
      if (!saved) return;
      interfaceSmtpPinShow(box, saved.pin); // another server: the pin was dropped
    } catch (e) { interfaceSmtpErrorShow(box, e); throw e; }
    await interfaceSmtpTestMail(box, form);
  });
}

/**
 * Send a test mail (settings are saved) and show the result below the buttons.
 * @param {HTMLElement} box section
 * @param {HTMLFormElement} form
 * @returns {Promise<void>}
 */
async function interfaceSmtpTestMail(box, form) {
  try {
    const result = await api('POST', 'mail/test', {});
    toast(`Test-Mail an ${result.to} geschickt`);
    const clock = new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    interfaceSmtpResultShow(box, { ok: true, text: `Test-Mail an ${result.to} geschickt (${clock} Uhr)` });
  } catch (e) {
    interfaceSmtpErrorShow(box, e, form);
    throw e; // withBusy additionally shows the error as a short notice (toast)
  }
}

/**
 * Attaches save, test mail and delete password.
 * @param {HTMLElement} box section
 * @param {HTMLFormElement} form
 * @returns {void}
 */
function interfaceSmtpWire(box, form, config) {
  form.addEventListener('submit', lockedSubmit(async (ev) => {
    ev.preventDefault();
    try {
      if (!await interfaceSmtpSave(form, config)) return;
      toast('Mailserver gespeichert');
      interfaceMailSettingsSection(box);
    } catch (e) { interfaceSmtpErrorShow(box, e, form); fail(e); }
  }));
  $('#mail-test', box).addEventListener('click', (ev) => interfaceSmtpSendTest(ev, box, form, config));
  $('#mail-delpw', box)?.addEventListener('click', lockedClick(async () => {
    try {
      await api('PUT', 'mail/config', { pass: INTERFACE_SMTP_DELETE_PASSWORD });
      interfaceMailSettingsSection(box);
    } catch (e) { fail(e); }
  }));
}

/**
 * Load and show the “e-mail sending” section.
 * @param {HTMLElement} box section
 * @returns {Promise<void>}
 */
async function interfaceMailSettingsSection(box) {
  let config;
  try { config = await api('GET', 'mail/config'); } catch (e) {
    box.innerHTML = `<div class="muted small">${esc(e.message)}</div>`;
    return;
  }
  box.innerHTML = interfaceSmtpFormHtml(config);
  interfaceSmtpWire(box, formEl('#mail-form', box), { ...config });
  interfaceSmtpPinShow(box, config.pin);
}
