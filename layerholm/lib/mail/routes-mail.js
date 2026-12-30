// Core › API routes for email and extra fields (entry point in lib/http/routes-table.js).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readDefs, cleanDefs } from '../core/extra-fields.js';
import { sendMail, EMAIL_RE } from './mail.js';
import { createMailSetting } from './mail-settings.js';
import { escHtml, brokenAddress } from '../util/util.js';
import { settingSet } from '../core/setting-save.js';
import { requireAdmin } from '../http/routes-helper.js';
import { legacyAliases } from '../../shared/legacy-files.js';
import { testActive, TEST_MARK } from '../billing/test-data.js';
import { testRecipient } from '../billing/test-mode.js';
import { SAMPLE_MARK, sampleFlag } from '../db/sample-marks.js';
import { inOneStep } from '../db/all-or-nothing.js';
import { cutText } from '../../shared/cut-text.js';

/** Attachment of a receipt mail: e-invoice (XRechnung, ZUGFeRD), PDF or none */
const MAIL_ATTACHMENT_FORMATS = ['xrechnung', 'zugferd', 'pdf', 'none'];
/** Old names the browser of an older version still sends (request value "format", request field of the offer), read from layerholm/legacy/aliases-p5.tsv. */
const OLD_REQUEST_NAMES = legacyAliases(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'legacy'))
  .filter((x) => x.kind === 'wire-value' || x.kind === 'wire-key');
/**
 * The current request value for a value of an older version (unknown values stay as they are).
 * @param {unknown} value value of the request
 * @returns {string}
 */
const currentFormat = (value) => OLD_REQUEST_NAMES.find((x) => x.kind === 'wire-value' && x.old === value)?.name ?? String(value ?? '');
/**
 * A field of the request body under its current or its old name (the current one wins).
 * @param {Record<string, any>} body request body
 * @param {string} name current name
 * @returns {any}
 */
const requestField = (body, name) => body[name] ?? body[OLD_REQUEST_NAMES.find((x) => x.kind === 'wire-key' && x.name === name)?.old ?? name];
/** Maximum lengths of a receipt mail (characters): HTML part, text, subject */
const MAIL_HTML_MAX_CHARS = 2e6;
const MAIL_TEXT_MAX_CHARS = 20000;
const MAIL_SUBJECT_MAX_CHARS = 200;

/**
 * Mail sending error as a 502 response with a hint (and, if known, the mail server's certificate).
 * @param {Core['HttpError']} HttpError error class of the core
 * @param {Error & { hint?: string, certificate?: object }} e
 * @returns {Error}
 */
function mailHttpError(HttpError, e) {
  return Object.assign(new HttpError(502, e.message), { hint: e.hint || '', ...(e.certificate ? { certificate: e.certificate } : {}) });
}

/**
 * What createMailRoutes registers with the core (areas: see core in lib/core/core.js).
 * @typedef {object} CoreMailRoutes
 * @property {({ req, res, method, action }: ApiRoute) => Promise<boolean>} mailRoutes /api/mail/…
 * @property {({ req, res, method, action }: ApiRoute) => Promise<boolean>} customFieldRoutes /api/extra-fields
 */
/** @typedef {import('../core/types.js').AppRequest} AppRequest */
/** @typedef {import('../core/types.js').JsonBody} JsonBody */
/** @typedef {import('../core/types.js').ApiRoute} ApiRoute */
/** @typedef {import('../core/core.js').Core} Core */
/** @typedef {import('../core/core.js').MailPartList} MailPartList */

/**
 * Who gets a receipt mail. In the test mode always the own address, whatever the page sends.
 * @param {object} ctx
 * @param {import('../core/types.js').HttpErrorClass} ctx.HttpError
 * @param {boolean} ctx.admin signed in as admin
 * @param {boolean} ctx.test test mode on
 * @param {string} ctx.wanted recipient from the request or the document
 * @param {() => string} ctx.own own address
 * @param {() => Set<string>} ctx.known stored addresses of the customer, lowercased
 * @returns {string}
 */
function receiptRecipient({ HttpError, admin, test, wanted, own, known }) {
  const to = test ? own() : wanted;
  if (!EMAIL_RE.test(to)) {
    throw new HttpError(400, test ? 'Im Testmodus geht die Mail an dich. Trage zuerst deine E-Mail-Adresse bei den Rechnungsangaben ein'
      : 'Keine gültige E-Mail-Adresse des Kunden');
  }
  // The "Werkstatt" (workshop) role only to the customer's stored address – any recipient (company sender!) only for the admin
  if (!test && !admin && !known().has(to.toLowerCase())) throw new HttpError(403, 'Belege an andere Adressen als die des Kunden kann nur ein Admin verschicken');
  return to;
}
/** Note for the log: a document went to another address than the stored one of its customer. @returns {string} */
function foreignMark(/** @type {any} */ db, /** @type {any} */ body, /** @type {string} */ to, /** @type {boolean} */ test) {
  const foreign = !test && (body.invoice_id || body.dunning_id) && !storedRecipients(db, body).has(to.toLowerCase());
  return foreign ? ' (nicht die gespeicherte Adresse des Kunden)' : '';
}
/**
 * Host and port of the request, checked (error 400).
 * @param {any} HttpError
 * @param {Record<string, any>} body
 * @param {unknown} stored mail server stored so far
 * @returns {[string, any][]} settings to store
 */
function mailServerFields(HttpError, body, stored) {
  /** @type {[string, any][]} */
  const out = [];
  if ('host' in body) {
    const host = String(body.host || '').trim();
    if (host && !/^[a-z0-9.-]{1,253}$/i.test(host)) throw new HttpError(400, 'Mailserver: nur Name oder IP, z. B. smtp.gmx.net');
    if (brokenAddress(host, stored)) throw new HttpError(400, 'Mailserver ungültig (Beispiel: smtp.gmx.net)');
    out.push(['smtp_host', host]);
  }
  if ('port' in body) {
    const port = body.port === '' || body.port == null ? null : Math.round(Number(body.port));
    if (port !== null && !(port >= 1 && port <= 65535)) throw new HttpError(400, 'Port 1–65535');
    out.push(['smtp_port', port]);
  }
  return out;
}

/** Is the document of this mail one of a sample project? @param {{ db: any, invoiceMod: any }} ctx @param {any} body @returns {boolean} */
function isSampleMail({ db, invoiceMod }, body) {
  const dunning = body.dunning_id ? db.prepare('SELECT invoice_id FROM dunnings WHERE id = ?').get(Number(body.dunning_id)) : null;
  const invoiceId = Number(dunning ? dunning.invoice_id : body.invoice_id) || null;
  if (!invoiceId) return !!sampleFlag(db, { project_id: body.project_id }).sample;
  return !!invoiceMod.invoiceData(invoiceId).sample;
}
/** What goes before the text and the subject of a test or sample document. @param {{ db: any, invoiceMod: any }} ctx @param {any} body @param {boolean} test */
function mailMarks(ctx, body, test) {
  if (test) return { head: `${TEST_MARK}\n\n`, start: 'TEST: ' };
  return isSampleMail(ctx, body) ? { head: `${SAMPLE_MARK}\n\n`, start: 'BEISPIEL: ' } : { head: '', start: '' };
}

/**
 * Stored customer addresses for the document (invoice, dunning notice or project/quote), lowercased. A document that exists decides alone:
 * a project_id sent with it could be another customer's.
 * @param {any} db
 * @param {any} body request (invoice_id, dunning_id, project_id)
 * @returns {Set<string>}
 */
function storedRecipients(db, body) {
  const out = new Set();
  /**
  * Add the email address of a customer, if one is stored.
  * @param {number|null|undefined} id customer
   * @returns {void}
   */
  const addCustomer = (id) => {
    const c = id ? db.prepare('SELECT email FROM customers WHERE id = ?').get(id) : null;
    if (c && c.email) out.add(String(c.email).toLowerCase());
  };
  const dunning = body.dunning_id ? db.prepare('SELECT invoice_id FROM dunnings WHERE id = ?').get(Number(body.dunning_id)) : null;
  const invoiceId = dunning ? dunning.invoice_id : Number(body.invoice_id) || null;
  const inv = invoiceId ? db.prepare('SELECT customer_id, project_id, data FROM invoices WHERE id = ?').get(invoiceId) : null;
  if (inv) {
    addCustomer(inv.customer_id);
    let d = null; try { d = JSON.parse(inv.data || 'null'); } catch { d = null; } // broken document data: only the customer master data
    if (d && d.to && d.to.email) out.add(String(d.to.email).toLowerCase());
  }
  // an invoice without customer takes the customer of its own project, never of one the request names
  const projectId = invoiceId ? inv && !inv.customer_id && inv.project_id : body.project_id;
  const project = projectId ? db.prepare('SELECT customer_id FROM projects WHERE id = ?').get(Number(projectId)) : null;
  if (project) addCustomer(project.customer_id);
  return out;
}
/**
 * API routes for email (set up the mail server, test, send receipts) and custom extra fields.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createMailRoutes(core) {
  const { HttpError, db, readBody, logEvent, reply, setSettingValue, getSettings, mailConfig, invoiceMod, dunning, functionAn } = core;
  const mailSetting = createMailSetting({ HttpError, db, setSettingValue, logEvent, mailConfig });

  // ---------- Email (feature "email"): set up the mail server, test, send receipts ----------
  /** Admin (not via an API key)? @param {AppRequest} req @returns {boolean} */
  const isMailAdmin = (req) => !!(req.me && req.me.role === 'admin' && !req.me.api);
  /** Otherwise error 403. @param {AppRequest} req @returns {void} */
  function requireMailAdmin(req) {
    if (!isMailAdmin(req)) throw new HttpError(403, 'Nur für Admins');
  }
  // Never send the password to the browser – only whether one is set
  /**
   * Returns mail settings with pass_set instead of pass.
   * @param {Record<string, any>} [extra] further fields
   * @returns {Record<string, any>} mail settings with pass_set instead of pass
   */
  function publicMailConfig(extra = {}) {
    const { pass, ...config } = mailConfig();
    return { ...config, pass_set: !!pass, ...extra };
  }
  /**
   * Save mail server settings (validated).
   * @param {JsonBody} body host, port, secure, user, pass, from, from_name, pin
   * @param {AppRequest} req request (admin; for the log)
   * @returns {Record<string, any>} publicMailConfig
   */
  const saveMailConfig = inOneStep(db, function saveMailConfig(body, req) {
    const before = mailConfig();
    // check every field first: an error changes nothing
    const pin = 'pin' in body ? mailSetting.readPin(body.pin) : undefined;
    const server = mailServerFields(HttpError, body, before.host);
    const from = 'from' in body ? String(body.from || '').trim() : undefined;
    if (from && !EMAIL_RE.test(from)) throw new HttpError(400, 'Absender-Adresse ungültig');
    for (const [key, value] of server) setSettingValue(key, value);
    mailSetting.applyPin(before, pin, req);
    if ('secure' in body) setSettingValue('smtp_secure', ['ssl', 'starttls', 'none'].includes(body.secure) ? body.secure : 'starttls');
    if ('user' in body) setSettingValue('smtp_user', cutText(String(body.user || '').trim(), 200));
    if ('pass' in body) mailSetting.savePassword(String(body.pass || ''));
    if (from !== undefined) setSettingValue('smtp_from', from);
    if ('from_name' in body) setSettingValue('smtp_from_name', cutText(String(body.from_name || '').replace(/[\r\n]/g, ' ').trim(), 80));
    return publicMailConfig();
  });
  /** Send a test mail (to body.to, otherwise to the sender). @param {JsonBody} body @returns {Promise<{ ok: boolean, to: string }>} */
  async function sendTestMail(body) {
    const to = String(body.to || mailConfig().from || '').trim();
    try {
      await sendMail(mailConfig(), { to, subject: 'Test aus Layerholm', text: 'Wenn diese Mail ankommt, kann Layerholm E-Mails verschicken.\n\nLayerholm' });
    } catch (e) { throw mailHttpError(HttpError, await mailSetting.attachCertificate(e)); } // on a certificate error, with the presented certificate
    return { ok: true, to };
  }
  // Dunning notice: attach the PDF, recipient taken from the invoice
  /**
   * Recipient, label and attachments of a dunning mail.
   * @param {number} dunningId
   * @param {string} to recipient (empty = from the invoice)
   * @param {string|null} format 'none' = without attachment
   * @returns {MailPartList}
   */
  function dunningMailParts(dunningId, to, format) {
    if (!functionAn('dunning')) throw new HttpError(403, 'Das Mahnwesen ist unter Einstellungen › Funktionen ausgeschaltet');
    const parts = dunning.mailParts(dunningId);
    return { to: to || parts.to, label: parts.label, attachments: format !== 'none' ? [parts.attachment] : [] };
  }
  // Invoice, cancellation, credit note: XRechnung (XML), ZUGFeRD (PDF with XML) or PDF only
  /**
   * Recipient, label and attachments of an invoice mail.
   * @param {number} invoiceId
   * @param {string} to recipient (empty = from the document)
   * @param {string|null} format xrechnung, zugferd, pdf, none (empty = default)
   * @returns {MailPartList}
   */
  function invoiceMailParts(invoiceId, to, format) {
    const info = invoiceMod.receiptInfo(invoiceId);
    /** @type {MailPartList} */
    const result = { to: to || info.to.email || '', label: `${info.title} ${info.no}`, attachments: [] };
    const fileFormat = format || invoiceMod.defaultFormat();
    if (fileFormat === 'none') return result;
    try { result.attachments.push(...invoiceMod.attachmentsFor(invoiceId, fileFormat)); } catch (e) { throw new HttpError(e.status || 400,
      e.otherForm ? e.message : `${e.message} (oder ohne Anhang schicken)`); }
    return result;
  }
  /**
   * Recipient, label and attachments for a dunning notice, a document or a quote (quote PDF)
   * @param {JsonBody} body to, label, format, dunning_id | invoice_id | project_id (+ offer)
   * @returns {MailPartList}
   */
  function receiptMailParts(body) {
    const to = String(body.to || '').trim(), label = cutText(String(body.label || 'Angebot'), 80);
    const format = [currentFormat(body.format)].find((v) => MAIL_ATTACHMENT_FORMATS.includes(v)) ?? null;
    if (body.dunning_id) return dunningMailParts(Number(body.dunning_id), to, format);
    if (body.invoice_id) return invoiceMailParts(Number(body.invoice_id), to, format);
    if (!body.project_id || format === 'none') return { to, label, attachments: [] };
    const offer = invoiceMod.offerPdf(Number(body.project_id), requestField(body, 'offer') || {});
    return { to, label, attachments: [{ filename: offer.name, contentType: 'application/pdf', content: offer.pdf }] };
  }
  // Print view → email: embed the stylesheet (mail clients do not load files), data-css as a normal
  // style attribute, the sender's text in front
  /**
   * HTML of the receipt mail from the print view and the sender's text.
   * @param {string} html print view
   * @param {any} senderText text of the sender
   * @returns {string}
   */
  function receiptMailHtml(html, senderText) {
    if (!html) return html;
    let css = '';
    try {
      css = fs.readFileSync(new URL('../../public/print-receipt.css', import.meta.url), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '').replace(/@page\{[^}]*\}/g, '').replace(/@media print\{[^}]*\}\}?/g, '');
    } catch { /* without style: the mail is plainer then, but readable */ }
    return html.replace(/<link rel="stylesheet" href="\/print-receipt\.css">/, `<style>${css}</style>`).replace(/data-css="/g, 'style="')
      .replace('<body>', `<body><div style="white-space:pre-wrap;font:11pt Arial,sans-serif;margin-bottom:18px">${escHtml(String(senderText ||
      ''))}</div><hr style="border:0;border-top:1px solid #ccc;margin:0 0 18px">`);
  }
  // Document (invoice, cancellation, credit note) or quote to the customer: HTML (like the print view) + for invoices the XRechnung as attachment
  /**
   * Send a receipt mail (print view as HTML, attachments per format).
   * @param {AppRequest} req body: to, subject, text, html, …
   * @returns {Promise<{ ok: boolean, to: string, attachments: string[], xml: boolean }>}
   */
  async function sendReceiptMail(req) {
    if (!req.me || req.me.role === 'view') throw new HttpError(403, 'Nicht erlaubt');
    // never via an API key: otherwise e.g. a Home Assistant key could send mails in the company's name
    if (req.me.api) throw new HttpError(403, 'Mit einem API-Schlüssel lassen sich keine Mails verschicken');
    const body = await readBody(req);
    const parts = receiptMailParts(body), test = testActive(db);
    const { label, attachments } = parts;
    const to = receiptRecipient({ HttpError, admin: req.me.role === 'admin', test, wanted: parts.to, own: () => testRecipient(getSettings(), mailConfig().from),
      known: () => storedRecipients(db, body) });
    const rawHtml = String(body.html || '');
    if (rawHtml.length > MAIL_HTML_MAX_CHARS) throw new HttpError(413, 'Zu groß');
    const html = receiptMailHtml(rawHtml, body.text);
    const settings = getSettings(), { head, start } = mailMarks({ db, invoiceMod }, body, test);
    const text = `${head}${
      cutText(String(body.text || ''), MAIL_TEXT_MAX_CHARS)}${html ? `\n\n${label}\n(Der Beleg steht im HTML-Teil dieser Mail.)` : ''}`;
    const subject = cutText(`${start}${String(body.subject || label)}`, MAIL_SUBJECT_MAX_CHARS);
    try {
      await sendMail(mailConfig(), { to, subject, text, html: html || undefined,
        attachments, replyTo: EMAIL_RE.test(settings.biz_email || '') ? settings.biz_email : undefined });
    } catch (e) { throw mailHttpError(HttpError, e); }
    const mark = foreignMark(db, body, to, test);
    logEvent('info', 'E-Mail', `${label} an ${to}${mark}${
      attachments.length ? ` (Anhang: ${attachments.map((x) => x.filename).join(', ')})` : ''}`, req.me.name);
    return { ok: true, to, attachments: attachments.map((x) => x.filename), xml: attachments.some((x) => /\.xml$/.test(x.filename)) };
  }
  /** /api/mail/… @param {ApiRoute} route @returns {Promise<boolean>} */
  async function mailRoutes({ req, res, method, action }) {
    if (action === 'config' && method === 'GET') {
      requireMailAdmin(req);
      return reply(res, 200, publicMailConfig({ on: functionAn('email') }));
    }
    if (!functionAn('email')) throw new HttpError(403, 'E-Mail ist unter Einstellungen › Funktionen ausgeschaltet');
    if (action === 'config' && method === 'PUT') {
      requireMailAdmin(req);
      return reply(res, 200, saveMailConfig(await readBody(req), req));
    }
    if (action === 'test' && method === 'POST') {
      requireMailAdmin(req);
      return reply(res, 200, await sendTestMail(await readBody(req)));
    }
    if (action === 'receipt' && method === 'POST') return reply(res, 200, await sendReceiptMail(req));
    return false;
  }

  // ---------- Custom extra fields (feature "custom_fields"): read definition (everyone) / save (admin only) ----------
  /** /api/extra-fields @param {ApiRoute} route @returns {Promise<boolean>} */
  async function customFieldRoutes({ req, res, method, action }) {
    if (action) return false;
    if (method === 'GET') return reply(res, 200, readDefs(db));
    if (method !== 'PUT') return false;
    requireAdmin(req);
    let defs;
    try { defs = cleanDefs((await readBody(req)).fields); } catch (e) { throw new HttpError(400, e.message); }
    settingSet(db, 'custom_fields', defs);
    return reply(res, 200, defs);
  }

  Object.assign(core, /** @satisfies {CoreMailRoutes} */ ({ mailRoutes, customFieldRoutes }));
}
