// Header lines for pasted mail content: if only the body of a mail was copied (without From/Subject/Date),
// a matching header is prepended so the shop parsers still recognise the mail.
// The date is then "today" – goods receipt points out that it should be checked.

// Domain part → shop name, as the shop parsers expect it
const SHOP_BY_DOMAIN = [['biqu', 'Biqu Equipment'], ['polymaker', 'Polymaker'], ['hozo', 'HOZO'], ['unger', 'Filament Unger'],
  ['shelly', 'Shelly Europe'], ['sunlu', 'SUNLU DE Store'], ['bambulab', 'Bambu Lab']];
// this many lines at the start are searched for existing header lines ('Von:'/From:)
const HEADER_SEARCH_LINES = 8;
// Time of day of the generated date: noon, so that time zones do not shift the date to the previous day
const SYNTH_TIME = '12:00:00';

// From line and subject line per recognised mail type; null = not recognised
/** @typedef {[string, string]} MailHeader From line and subject */
/**
 * Recognise a PayPal payment receipt.
 * @param {string} text Mailinhalt
 * @returns {MailHeader|null}
 */
function paypalHeader(text) {
  if (!/Sie haben eine Zahlung gesendet|Sie haben [\d.,]+\s?€.*gezahlt/i.test(text) || !/paypal|Transaktionsdatum/i.test(text)) return null;
  const payee = /Sie haben [\d.,]+\s?€(?:\s?EUR)? an (.+?) gezahlt/i.exec(text);
  return ['PayPal <service@paypal.de>', `Beleg für Ihre Zahlung an ${payee ? payee[1].trim() : 'Händler'}`];
}
/**
 * Recognise an Amazon order or shipment.
 * @param {string} text Mailinhalt
 * @returns {MailHeader|null}
 */
function amazonHeader(text) {
  if (!/Meine Bestellungen\s+Mein Konto|Bestellnr\.\s*\d{3}-\d{7}-\d{7}|amazon\.de/i.test(text)) return null;
  const shipped = /Dein Paket wurde versendet|^[^\S\n]*Versendet:/im.test(text);
  const item = /^[^\S\n]*(?:Bestellt|Versendet):\s*(.+)$/m.exec(text);
  return ['Amazon.de <bestellbestaetigung@amazon.de>', `${shipped ? 'Versendet' : 'Bestellt'}: ${item ? item[1].trim() : ''}`];
}
/**
 * Recognise a Bambu Lab order confirmation.
 * @param {string} text Mailinhalt
 * @returns {MailHeader|null}
 */
function bambuHeader(text) {
  if (!/Bambu Lab-Bestellung|Bambu Lab EU/i.test(text) || !/Bestellübersicht/.test(text)) return null;
  const orderNo = /\b(EN\d{8,})\b/.exec(text);
  return ['Bambu Lab <no-reply@bambulab.com>', `Ihre Bestellung ${orderNo ? orderNo[1] : ''} wurde bestätigt`.replace(/\s+/g, ' ')];
}
/**
 * Shop name from the contact address ("contact us at …@hozo.de") or the text; otherwise derived from the domain.
 * @param {string} text mail content
 * @param {string} domain domain of the contact address ('' = unknown)
 * @returns {string}
 */
function shopNameFor(text, domain) {
  const lower = text.toLowerCase();
  const known = SHOP_BY_DOMAIN.find(([k]) => domain.includes(k)) || (/sunlu de store/.test(lower) && SHOP_BY_DOMAIN.find(([k]) => k === 'sunlu'))
    || (!domain && SHOP_BY_DOMAIN.find(([k]) => lower.includes(k)));
  if (known) return known[1];
  if (!domain) return 'Shop';
  return domain.split('.').slice(-2, -1)[0].replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}
/**
 * Shopify shops and similar: an order line with a number, followed by an order overview heading (German or English).
 * @param {string} text Mailinhalt
 * @returns {MailHeader|null}
 */
function genericShopHeader(text) {
  const order = /^[^\S\n]*(?:Bestellung|Order)\s+(#?[\w-]+)\s*$/im.exec(text);
  if (!order || !/Bestellübersicht|Order summary/.test(text)) return null;
  const contact = /(?:contact us at|kontaktiere uns unter|E-Mail an)\s+[\w.+-]+@([\w.-]+)/i.exec(text);
  const domain = contact ? contact[1].toLowerCase() : '';
  const english = /Order summary/.test(text);
  return [`${shopNameFor(text, domain)} <shop@${domain || 'shop.example'}>`, english ? `Order ${order[1]} confirmed` : `Bestellung ${order[1]} bestätigt`];
}

/**
 * Generate header lines (From, Subject, Date) for pasted mail content that has no header.
 * @param {string} text Mailtext
 * @returns {string|null} text with the header prepended, or null (header already present or mail not recognised)
 */
export function synthHeader(text) {
  const head = text.split('\n').slice(0, HEADER_SEARCH_LINES).join('\n');
  if (/^(Von|From):/im.test(head)) return null;
  const header = paypalHeader(text) || amazonHeader(text) || bambuHeader(text) || genericShopHeader(text);
  if (!header) return null;
  const d = new Date();
  const dateLine = `Datum: ${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()}, ${SYNTH_TIME}`;
  const [from, subject] = header;
  return `Von: ${from}\nBetreff: ${subject}\n${dateLine}\n\n${text}`;
}
